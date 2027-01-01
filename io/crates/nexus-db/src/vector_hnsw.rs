use anyhow::{anyhow, Result};
use serde::Deserialize;
use std::cmp::Ordering;
use std::collections::{BTreeSet, BinaryHeap, HashMap, HashSet};

use crate::parser::VectorMetric;
use crate::stdlib::{cosine_similarity, euclidean_distance, manhattan_distance};
use crate::storage::{encode_key, BatchOp, PREFIX_VEC_GRAPH};

const MAX_HNSW_LEVEL: usize = 16;

const NXHN_META_MAGIC: [u8; 4] = *b"NXHN";
const NXHN_NODE_MAGIC: [u8; 4] = *b"NXND";
const NXHN_ID_MAGIC: [u8; 4] = *b"NXID";
const NXHN_FORMAT_VERSION: u8 = 2;
const NXHN_META_LEN: usize = 60;
const NXHN_ID_LEN: usize = 17;
const NXHN_META_FLAG_CLEAN: u16 = 0x0001;
const NXND_FLAG_DELETED: u8 = 0x01;

#[inline]
fn fnv1a_64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        hash ^= b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

#[inline]
fn splitmix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let mut z = x;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

#[inline]
fn metric_to_u8(m: VectorMetric) -> u8 {
    match m {
        VectorMetric::Cosine => 0,
        VectorMetric::Euclidean => 1,
        VectorMetric::Manhattan => 2,
    }
}

#[inline]
fn metric_from_u8(v: u8) -> Result<VectorMetric> {
    match v {
        0 => Ok(VectorMetric::Cosine),
        1 => Ok(VectorMetric::Euclidean),
        2 => Ok(VectorMetric::Manhattan),
        other => Err(anyhow!(
            "HNSW NXHN v2 corruption: unknown vector metric tag {}",
            other
        )),
    }
}

#[inline]
fn metric_dist(metric: VectorMetric, a: &[f64], b: &[f64]) -> f64 {
    match metric {
        VectorMetric::Cosine => 1.0 - cosine_similarity(a, b),
        VectorMetric::Euclidean => euclidean_distance(a, b),
        VectorMetric::Manhattan => manhattan_distance(a, b),
    }
}

/// Min-heap candidate (pops closest distance first).
#[derive(Debug, Clone, Copy)]
struct MinCand {
    dist: f64,
    id: u32,
}

impl PartialEq for MinCand {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}
impl Eq for MinCand {}
impl PartialOrd for MinCand {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for MinCand {
    fn cmp(&self, other: &Self) -> Ordering {
        other
            .dist
            .partial_cmp(&self.dist)
            .unwrap_or(Ordering::Equal)
            .then_with(|| other.id.cmp(&self.id))
    }
}

/// Max-heap candidate (pops farthest distance first).
#[derive(Debug, Clone, Copy)]
struct MaxCand {
    dist: f64,
    id: u32,
}

impl PartialEq for MaxCand {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}
impl Eq for MaxCand {}
impl PartialOrd for MaxCand {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for MaxCand {
    fn cmp(&self, other: &Self) -> Ordering {
        self.dist
            .partial_cmp(&other.dist)
            .unwrap_or(Ordering::Equal)
            .then_with(|| self.id.cmp(&other.id))
    }
}

#[derive(Debug, Clone)]
pub struct HnswNode {
    pub node_id: u32,
    pub record_id: String,
    pub vec: Vec<f64>,
    pub level: u8,
    /// `layers.len() == level as usize + 1`. Layer 0 has max `2 * m` neighbors; layers `>= 1` have max `m`.
    pub layers: Vec<Vec<u32>>,
    pub deleted: bool,
}

/// Exact mutation delta returned by `upsert` / `remove` for atomic incremental `NXHN` v2 persistence.
#[derive(Debug, Clone, Default)]
pub struct HnswMutationDelta {
    /// All node IDs whose vector, tombstone flag, or neighbor lists at ANY hierarchy level changed.
    pub dirty_nodes: BTreeSet<u32>,
    /// Record IDs whose `id/<record_id>` mapping must be written or updated.
    pub upserted_record_ids: Vec<(String, u32)>,
    /// Record IDs whose `id/<record_id>` mapping must be removed.
    pub removed_record_ids: Vec<String>,
    /// True if compaction or full migration requires atomically replacing all keys under the index prefix.
    pub full_rewrite: bool,
}

/// Persistence write-amplification statistics for a single atomic commit.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct HnswWriteStats {
    pub key_puts: usize,
    pub key_deletes: usize,
    pub bytes_written: usize,
    pub dirty_nodes_count: usize,
    pub full_rewrite: bool,
}

/// Result of loading an index prefix from `PREFIX_VEC_GRAPH`.
#[derive(Debug)]
pub enum HnswLoadOutcome {
    Empty,
    LoadedV2(HnswIndex),
    LegacyV1NeedsMigration(HnswIndex),
}

/// Structural hierarchy diagnostics for verification and benchmarking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HnswHierarchyStats {
    pub max_level: usize,
    pub total_nodes: usize,
    pub live_nodes: usize,
    pub dead_nodes: usize,
    pub nodes_per_level: Vec<usize>,
    pub max_degree_layer0: usize,
    pub max_degree_upper: usize,
}

/// Genuine multi-layer Hierarchical Navigable Small World (HNSW) vector index
/// (Malkov & Yashunin 2018) with atomic incremental binary `NXHN` v2 persistence in `redb`.
#[derive(Debug, Clone)]
pub struct HnswIndex {
    pub metric: VectorMetric,
    pub m: usize,
    pub ef_construction: usize,
    entry_point: Option<u32>,
    max_level: usize,
    next_node_id: u32,
    live_count: usize,
    dead_count: usize,
    generation: u64,
    nodes: Vec<Option<HnswNode>>,
    id_to_node: HashMap<String, u32>,
}

