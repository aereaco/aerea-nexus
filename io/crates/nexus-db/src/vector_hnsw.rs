use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashMap, HashSet};

use crate::parser::VectorMetric;
use crate::stdlib::{cosine_similarity, euclidean_distance, manhattan_distance};
use crate::storage::{encode_key, StorageBackend, PREFIX_VEC_GRAPH};

#[derive(Debug, Clone)]
struct Candidate {
    dist: f64,
    idx: usize,
}

impl PartialEq for Candidate {
    fn eq(&self, other: &Self) -> bool {
        self.idx == other.idx
    }
}
impl Eq for Candidate {}
impl PartialOrd for Candidate {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Candidate {
    fn cmp(&self, other: &Self) -> Ordering {
        // Min-heap by distance
        other
            .dist
            .partial_cmp(&self.dist)
            .unwrap_or(Ordering::Equal)
    }
}

/// Pure-Rust Hierarchical Navigable Small World (HNSW) graph index for fast approximate KNN search,
/// supporting incremental `upsert`/`remove` with tombstone compaction and persistence into `redb`
/// (`PREFIX_VEC_GRAPH`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HnswIndex {
    pub metric: VectorMetric,
    pub m: usize,
    pub ef_construction: usize,
    nodes: Vec<(String, Vec<f64>)>,
    neighbors: Vec<Vec<usize>>,
    /// Per-node tombstone flags for O(1) incremental updates and deletes before periodic compaction.
    #[serde(default)]
    deleted: Vec<bool>,
    /// Fast in-memory `record_id -> node_idx` lookup (rebuilt lazily after deserialization).
    #[serde(skip)]
    id_to_idx: HashMap<String, usize>,
}

impl HnswIndex {
    pub fn new(metric: VectorMetric, m: usize, ef_construction: usize) -> Self {
        Self {
            metric,
            m: m.max(4),
            ef_construction: ef_construction.max(16),
            nodes: Vec::new(),
            neighbors: Vec::new(),
            deleted: Vec::new(),
            id_to_idx: HashMap::new(),
        }
    }

    pub fn to_bytes(&self) -> anyhow::Result<Vec<u8>> {
        Ok(serde_json::to_vec(self)?)
    }

    pub fn from_bytes(raw: &[u8]) -> anyhow::Result<Self> {
        let mut idx: Self = serde_json::from_slice(raw)?;
        idx.rebuild_aux();
        Ok(idx)
    }

    fn rebuild_aux(&mut self) {
        if self.deleted.len() < self.nodes.len() {
            self.deleted.resize(self.nodes.len(), false);
        }
        self.id_to_idx.clear();
        for (i, (id, _)) in self.nodes.iter().enumerate() {
            if !self.deleted[i] {
                self.id_to_idx.insert(id.clone(), i);
            }
        }
    }

    pub fn save_to_storage(
        &self,
        storage: &dyn StorageBackend,
        ns: &str,
        db: &str,
        table: &str,
        index_name: &str,
    ) -> anyhow::Result<()> {
        let key = encode_key(PREFIX_VEC_GRAPH, &[ns, db, table, index_name]);
        storage.put(&key, &self.to_bytes()?)
    }

    pub fn load_from_storage(
        storage: &dyn StorageBackend,
        ns: &str,
        db: &str,
        table: &str,
        index_name: &str,
    ) -> anyhow::Result<Option<Self>> {
        let key = encode_key(PREFIX_VEC_GRAPH, &[ns, db, table, index_name]);
        match storage.get(&key)? {
            Some(raw) => Ok(Some(Self::from_bytes(&raw)?)),
            None => Ok(None),
        }
    }

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn live_len(&self) -> usize {
        if self.deleted.is_empty() {
            self.nodes.len()
        } else {
            self.deleted.iter().filter(|&&d| !d).count()
        }
    }

    pub fn is_empty(&self) -> bool {
        self.live_len() == 0
    }

    #[inline]
    fn is_deleted(&self, idx: usize) -> bool {
        self.deleted.get(idx).copied().unwrap_or(false)
    }

    #[inline]
    fn distance(&self, a: &[f64], b: &[f64]) -> f64 {
        match self.metric {
            VectorMetric::Cosine => 1.0 - cosine_similarity(a, b),
            VectorMetric::Euclidean => euclidean_distance(a, b),
            VectorMetric::Manhattan => manhattan_distance(a, b),
        }
    }

    /// Incrementally insert or replace `id` with `vec` without rebuilding the graph.
    pub fn upsert(&mut self, id: String, vec: Vec<f64>) {
        if self.id_to_idx.is_empty() && !self.nodes.is_empty() {
            self.rebuild_aux();
        }
        if let Some(old_idx) = self.id_to_idx.remove(&id) {
            if old_idx < self.deleted.len() {
                self.deleted[old_idx] = true;
            }
        }
        self.insert_internal(id, vec);
        self.maybe_compact();
    }

    /// Backward-compatible alias for `upsert`.
    pub fn insert(&mut self, id: String, vec: Vec<f64>) {
        self.upsert(id, vec);
    }