/// Legacy v1 monolithic JSON schema kept solely for one-time atomic migration to `NXHN` v2.
#[derive(Debug, Deserialize)]
struct LegacyV1HnswJson {
    metric: VectorMetric,
    m: usize,
    ef_construction: usize,
    nodes: Vec<(String, Vec<f64>)>,
    #[serde(default)]
    deleted: Vec<bool>,
}

impl HnswIndex {
    pub fn new(metric: VectorMetric, m: usize, ef_construction: usize) -> Self {
        Self {
            metric,
            m: m.max(4),
            ef_construction: ef_construction.max(16),
            entry_point: None,
            max_level: 0,
            next_node_id: 0,
            live_count: 0,
            dead_count: 0,
            generation: 0,
            nodes: Vec::new(),
            id_to_node: HashMap::new(),
        }
    }

    #[inline]
    pub fn m_max0(&self) -> usize {
        self.m * 2
    }

    #[inline]
    pub fn m_max(&self, layer: usize) -> usize {
        if layer == 0 {
            self.m_max0()
        } else {
            self.m
        }
    }

    pub fn len(&self) -> usize {
        self.live_count + self.dead_count
    }

    pub fn live_len(&self) -> usize {
        self.live_count
    }

    pub fn dead_len(&self) -> usize {
        self.dead_count
    }

    pub fn max_level(&self) -> usize {
        self.max_level
    }