    /// Incrementally remove `id` (marks tombstoned and compacts when dead ratio exceeds 25%).
    pub fn remove(&mut self, id: &str) -> bool {
        if self.id_to_idx.is_empty() && !self.nodes.is_empty() {
            self.rebuild_aux();
        }
        if let Some(idx) = self.id_to_idx.remove(id) {
            if idx < self.deleted.len() {
                self.deleted[idx] = true;
            }
            self.maybe_compact();
            return true;
        }
        false
    }

    fn insert_internal(&mut self, id: String, vec: Vec<f64>) {
        let new_idx = self.nodes.len();
        self.nodes.push((id.clone(), vec));
        self.neighbors.push(Vec::new());
        self.deleted.push(false);
        self.id_to_idx.insert(id, new_idx);

        // Find any existing node to start graph traversal (preferring a live node)
        let entry = (0..new_idx).find(|&i| !self.is_deleted(i));
        let Some(entry_idx) = entry else {
            return;
        };

        let nearest = self.search_layer(&self.nodes[new_idx].1, self.ef_construction, entry_idx);
        let chosen: Vec<usize> = nearest
            .into_iter()
            .filter(|c| c.idx != new_idx && !self.is_deleted(c.idx))
            .take(self.m)
            .map(|c| c.idx)
            .collect();

        for &nb in &chosen {
            self.neighbors[new_idx].push(nb);
            if !self.neighbors[nb].contains(&new_idx) {
                self.neighbors[nb].push(new_idx);
                if self.neighbors[nb].len() > self.m * 2 {
                    let nb_vec = self.nodes[nb].1.clone();
                    let metric = self.metric;
                    self.neighbors[nb].sort_by(|&a, &b| {
                        let da = metric_dist(metric, &nb_vec, &self.nodes[a].1);
                        let db = metric_dist(metric, &nb_vec, &self.nodes[b].1);
                        da.partial_cmp(&db).unwrap_or(Ordering::Equal)
                    });
                    self.neighbors[nb].truncate(self.m * 2);
                }
            }
        }
    }

    fn maybe_compact(&mut self) {
        let total = self.nodes.len();
        if total < 32 {
            return;
        }
        let dead = self.deleted.iter().filter(|&&d| d).count();
        if dead * 4 >= total {
            self.compact();
        }
    }

    /// Compact tombstoned nodes out of the graph while preserving all live vectors.
    pub fn compact(&mut self) {
        let live_items: Vec<(String, Vec<f64>)> = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(i, _)| !self.is_deleted(*i))
            .map(|(_, pair)| pair.clone())
            .collect();
        let mut rebuilt = Self::new(self.metric, self.m, self.ef_construction);
        for (id, vec) in live_items {
            rebuilt.insert_internal(id, vec);
        }
        *self = rebuilt;
    }

    pub fn search_knn(&self, query: &[f64], k: usize, ef: usize) -> Vec<(String, f64)> {
        if self.nodes.is_empty() || k == 0 {
            return Vec::new();
        }
        let Some(entry) = (0..self.nodes.len()).find(|&i| !self.is_deleted(i)) else {
            return Vec::new();
        };
        let dead_count = self.deleted.iter().filter(|&&d| d).count();
        let search_ef = ef.max(k).saturating_add(dead_count.min(k * 4));
        let found = self.search_layer(query, search_ef, entry);
        found
            .into_iter()
            .filter(|c| !self.is_deleted(c.idx))
            .take(k)
            .map(|c| (self.nodes[c.idx].0.clone(), c.dist))
            .collect()
    }

    fn search_layer(&self, query: &[f64], ef: usize, entry: usize) -> Vec<Candidate> {
        let mut visited = HashSet::new();
        let mut candidates = BinaryHeap::new();
        let mut results: Vec<Candidate> = Vec::new();

        let d0 = self.distance(query, &self.nodes[entry].1);
        visited.insert(entry);
        candidates.push(Candidate { dist: d0, idx: entry });
        results.push(Candidate { dist: d0, idx: entry });

        while let Some(curr) = candidates.pop() {
            results.sort_by(|a, b| a.dist.partial_cmp(&b.dist).unwrap_or(Ordering::Equal));
            if results.len() >= ef && curr.dist > results[ef - 1].dist {
                break;
            }
            for &nb in &self.neighbors[curr.idx] {
                if visited.insert(nb) {
                    let d = self.distance(query, &self.nodes[nb].1);
                    if results.len() < ef || d < results.last().map(|r| r.dist).unwrap_or(f64::INFINITY) {
                        candidates.push(Candidate { dist: d, idx: nb });
                        results.push(Candidate { dist: d, idx: nb });
                    }
                }
            }
        }

        results.sort_by(|a, b| a.dist.partial_cmp(&b.dist).unwrap_or(Ordering::Equal));
        results.truncate(ef);
        results
    }
}

fn metric_dist(metric: VectorMetric, a: &[f64], b: &[f64]) -> f64 {
    match metric {
        VectorMetric::Cosine => 1.0 - cosine_similarity(a, b),
        VectorMetric::Euclidean => euclidean_distance(a, b),
        VectorMetric::Manhattan => manhattan_distance(a, b),
    }
}