    pub fn entry_point(&self) -> Option<u32> {
        self.entry_point
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn is_empty(&self) -> bool {
        self.live_count == 0
    }

    pub fn hierarchy_stats(&self) -> HnswHierarchyStats {
        let mut nodes_per_level = vec![0usize; self.max_level + 1];
        let mut max_deg0 = 0usize;
        let mut max_deg_upper = 0usize;
        for node in self.nodes.iter().flatten() {
            let lvl = node.level as usize;
            for l in 0..=lvl.min(self.max_level) {
                nodes_per_level[l] += 1;
            }
            if let Some(l0) = node.layers.first() {
                if l0.len() > max_deg0 {
                    max_deg0 = l0.len();
                }
            }
            for upper in node.layers.iter().skip(1) {
                if upper.len() > max_deg_upper {
                    max_deg_upper = upper.len();
                }
            }
        }
        HnswHierarchyStats {
            max_level: self.max_level,
            total_nodes: self.len(),
            live_nodes: self.live_count,
            dead_nodes: self.dead_count,
            nodes_per_level,
            max_degree_layer0: max_deg0,
            max_degree_upper: max_deg_upper,
        }
    }

    #[inline]
    fn node(&self, id: u32) -> &HnswNode {
        self.nodes[id as usize]
            .as_ref()
            .expect("HNSW node_id must exist")
    }

    #[inline]
    fn node_mut(&mut self, id: u32) -> &mut HnswNode {
        self.nodes[id as usize]
            .as_mut()
            .expect("HNSW node_id must exist")
    }

    #[inline]
    fn distance(&self, a: &[f64], b: &[f64]) -> f64 {
        metric_dist(self.metric, a, b)
    }

    /// Deterministic exponential level assignment: `floor(-ln(u) * (1 / ln(M)))`.
    fn assign_level(&self, node_id: u32, record_id: &str) -> usize {
        let mut seed = fnv1a_64(record_id.as_bytes());
        seed ^= (node_id as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        seed ^= self.generation.wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let h = splitmix64(seed);
        let u = ((h >> 11) as f64 + 0.5) / ((1u64 << 53) as f64);
        let m_l = 1.0 / (self.m.max(2) as f64).ln();
        let lvl = (-u.ln() * m_l).floor() as usize;
        lvl.min(MAX_HNSW_LEVEL)
    }

    /// Incrementally insert or update `id` with `vec`, returning the exact mutation delta across
    /// all modified hierarchy levels for atomic `NXHN` v2 persistence.
    pub fn upsert(&mut self, id: String, vec: Vec<f64>) -> HnswMutationDelta {
        let mut delta = HnswMutationDelta::default();
        if let Some(old_id) = self.id_to_node.remove(&id) {
            if let Some(Some(old_node)) = self.nodes.get_mut(old_id as usize) {
                if !old_node.deleted {
                    old_node.deleted = true;
                    self.live_count = self.live_count.saturating_sub(1);
                    self.dead_count += 1;
                    delta.dirty_nodes.insert(old_id);
                }
            }
        }
        self.insert_internal(id, vec, &mut delta);
        self.generation = self.generation.saturating_add(1);
        if self.maybe_compact() {
            delta.dirty_nodes.clear();
            delta.upserted_record_ids.clear();
            delta.removed_record_ids.clear();
            delta.full_rewrite = true;
        }
        delta
    }

    /// Backward-compatible alias for `upsert`.
    pub fn insert(&mut self, id: String, vec: Vec<f64>) -> HnswMutationDelta {
        self.upsert(id, vec)
    }

    /// Incrementally tombstone `id`, returning `Some(delta)` if present (compacting when dead ratio >= 25%).
    pub fn remove(&mut self, id: &str) -> Option<HnswMutationDelta> {
        let node_id = self.id_to_node.remove(id)?;
        let mut delta = HnswMutationDelta::default();
        if let Some(Some(node)) = self.nodes.get_mut(node_id as usize) {
            if !node.deleted {
                node.deleted = true;
                self.live_count = self.live_count.saturating_sub(1);
                self.dead_count += 1;
                delta.dirty_nodes.insert(node_id);
                delta.removed_record_ids.push(id.to_string());
            }
        }
        self.generation = self.generation.saturating_add(1);
        if self.live_count == 0 {
            self.nodes.clear();
            self.id_to_node.clear();
            self.entry_point = None;
            self.max_level = 0;
            self.next_node_id = 0;
            self.dead_count = 0;
            delta.dirty_nodes.clear();
            delta.upserted_record_ids.clear();
            delta.removed_record_ids.clear();
            delta.full_rewrite = true;
            return Some(delta);
        }
        if self.maybe_compact() {
            delta.dirty_nodes.clear();
            delta.upserted_record_ids.clear();
            delta.removed_record_ids.clear();
            delta.full_rewrite = true;
        }
        Some(delta)
    }

    fn insert_internal(&mut self, id: String, vec: Vec<f64>, delta: &mut HnswMutationDelta) {
        let new_id = self.next_node_id;
        self.next_node_id = self.next_node_id.checked_add(1).expect("HNSW node_id overflow");
        let node_level = self.assign_level(new_id, &id);

        if (new_id as usize) >= self.nodes.len() {
            self.nodes.resize_with(new_id as usize + 1, || None);
        }
        self.nodes[new_id as usize] = Some(HnswNode {
            node_id: new_id,
            record_id: id.clone(),
            vec,
            level: node_level as u8,
            layers: vec![Vec::new(); node_level + 1],
            deleted: false,
        });
        self.id_to_node.insert(id.clone(), new_id);
        self.live_count += 1;
        delta.dirty_nodes.insert(new_id);
        delta.upserted_record_ids.push((id, new_id));

        let Some(mut curr_ep) = self.entry_point else {
            self.entry_point = Some(new_id);
            self.max_level = node_level;
            return;
        };

        let query_vec = self.node(new_id).vec.clone();
        let top_level = self.max_level;

        // Phase 1: Greedy top-down descent from `max_level` down to `node_level + 1`
        if top_level > node_level {
            for l in (node_level + 1..=top_level).rev() {
                curr_ep = self.search_layer_greedy(&query_vec, curr_ep, l);
            }
        }

        // Phase 2: Beam search & bidirectional neighbor linking on layers `min(node_level, top_level) ..= 0`
        let start_layer = node_level.min(top_level);
        for l in (0..=start_layer).rev() {
            let candidates = self.search_layer(&query_vec, curr_ep, self.ef_construction, l);
            if let Some(&(_, closest_id)) = candidates.first() {
                curr_ep = closest_id;
            }
            let max_m = self.m_max(l);
            let chosen = self.select_neighbors_heuristic(&query_vec, &candidates, max_m, Some(new_id));
            self.node_mut(new_id).layers[l] = chosen.clone();

            for &nb in &chosen {
                let needs_prune = {
                    let nb_node = self.node_mut(nb);
                    if l >= nb_node.layers.len() || nb_node.layers[l].contains(&new_id) {
                        false
                    } else {
                        nb_node.layers[l].push(new_id);
                        delta.dirty_nodes.insert(nb);
                        nb_node.layers[l].len() > max_m
                    }
                };
                if needs_prune {
                    let nb_vec = self.node(nb).vec.clone();
                    let nb_cands: Vec<(f64, u32)> = self
                        .node(nb)
                        .layers[l]
                        .iter()
                        .copied()
                        .map(|other| (self.distance(&nb_vec, &self.node(other).vec), other))
                        .collect();
                    let pruned =
                        self.select_neighbors_heuristic(&nb_vec, &nb_cands, max_m, Some(nb));
                    self.node_mut(nb).layers[l] = pruned;
                    delta.dirty_nodes.insert(nb);
                }
            }
        }

        if node_level > self.max_level {
            self.entry_point = Some(new_id);
            self.max_level = node_level;
        }
    }

    /// Standard HNSW Algorithm 4 diverse neighbor selection with `keepPrunedConnections = true`.
    fn select_neighbors_heuristic(
        &self,
        base_vec: &[f64],
        candidates: &[(f64, u32)],
        max_m: usize,
        exclude: Option<u32>,
    ) -> Vec<u32> {
        let mut sorted: Vec<(f64, u32)> = candidates
            .iter()
            .copied()
            .filter(|&(_, id)| Some(id) != exclude)
            .collect();
        sorted.sort_by(|a, b| {
            a.0.partial_cmp(&b.0)
                .unwrap_or(Ordering::Equal)
                .then_with(|| a.1.cmp(&b.1))
        });
        sorted.dedup_by_key(|c| c.1);

        // Prefer live nodes first; retain tombstoned only as fallback if graph would disconnect.
        let mut live_cands = Vec::with_capacity(sorted.len());
        let mut dead_cands = Vec::new();
        for c in sorted {
            if self.node(c.1).deleted {
                dead_cands.push(c);
            } else {
                live_cands.push(c);
            }
        }

        let mut selected: Vec<u32> = Vec::with_capacity(max_m);
        let mut discarded: Vec<u32> = Vec::new();

        for (dist_to_base, cand_id) in live_cands {
            if selected.len() >= max_m {
                break;
            }
            let cand_vec = &self.node(cand_id).vec;
            let mut is_closer_to_existing = false;
            for &sel_id in &selected {
                let d_sel = self.distance(cand_vec, &self.node(sel_id).vec);
                if d_sel < dist_to_base {
                    is_closer_to_existing = true;
                    break;
                }
            }
            if !is_closer_to_existing {
                selected.push(cand_id);
            } else {
                discarded.push(cand_id);
            }
        }

        for cand_id in discarded {
            if selected.len() >= max_m {
                break;
            }
            selected.push(cand_id);
        }
        if selected.is_empty() {
            for (_, cand_id) in dead_cands {
                if selected.len() >= max_m {
                    break;
                }
                selected.push(cand_id);
            }
        }
        let _ = base_vec;
        selected
    }

    /// Greedy descent on upper layer `layer` (ef = 1).
    fn search_layer_greedy(&self, query: &[f64], mut curr: u32, layer: usize) -> u32 {
        let mut curr_dist = self.distance(query, &self.node(curr).vec);
        loop {
            let mut improved = false;
            let nbs = self.node(curr).layers.get(layer).map(|v| v.as_slice()).unwrap_or(&[]);
            for &nb in nbs {
                let d = self.distance(query, &self.node(nb).vec);
                if d < curr_dist {
                    curr_dist = d;
                    curr = nb;
                    improved = true;
                }
            }
            if !improved {
                return curr;
            }
        }
    }

    /// Beam search on layer `layer` returning up to `ef` closest `(dist, node_id)` sorted ascending.
    fn search_layer(&self, query: &[f64], entry: u32, ef: usize, layer: usize) -> Vec<(f64, u32)> {
        let ef = ef.max(1);
        let mut visited: HashSet<u32> = HashSet::with_capacity(ef * 4);
        let mut candidates: BinaryHeap<MinCand> = BinaryHeap::new();
        let mut results: BinaryHeap<MaxCand> = BinaryHeap::new();

        let d0 = self.distance(query, &self.node(entry).vec);
        visited.insert(entry);
        candidates.push(MinCand { dist: d0, id: entry });
        results.push(MaxCand { dist: d0, id: entry });

        while let Some(curr) = candidates.pop() {
            if results.len() >= ef {
                if let Some(worst) = results.peek() {
                    if curr.dist > worst.dist {
                        break;
                    }
                }
            }
            let nbs = self
                .node(curr.id)
                .layers
                .get(layer)
                .map(|v| v.as_slice())
                .unwrap_or(&[]);
            for &nb in nbs {
                if visited.insert(nb) {
                    let d = self.distance(query, &self.node(nb).vec);
                    let accept = results.len() < ef
                        || results.peek().map(|w| d < w.dist).unwrap_or(true);
                    if accept {
                        candidates.push(MinCand { dist: d, id: nb });
                        results.push(MaxCand { dist: d, id: nb });
                        if results.len() > ef {
                            results.pop();
                        }
                    }
                }
            }
        }

        let mut out: Vec<(f64, u32)> = results.into_iter().map(|c| (c.dist, c.id)).collect();
        out.sort_by(|a, b| {
            a.0.partial_cmp(&b.0)
                .unwrap_or(Ordering::Equal)
                .then_with(|| a.1.cmp(&b.1))
        });
        out
    }

    /// Top-down multi-layer HNSW KNN search returning up to `k` live `(record_id, distance)`.
    pub fn search_knn(&self, query: &[f64], k: usize, ef: usize) -> Vec<(String, f64)> {
        if self.live_count == 0 || k == 0 {
            return Vec::new();
        }
        let Some(mut curr_ep) = self.entry_point else {
            return Vec::new();
        };

        // Top-down greedy descent through upper hierarchy layers (`max_level` down to `1`)
        for l in (1..=self.max_level).rev() {
            curr_ep = self.search_layer_greedy(query, curr_ep, l);
        }

        // Beam search at layer 0 with tombstone-aware `ef`
        let search_ef = ef
            .max(k)
            .saturating_add(self.dead_count.min(k.saturating_mul(4)));
        let found = self.search_layer(query, curr_ep, search_ef, 0);
        found
            .into_iter()
            .filter_map(|(dist, nid)| {
                let n = self.node(nid);
                if n.deleted {
                    None
                } else {
                    Some((n.record_id.clone(), dist))
                }
            })
            .take(k)
            .collect()
    }

    fn maybe_compact(&mut self) -> bool {
        let total = self.len();
        if total < 64 {
            return false;
        }
        if self.dead_count * 4 >= total {
            self.compact();
            return true;
        }
        false
    }

    /// Compact all tombstoned nodes out of the hierarchy while preserving all live vectors.
    pub fn compact(&mut self) {
        let live_items: Vec<(String, Vec<f64>)> = self
            .nodes
            .iter()
            .flatten()
            .filter(|n| !n.deleted)
            .map(|n| (n.record_id.clone(), n.vec.clone()))
            .collect();
        let next_gen = self.generation.saturating_add(1);
        let mut rebuilt = Self::new(self.metric, self.m, self.ef_construction);
        rebuilt.generation = next_gen;
        let mut scratch = HnswMutationDelta::default();
        for (id, vec) in live_items {
            rebuilt.insert_internal(id, vec, &mut scratch);
        }
        *self = rebuilt;
    }

    // =========================================================================
    // NXHN v2 Binary Encoding, Decoding, Atomic Delta Batching & Validation
    // =========================================================================

    pub fn index_prefix(ns: &str, db: &str, table: &str, index_name: &str) -> Vec<u8> {
        encode_key(PREFIX_VEC_GRAPH, &[ns, db, table, index_name])
    }

    pub fn meta_key(ns: &str, db: &str, table: &str, index_name: &str) -> Vec<u8> {
        encode_key(PREFIX_VEC_GRAPH, &[ns, db, table, index_name, "_meta"])
    }

    pub fn node_key(ns: &str, db: &str, table: &str, index_name: &str, node_id: u32) -> Vec<u8> {
        encode_key(
            PREFIX_VEC_GRAPH,
            &[ns, db, table, index_name, "n", &format!("{:010}", node_id)],
        )
    }

    pub fn id_key(ns: &str, db: &str, table: &str, index_name: &str, record_id: &str) -> Vec<u8> {
        encode_key(PREFIX_VEC_GRAPH, &[ns, db, table, index_name, "id", record_id])
    }

    pub fn encode_meta(&self) -> [u8; NXHN_META_LEN] {
        let mut out = [0u8; NXHN_META_LEN];
        out[0..4].copy_from_slice(&NXHN_META_MAGIC);
        out[4] = NXHN_FORMAT_VERSION;
        out[5] = metric_to_u8(self.metric);
        out[6..8].copy_from_slice(&NXHN_META_FLAG_CLEAN.to_le_bytes());
        out[8..12].copy_from_slice(&(self.m as u32).to_le_bytes());
        out[12..16].copy_from_slice(&(self.ef_construction as u32).to_le_bytes());
        out[16..20].copy_from_slice(&self.entry_point.unwrap_or(u32::MAX).to_le_bytes());
        out[20..24].copy_from_slice(&(self.max_level as u32).to_le_bytes());
        out[24..28].copy_from_slice(&self.next_node_id.to_le_bytes());
        out[28..32].copy_from_slice(&(self.live_count as u32).to_le_bytes());
        out[32..36].copy_from_slice(&(self.dead_count as u32).to_le_bytes());
        out[36..44].copy_from_slice(&self.generation.to_le_bytes());
        out[44..52].copy_from_slice(&(self.len() as u64).to_le_bytes());
        let csum = fnv1a_64(&out[0..52]);
        out[52..60].copy_from_slice(&csum.to_le_bytes());
        out
    }

    fn encode_node(node: &HnswNode) -> Vec<u8> {
        let rid_bytes = node.record_id.as_bytes();
        let nb_total: usize = node.layers.iter().map(|l| l.len()).sum();
        let cap = 16
            + rid_bytes.len()
            + 4
            + node.vec.len() * 8
            + node.layers.len() * 4
            + nb_total * 4
            + 8;
        let mut out = Vec::with_capacity(cap);
        out.extend_from_slice(&NXHN_NODE_MAGIC);
        out.push(NXHN_FORMAT_VERSION);
        out.push(node.level);
        out.push(if node.deleted { NXND_FLAG_DELETED } else { 0 });
        out.push(0);
        out.extend_from_slice(&node.node_id.to_le_bytes());
        out.extend_from_slice(&(rid_bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(rid_bytes);
        out.extend_from_slice(&(node.vec.len() as u32).to_le_bytes());
        for &v in &node.vec {
            out.extend_from_slice(&v.to_le_bytes());
        }
        for layer in &node.layers {
            out.extend_from_slice(&(layer.len() as u32).to_le_bytes());
            for &nb in layer {
                out.extend_from_slice(&nb.to_le_bytes());
            }
        }
        let csum = fnv1a_64(&out);
        out.extend_from_slice(&csum.to_le_bytes());
        out
    }

    fn decode_node(bytes: &[u8]) -> Result<HnswNode> {
        if bytes.len() < 16 + 4 + 8 {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: truncated node record ({} bytes)",
                bytes.len()
            ));
        }
        let payload_len = bytes.len() - 8;
        let expected_csum = u64::from_le_bytes(bytes[payload_len..].try_into().unwrap());
        let actual_csum = fnv1a_64(&bytes[..payload_len]);
        if expected_csum != actual_csum {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: node checksum mismatch"
            ));
        }
        if bytes[0..4] != NXHN_NODE_MAGIC {
            return Err(anyhow!("HNSW NXHN v2 corruption: invalid node magic"));
        }
        if bytes[4] != NXHN_FORMAT_VERSION {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: unsupported node format version {}",
                bytes[4]
            ));
        }
        let level = bytes[5];
        if (level as usize) > MAX_HNSW_LEVEL {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: node level {} exceeds MAX_HNSW_LEVEL {}",
                level,
                MAX_HNSW_LEVEL
            ));
        }
        let deleted = (bytes[6] & NXND_FLAG_DELETED) != 0;
        let node_id = u32::from_le_bytes(bytes[8..12].try_into().unwrap());
        let mut pos = 12usize;

        let read_u32 = |p: &mut usize| -> Result<u32> {
            let s = bytes
                .get(*p..*p + 4)
                .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: EOF reading u32"))?;
            *p += 4;
            Ok(u32::from_le_bytes(s.try_into().unwrap()))
        };

        let rid_len = read_u32(&mut pos)? as usize;
        let rid_slice = bytes
            .get(pos..pos + rid_len)
            .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: EOF reading record_id"))?;
        let record_id = std::str::from_utf8(rid_slice)
            .map_err(|_| anyhow!("HNSW NXHN v2 corruption: non-UTF8 record_id"))?
            .to_string();
        pos += rid_len;

        let dim = read_u32(&mut pos)? as usize;
        let vec_bytes_len = dim
            .checked_mul(8)
            .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: vector dimension overflow"))?;
        let vec_slice = bytes
            .get(pos..pos + vec_bytes_len)
            .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: EOF reading vector payload"))?;
        let mut vec = Vec::with_capacity(dim);
        for chunk in vec_slice.chunks_exact(8) {
            vec.push(f64::from_le_bytes(chunk.try_into().unwrap()));
        }
        pos += vec_bytes_len;

        let layer_count = level as usize + 1;
        let mut layers = Vec::with_capacity(layer_count);
        for _ in 0..layer_count {
            let nb_cnt = read_u32(&mut pos)? as usize;
            let nb_bytes_len = nb_cnt
                .checked_mul(4)
                .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: neighbor count overflow"))?;
            let nb_slice = bytes
                .get(pos..pos + nb_bytes_len)
                .ok_or_else(|| anyhow!("HNSW NXHN v2 corruption: EOF reading neighbors"))?;
            let mut nbs = Vec::with_capacity(nb_cnt);
            for chunk in nb_slice.chunks_exact(4) {
                nbs.push(u32::from_le_bytes(chunk.try_into().unwrap()));
            }
            pos += nb_bytes_len;
            layers.push(nbs);
        }

        if pos != payload_len {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: trailing {} unparsed byte(s) in node {}",
                payload_len.saturating_sub(pos),
                node_id
            ));
        }

        Ok(HnswNode {
            node_id,
            record_id,
            vec,
            level,
            layers,
            deleted,
        })
    }

    fn encode_id_mapping(node_id: u32) -> [u8; NXHN_ID_LEN] {
        let mut out = [0u8; NXHN_ID_LEN];
        out[0..4].copy_from_slice(&NXHN_ID_MAGIC);
        out[4] = NXHN_FORMAT_VERSION;
        out[5..9].copy_from_slice(&node_id.to_le_bytes());
        let csum = fnv1a_64(&out[0..9]);
        out[9..17].copy_from_slice(&csum.to_le_bytes());
        out
    }

    fn decode_id_mapping(bytes: &[u8]) -> Result<u32> {
        if bytes.len() != NXHN_ID_LEN {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: invalid id mapping length {} (expected {})",
                bytes.len(),
                NXHN_ID_LEN
            ));
        }
        if bytes[0..4] != NXHN_ID_MAGIC {
            return Err(anyhow!("HNSW NXHN v2 corruption: invalid id mapping magic"));
        }
        if bytes[4] != NXHN_FORMAT_VERSION {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: unsupported id mapping format version {}",
                bytes[4]
            ));
        }
        let expected_csum = u64::from_le_bytes(bytes[9..17].try_into().unwrap());
        let actual_csum = fnv1a_64(&bytes[0..9]);
        if expected_csum != actual_csum {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: id mapping checksum mismatch"
            ));
        }
        Ok(u32::from_le_bytes(bytes[5..9].try_into().unwrap()))
    }

    /// Build a single atomic `Vec<BatchOp>` for either an incremental delta (`O(M * L)` keys)
    /// or a full compacted/migrated write (atomically deleting stale keys under the index prefix).
    pub fn build_persist_ops(
        &self,
        ns: &str,
        db: &str,
        table: &str,
        index_name: &str,
        delta: &HnswMutationDelta,
        stale_keys_for_full_rewrite: Option<&[Vec<u8>]>,
    ) -> (Vec<BatchOp>, HnswWriteStats) {
        let mut ops = Vec::new();
        let mut stats = HnswWriteStats {
            full_rewrite: delta.full_rewrite,
            ..Default::default()
        };

        if delta.full_rewrite {
            if let Some(old_keys) = stale_keys_for_full_rewrite {
                for k in old_keys {
                    ops.push(BatchOp::Delete(k.clone()));
                    stats.key_deletes += 1;
                }
            }
            let meta_bytes = self.encode_meta().to_vec();
            stats.bytes_written += meta_bytes.len();
            stats.key_puts += 1;
            ops.push(BatchOp::Put(
                Self::meta_key(ns, db, table, index_name),
                meta_bytes,
            ));

            for node in self.nodes.iter().flatten() {
                let encoded = Self::encode_node(node);
                stats.bytes_written += encoded.len();
                stats.key_puts += 1;
                stats.dirty_nodes_count += 1;
                ops.push(BatchOp::Put(
                    Self::node_key(ns, db, table, index_name, node.node_id),
                    encoded,
                ));
                if !node.deleted {
                    let id_bytes = Self::encode_id_mapping(node.node_id).to_vec();
                    stats.bytes_written += id_bytes.len();
                    stats.key_puts += 1;
                    ops.push(BatchOp::Put(
                        Self::id_key(ns, db, table, index_name, &node.record_id),
                        id_bytes,
                    ));
                }
            }
            return (ops, stats);
        }

        // Incremental atomic write: `_meta` + ONLY dirty `n/<id>` across all hierarchy levels + changed `id/<record_id>`!
        let meta_bytes = self.encode_meta().to_vec();
        stats.bytes_written += meta_bytes.len();
        stats.key_puts += 1;
        ops.push(BatchOp::Put(
            Self::meta_key(ns, db, table, index_name),
            meta_bytes,
        ));

        for &nid in &delta.dirty_nodes {
            if let Some(Some(node)) = self.nodes.get(nid as usize) {
                let encoded = Self::encode_node(node);
                stats.bytes_written += encoded.len();
                stats.key_puts += 1;
                stats.dirty_nodes_count += 1;
                ops.push(BatchOp::Put(
                    Self::node_key(ns, db, table, index_name, nid),
                    encoded,
                ));
            }
        }

        let upserted_set: HashSet<&str> = delta
            .upserted_record_ids
            .iter()
            .map(|(rid, _)| rid.as_str())
            .collect();
        for rid in &delta.removed_record_ids {
            if !upserted_set.contains(rid.as_str()) {
                ops.push(BatchOp::Delete(Self::id_key(ns, db, table, index_name, rid)));
                stats.key_deletes += 1;
            }
        }
        for (rid, nid) in &delta.upserted_record_ids {
            let id_bytes = Self::encode_id_mapping(*nid).to_vec();
            stats.bytes_written += id_bytes.len();
            stats.key_puts += 1;
            ops.push(BatchOp::Put(
                Self::id_key(ns, db, table, index_name, rid),
                id_bytes,
            ));
        }

        (ops, stats)
    }

    /// Build a full-rewrite atomic `Vec<BatchOp>` for initial backfill or legacy migration.
    pub fn build_full_rewrite_ops(
        &self,
        ns: &str,
        db: &str,
        table: &str,
        index_name: &str,
        stale_keys: &[Vec<u8>],
    ) -> (Vec<BatchOp>, HnswWriteStats) {
        let delta = HnswMutationDelta {
            full_rewrite: true,
            ..Default::default()
        };
        self.build_persist_ops(ns, db, table, index_name, &delta, Some(stale_keys))
    }

    /// Strictly load and validate an `NXHN` v2 index (or detect a clean legacy v1 monolithic JSON
    /// blob needing atomic migration). Fails closed on ANY partial upgrade, missing node,
    /// checksum mismatch, or graph/mapping invariant violation.
    pub fn load_from_entries(
        index_prefix: &[u8],
        entries: &[(Vec<u8>, Vec<u8>)],
    ) -> Result<HnswLoadOutcome> {
        if entries.is_empty() {
            return Ok(HnswLoadOutcome::Empty);
        }

        // Check for legacy v1 monolithic JSON entry (`key == index_prefix`)
        let mut legacy_v1_raw: Option<&[u8]> = None;
        let mut meta_raw: Option<&[u8]> = None;
        let mut node_entries: Vec<(u32, &[u8])> = Vec::new();
        let mut id_entries: Vec<(String, &[u8])> = Vec::new();

        for (k, v) in entries {
            if k.as_slice() == index_prefix {
                legacy_v1_raw = Some(v.as_slice());
                continue;
            }
            if !k.starts_with(index_prefix) {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: unexpected key outside index prefix"
                ));
            }
            let tail = &k[index_prefix.len()..];
            let parts: Vec<&[u8]> = tail.split(|&b| b == 0x00).filter(|p| !p.is_empty()).collect();
            match parts.as_slice() {
                [b"_meta"] => {
                    meta_raw = Some(v.as_slice());
                }
                [b"n", nid_bytes] => {
                    let nid_str = std::str::from_utf8(nid_bytes)
                        .map_err(|_| anyhow!("HNSW NXHN v2 corruption: non-UTF8 node key"))?;
                    let nid = nid_str.parse::<u32>().map_err(|_| {
                        anyhow!("HNSW NXHN v2 corruption: invalid node key '{}'", nid_str)
                    })?;
                    node_entries.push((nid, v.as_slice()));
                }
                [b"id", rid_bytes] => {
                    let rid = std::str::from_utf8(rid_bytes)
                        .map_err(|_| anyhow!("HNSW NXHN v2 corruption: non-UTF8 id mapping key"))?
                        .to_string();
                    id_entries.push((rid, v.as_slice()));
                }
                _ => {
                    return Err(anyhow!(
                        "HNSW NXHN v2 corruption: unrecognized subkey under PREFIX_VEC_GRAPH"
                    ));
                }
            }
        }

        // Clean legacy v1 migration path (ONLY if NO v2 keys coexist alongside legacy v1)
        if let Some(raw_v1) = legacy_v1_raw {
            if meta_raw.is_some() || !node_entries.is_empty() || !id_entries.is_empty() {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: mixed legacy v1 and partial v2 index keys detected"
                ));
            }
            let legacy: LegacyV1HnswJson = serde_json::from_slice(raw_v1).map_err(|e| {
                anyhow!(
                    "HNSW legacy v1 migration failed: corrupt v1 JSON blob: {}",
                    e
                )
            })?;
            let mut migrated = Self::new(legacy.metric, legacy.m, legacy.ef_construction);
            let mut scratch = HnswMutationDelta::default();
            for (i, (rec_id, vec)) in legacy.nodes.into_iter().enumerate() {
                let is_del = legacy.deleted.get(i).copied().unwrap_or(false);
                if !is_del {
                    migrated.insert_internal(rec_id, vec, &mut scratch);
                }
            }
            migrated.generation = 1;
            return Ok(HnswLoadOutcome::LegacyV1NeedsMigration(migrated));
        }

        let meta_bytes = meta_raw.ok_or_else(|| {
            anyhow!(
                "HNSW NXHN v2 corruption: missing _meta header ({} orphaned node/id keys found)",
                node_entries.len() + id_entries.len()
            )
        })?;

        if meta_bytes.len() != NXHN_META_LEN {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: invalid _meta length {} (expected {})",
                meta_bytes.len(),
                NXHN_META_LEN
            ));
        }
        if meta_bytes[0..4] != NXHN_META_MAGIC {
            return Err(anyhow!("HNSW NXHN v2 corruption: invalid _meta magic"));
        }
        if meta_bytes[4] != NXHN_FORMAT_VERSION {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: unsupported format version {} (expected {})",
                meta_bytes[4],
                NXHN_FORMAT_VERSION
            ));
        }
        let expected_csum = u64::from_le_bytes(meta_bytes[52..60].try_into().unwrap());
        let actual_csum = fnv1a_64(&meta_bytes[0..52]);
        if expected_csum != actual_csum {
            return Err(anyhow!("HNSW NXHN v2 corruption: _meta checksum mismatch"));
        }

        let metric = metric_from_u8(meta_bytes[5])?;
        let flags = u16::from_le_bytes(meta_bytes[6..8].try_into().unwrap());
        if (flags & NXHN_META_FLAG_CLEAN) == 0 {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: _meta missing CLEAN_COMMIT flag"
            ));
        }
        let m = u32::from_le_bytes(meta_bytes[8..12].try_into().unwrap()) as usize;
        let ef_construction = u32::from_le_bytes(meta_bytes[12..16].try_into().unwrap()) as usize;
        let ep_raw = u32::from_le_bytes(meta_bytes[16..20].try_into().unwrap());
        let entry_point = if ep_raw == u32::MAX {
            None
        } else {
            Some(ep_raw)
        };
        let max_level = u32::from_le_bytes(meta_bytes[20..24].try_into().unwrap()) as usize;
        let next_node_id = u32::from_le_bytes(meta_bytes[24..28].try_into().unwrap());
        let live_count = u32::from_le_bytes(meta_bytes[28..32].try_into().unwrap()) as usize;
        let dead_count = u32::from_le_bytes(meta_bytes[32..36].try_into().unwrap()) as usize;
        let generation = u64::from_le_bytes(meta_bytes[36..44].try_into().unwrap());
        let expected_node_count = u64::from_le_bytes(meta_bytes[44..52].try_into().unwrap()) as usize;

        if m < 4 || max_level > MAX_HNSW_LEVEL {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: invalid parameters (m={}, max_level={})",
                m,
                max_level
            ));
        }
        if expected_node_count != live_count + dead_count {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: node_count {} != live({}) + dead({})",
                expected_node_count,
                live_count,
                dead_count
            ));
        }
        if node_entries.len() != expected_node_count {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: expected {} stored node records, found {}",
                expected_node_count,
                node_entries.len()
            ));
        }

        let mut nodes: Vec<Option<HnswNode>> = vec![None; next_node_id as usize];
        let mut actual_live = 0usize;
        let mut actual_dead = 0usize;
        for (key_nid, raw_node) in node_entries {
            let node = Self::decode_node(raw_node)?;
            if node.node_id != key_nid {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: node key {} disagrees with payload node_id {}",
                    key_nid,
                    node.node_id
                ));
            }
            if node.node_id >= next_node_id {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: node_id {} >= next_node_id {}",
                    node.node_id,
                    next_node_id
                ));
            }
            if (node.level as usize) > max_level {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: node {} level {} > max_level {}",
                    node.node_id,
                    node.level,
                    max_level
                ));
            }
            if node.deleted {
                actual_dead += 1;
            } else {
                actual_live += 1;
            }
            let nid = node.node_id as usize;
            nodes[nid] = Some(node);
        }

        if actual_live != live_count || actual_dead != dead_count {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: node count mismatch (meta live={}/dead={}, actual live={}/dead={})",
                live_count,
                dead_count,
                actual_live,
                actual_dead
            ));
        }

        // Validate entry_point and every neighbor reference across all hierarchy levels
        if let Some(ep) = entry_point {
            let ep_node = nodes
                .get(ep as usize)
                .and_then(|n| n.as_ref())
                .ok_or_else(|| {
                    anyhow!(
                        "HNSW NXHN v2 corruption: entry_point node {} missing",
                        ep
                    )
                })?;
            if (ep_node.level as usize) != max_level {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: entry_point {} level {} != max_level {}",
                    ep,
                    ep_node.level,
                    max_level
                ));
            }
        } else if live_count > 0 {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: missing entry_point despite {} live nodes",
                live_count
            ));
        }

        for node in nodes.iter().flatten() {
            for (l, nbs) in node.layers.iter().enumerate() {
                for &nb in nbs {
                    let nb_node = nodes
                        .get(nb as usize)
                        .and_then(|n| n.as_ref())
                        .ok_or_else(|| {
                            anyhow!(
                                "HNSW NXHN v2 corruption: dangling neighbor {} from node {} at layer {}",
                                nb,
                                node.node_id,
                                l
                            )
                        })?;
                    if (nb_node.level as usize) < l {
                        return Err(anyhow!(
                            "HNSW NXHN v2 corruption: neighbor {} (level {}) referenced at higher layer {}",
                            nb,
                            nb_node.level,
                            l
                        ));
                    }
                }
            }
        }

        // Validate record-ID mapping keys against live nodes (bijective consistency!)
        if id_entries.len() != live_count {
            return Err(anyhow!(
                "HNSW NXHN v2 corruption: id mapping count {} != live_count {}",
                id_entries.len(),
                live_count
            ));
        }
        let mut id_to_node = HashMap::with_capacity(live_count);
        for (rid, raw_id) in id_entries {
            let nid = Self::decode_id_mapping(raw_id)?;
            let target = nodes
                .get(nid as usize)
                .and_then(|n| n.as_ref())
                .ok_or_else(|| {
                    anyhow!(
                        "HNSW NXHN v2 corruption: id mapping '{}' points to missing node {}",
                        rid,
                        nid
                    )
                })?;
            if target.deleted || target.record_id != rid {
                return Err(anyhow!(
                    "HNSW NXHN v2 corruption: id mapping '{}' -> node {} disagrees with node state (record_id='{}', deleted={})",
                    rid,
                    nid,
                    target.record_id,
                    target.deleted
                ));
            }
            id_to_node.insert(rid, nid);
        }

        Ok(HnswLoadOutcome::LoadedV2(Self {
            metric,
            m,
            ef_construction,
            entry_point,
            max_level,
            next_node_id,
            live_count,
            dead_count,
            generation,
            nodes,
            id_to_node,
        }))
    }
}
