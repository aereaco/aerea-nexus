import { serveDir } from "https://deno.land/std@0.212.0/http/file_server.ts";
import { join, resolve } from "https://deno.land/std@0.212.0/path/mod.ts";
import { generateManifest } from "./git/manifest.ts";

export type ServerMode = "csr" | "island" | "ssr" | "progressive";

// 1. CLI Arguments & Mode Parsing
function parseArgs() {
  const args = Deno.args;
  let mode: ServerMode | null = null;
  let port = 8081;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--mode" && args[i + 1]) {
      mode = args[++i].toLowerCase() as ServerMode;
    } else if (arg.startsWith("--mode=")) {
      mode = arg.split("=")[1].toLowerCase() as ServerMode;
    } else if (arg === "--port" && args[i + 1]) {
      port = parseInt(args[++i], 10) || 8081;
    } else if (arg.startsWith("--port=")) {
      port = parseInt(arg.split("=")[1], 10) || 8081;
    }
  }

  const isDevAuto = args.includes("--dev:auto");
  const isDev = args.includes("--dev") || isDevAuto;
  const isWatch = args.includes("--watch") || isDev;
  const isAutocommit = isDevAuto || args.includes("--autocommit");
  const isBuild = args.includes("--build") || isDev;

  return { mode, port, isDev, isDevAuto, isWatch, isAutocommit, isBuild };
}

const config = parseArgs();

// 2. Help Guide if run without a mode (e.g. `deno task serve`)
function printHelpGuide() {
  console.log(`
\x1b[1m\x1b[36mNexus-UX Multi-Mode Server Engine\x1b[0m

\x1b[1mUSAGE:\x1b[0m
  deno task serve:<mode> [flags]
  deno run -A scripts/serve.ts --mode <mode> [flags]

\x1b[1mAVAILABLE MODES:\x1b[0m
  \x1b[32mserve:csr\x1b[0m          Pure Client-Side Rendering (SPA shell fallback)
  \x1b[32mserve:island\x1b[0m       Islands Architecture (SSR static layout + isolated interactive island hydration)
  \x1b[32mserve:ssr\x1b[0m          Full Server-Side Rendering (complete pre-assembled DOM tree)
  \x1b[32mserve:progressive\x1b[0m  Progressive / Universal Hydration (SSR on cold hit, CSR for in-app navigation)

\x1b[1mMODIFIER FLAGS:\x1b[0m
  \x1b[33m--watch\x1b[0m            Live-reload watcher on src/ & site/ with WebSocket client injection
  \x1b[33m--dev\x1b[0m              Watch mode + auto-build dist/ on source edits (no autocommit)
  \x1b[33m--dev:auto\x1b[0m         Watch mode + auto-build + automatic git snapshot commits
  \x1b[33m--port <number>\x1b[0m    Specify custom port (default: 8081)

\x1b[1mEXAMPLES:\x1b[0m
  deno task serve:csr
  deno task serve:progressive --dev
  deno task serve:island --watch
  deno task serve:ssr --dev:auto --port 8080
`);
}

if (!config.mode) {
  printHelpGuide();
  Deno.exit(0);
}

const validModes: ServerMode[] = ["csr", "island", "ssr", "progressive"];
if (!validModes.includes(config.mode)) {
  console.error(`\x1b[31mError: Unknown mode "${config.mode}". Valid modes: ${validModes.join(", ")}\x1b[0m`);
  printHelpGuide();
  Deno.exit(1);
}

// 3. Strict Path Resolution — Supports both 9-domain monorepo and standalone single-root repos
const REPO_ROOT = Deno.cwd();
function dirExists(p: string): boolean {
  try {
    return Deno.statSync(p).isDirectory;
  } catch {
    return false;
  }
}
function fileExists(p: string): boolean {
  try {
    return Deno.statSync(p).isFile;
  } catch {
    return false;
  }
}
const HAS_NINE_DOMAINS = dirExists(resolve(REPO_ROOT, "shell")) && dirExists(resolve(REPO_ROOT, "ux"));
const SITE_DIR = HAS_NINE_DOMAINS ? resolve(REPO_ROOT, "shell") : resolve(REPO_ROOT, "site");
const DIST_DIR = HAS_NINE_DOMAINS ? resolve(REPO_ROOT, "ux", "dist") : resolve(REPO_ROOT, "dist");
const SRC_DIR = HAS_NINE_DOMAINS ? resolve(REPO_ROOT, "ux", "src") : resolve(REPO_ROOT, "src");
const DEBOUNCE_MS = 750;

function resolveDomainStaticPath(urlPath: string): string | null {
  const rel = urlPath.replace(/^\/+/, "");
  if (!rel || rel.includes("..")) return null;
  const candidates: string[] = [
    join(SITE_DIR, rel),
    join(REPO_ROOT, "site", rel),
    join(REPO_ROOT, "shell", rel),
    join(REPO_ROOT, "platform", rel),
    join(REPO_ROOT, "labs", rel),
  ];
  if (rel.startsWith("_pages/apps/")) {
    const sub = rel.slice("_pages/apps/".length);
    candidates.unshift(join(REPO_ROOT, "apps", sub), join(REPO_ROOT, "platform", sub));
  } else if (rel.startsWith("_pages/labs/")) {
    const sub = rel.slice("_pages/labs/".length);
    candidates.unshift(join(REPO_ROOT, "labs", sub));
  } else if (rel.startsWith("_pages/docs/")) {
    const sub = rel.slice("_pages/docs/".length);
    candidates.unshift(join(REPO_ROOT, "docs", sub));
  } else if (rel.startsWith("_pages/")) {
    const sub = rel.slice("_pages/".length);
    candidates.unshift(join(REPO_ROOT, "site", "_pages", sub), join(REPO_ROOT, "shell", "_pages", sub));
  }
  for (const c of candidates) {
    if (fileExists(c)) return c;
  }
  return null;
}

const IGNORE_PATTERNS = [
  "/.git/",
  "/.agent/",
  "/.gemini/",
  "/.logs/",
  "/.chats/",
  "/.kilo/",
  "/.system_generated/",
  "/brain/",
  "/plans/",
  "/scratch/",
  "/.vscode/",
  "/.idea/",
  "/dist/",
  ".tempmediaStorage",
  "src/manifest.ts",
  "site/_pages/manifest.json",
  "site/_pages/manifest.ts",
  "deno.lock",
  ".log"
];

function isIgnored(path: string): boolean {
  const norm = path.replace(/\\/g, "/");
  return IGNORE_PATTERNS.some((p) => norm.includes(p) || norm.endsWith(p));
}

// 4. Live-reload (WebSocket)
const clients = new Set<WebSocket>();

function broadcastReload() {
  for (const sock of clients) {
    if (sock.readyState === WebSocket.OPEN) {
      sock.send(JSON.stringify({ type: "reload" }));
    }
  }
}

const RELOAD_CLIENT = `<script>(function(){var p=location.protocol==='https:'?'wss://':'ws://';var s=new WebSocket(p+location.host+'/__reload');s.onmessage=function(){try{sessionStorage.clear();}catch(e){}location.reload();};})();</script>`;

function injectReload(bodyText: string): string {
  if (bodyText.includes("/__reload")) return bodyText;
  return bodyText.replace("</body>", `${RELOAD_CLIENT}</body>`);
}

// 5. Template Extractors & Mode Renderers
function extractHeadMetadata(htmlText: string): { title?: string; icon?: string; route?: string; order?: string } {
  const meta: { title?: string; icon?: string; route?: string; order?: string } = {};

  // Support YAML frontmatter for .md documents
  if (htmlText.startsWith("---")) {
    const end = htmlText.indexOf("---", 3);
    if (end > 3) {
      const yaml = htmlText.slice(3, end);
      const titleMatch = yaml.match(/^title:\s*["']?([^"'\r\n]+)["']?/m);
      if (titleMatch) meta.title = titleMatch[1].trim();
      const iconMatch = yaml.match(/^icon:\s*["']?([^"'\r\n]+)["']?/m);
      if (iconMatch) meta.icon = iconMatch[1].trim();
      const routeMatch = yaml.match(/^route:\s*["']?([^"'\r\n]+)["']?/m);
      if (routeMatch) meta.route = routeMatch[1].trim();
      const orderMatch = yaml.match(/^order:\s*["']?([^"'\r\n]+)["']?/m);
      if (orderMatch) meta.order = orderMatch[1].trim();
      return meta;
    }
  }

  const titleMatch = htmlText.match(/<title[^>]*>([^<]+)<\/title>/i);
  if (titleMatch) meta.title = titleMatch[1].trim();

  const iconMatch = htmlText.match(/<meta\s+[^>]*name=["']icon["'][^>]*content=["']([^"']*)["']/i) ||
    htmlText.match(/<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']icon["']/i);
  if (iconMatch) meta.icon = iconMatch[1].trim();

  const routeMatch = htmlText.match(/<meta\s+[^>]*name=["']route["'][^>]*content=["']([^"']*)["']/i) ||
    htmlText.match(/<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']route["']/i);
  if (routeMatch) meta.route = routeMatch[1].trim();

  const orderMatch = htmlText.match(/<meta\s+[^>]*name=["']order["'][^>]*content=["']([^"']*)["']/i) ||
    htmlText.match(/<meta\s+[^>]*content=["']([^"']*)["'][^>]*name=["']order["']/i);
  if (orderMatch) meta.order = orderMatch[1].trim();

  return meta;
}

function resolvePageFile(cleanPath: string): { fileName: string; filePath: string } {
  const clean = cleanPath.replace(/^\/+|\/+$/g, "");
  if (clean === "" || clean === "home") {
    return { fileName: "home.html", filePath: join(SITE_DIR, "_pages", "home.html") };
  }

  for (const ext of [".html", ".md", ".htm", ".markdown"]) {
    const exactPath = join(SITE_DIR, "_pages", `${clean}${ext}`);
    try {
      if (Deno.statSync(exactPath).isFile) return { fileName: `${clean}${ext}`, filePath: exactPath };
    } catch { /* fallback */ }
    const indexPath = join(SITE_DIR, "_pages", clean, `index${ext}`);
    try {
      if (Deno.statSync(indexPath).isFile) return { fileName: `${clean}/index${ext}`, filePath: indexPath };
    } catch { /* fallback */ }
  }

  const leaf = clean.split("/").pop() || clean;
  for (const ext of [".html", ".md", ".htm", ".markdown"]) {
    const leafPath = join(SITE_DIR, "_pages", `${leaf}${ext}`);
    try {
      if (Deno.statSync(leafPath).isFile) return { fileName: `${leaf}${ext}`, filePath: leafPath };
    } catch { /* fallback */ }
  }

  return { fileName: `${leaf}.html`, filePath: join(SITE_DIR, "_pages", `${leaf}.html`) };
}

async function renderProgressive(cleanPath: string): Promise<string> {
  const shellPath = join(SITE_DIR, "index.html");
  let shell = await Deno.readTextFile(shellPath);

  const { filePath } = resolvePageFile(cleanPath);

  try {
    const pageHtml = await Deno.readTextFile(filePath);
    const meta = extractHeadMetadata(pageHtml);

    if (meta.title) {
      shell = shell.replace(/<title>[^<]*<\/title>/i, `<title>${meta.title} - Nexus UX</title>`);
    }
  } catch {
    // Page file does not exist on disk, serve base shell
  }

  return shell;
}

async function renderSSR(cleanPath: string): Promise<string> {
  const shellPath = join(SITE_DIR, "index.html");
  let shell = await Deno.readTextFile(shellPath);

  const { fileName: pageFileName, filePath: pagePath } = resolvePageFile(cleanPath);
  const layoutPath = join(SITE_DIR, "_components", "layout.html");

  try {
    const pageHtml = await Deno.readTextFile(pagePath);
    const layoutHtml = await Deno.readTextFile(layoutPath);
    const meta = extractHeadMetadata(pageHtml);

    if (meta.title) {
      shell = shell.replace(/<title>[^<]*<\/title>/i, `<title>${meta.title} - Nexus UX</title>`);
    }

    // Embed pre-assembled layout and initial page content directly inside <app-layout>
    const prebuiltLayout = layoutHtml.replace(
      /<tab-content\s+data-component="tab\.source\s*\|\|\s*tab\.content"[^>]*><\/tab-content>/i,
      `<tab-content data-component="'_pages/${pageFileName}'">${pageHtml}</tab-content>`
    );

    shell = shell.replace(
      /<app-layout\s+data-component="'_components\/layout\.html'"><\/app-layout>/i,
      `<app-layout data-component="'_components/layout.html'">${prebuiltLayout}</app-layout>`
    );
  } catch {
    // Fallback to standard progressive shell on missing component
    return renderProgressive(cleanPath);
  }

  return shell;
}

async function renderIsland(cleanPath: string): Promise<string> {
  const shellPath = join(SITE_DIR, "index.html");
  let shell = await Deno.readTextFile(shellPath);

  const { filePath: pagePath } = resolvePageFile(cleanPath);

  try {
    const pageHtml = await Deno.readTextFile(pagePath);
    const meta = extractHeadMetadata(pageHtml);

    if (meta.title) {
      shell = shell.replace(/<title>[^<]*<\/title>/i, `<title>${meta.title} - Nexus UX</title>`);
    }

    // Tag island markers for selective client hydration
    shell = shell.replace(
      /<app-layout\s+data-component="'_components\/layout\.html'"><\/app-layout>/i,
      `<app-layout data-island="layout" data-component="'_components/layout.html'"></app-layout>`
    );
  } catch {
    // Fallback to base shell
  }

  return shell;
}

// 6. Request Router & Handler
async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);

  // Live-reload WebSocket endpoint
  if (config.isWatch && url.pathname === "/__reload") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket", { status: 400 });
    }
    const { socket, response } = Deno.upgradeWebSocket(req);
    clients.add(socket);
    socket.onclose = () => clients.delete(socket);
    socket.onerror = () => clients.delete(socket);
    return response;
  }

  // A. Distribution Bundles (/dist/*) -> Served strictly from REPO_ROOT/dist
  if (url.pathname.startsWith("/dist/")) {
    const distReq = new Request(new URL(url.pathname.replace(/^\/dist\//, "/"), url.origin), req);
    const distRes = await serveDir(distReq, { fsRoot: DIST_DIR, quiet: true });
    distRes.headers.set("Cache-Control", config.isDev ? "no-cache" : "public, max-age=31536000, immutable");
    distRes.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    distRes.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    return distRes;
  }

  // B. Source Modules (/src/*) -> Served directly from REPO_ROOT/src for local labs
  if (url.pathname.startsWith("/src/")) {
    const srcReq = new Request(new URL(url.pathname.replace(/^\/src\//, "/"), url.origin), req);
    const srcRes = await serveDir(srcReq, { fsRoot: SRC_DIR, quiet: true });
    srcRes.headers.set("Cache-Control", "no-cache");
    srcRes.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    srcRes.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    return srcRes;
  }

  // C. Virtual Search API (/api/search?q=...)
  if (url.pathname === "/api/search") {
    return await handleServerSearch(url);
  }

  // D. Physical Static File Check (Multi-Domain Overlay + SITE_DIR)
  const domainMatch = resolveDomainStaticPath(url.pathname);
  if (domainMatch) {
    const parentRoot = resolve(domainMatch, "..");
    const fileName = domainMatch.replace(/\\/g, "/").split("/").pop()!;
    const fileReq = new Request(new URL("/" + fileName, url.origin), req);
    const domainRes = await serveDir(fileReq, { fsRoot: parentRoot, quiet: true });
    if (domainRes.status !== 404) {
      domainRes.headers.set("Cache-Control", config.isDev ? "no-cache, must-revalidate" : "public, max-age=0, must-revalidate");
      domainRes.headers.set("Cross-Origin-Opener-Policy", "same-origin");
      domainRes.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
      return domainRes;
    }
  }
  const staticRes = await serveDir(req, { fsRoot: SITE_DIR, quiet: true });
  if (staticRes.status !== 404) {
    staticRes.headers.set("Cache-Control", config.isDev ? "no-cache, must-revalidate" : "public, max-age=0, must-revalidate");
    staticRes.headers.set("Cross-Origin-Opener-Policy", "same-origin");
    staticRes.headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    return staticRes;
  }

  // C. Fallback: Industry-Standard try_files / Vite connect-history-api-fallback
  // If the physical file does not exist on disk:
  // - If the path ends with a known static asset extension (js, css, png, etc.), return 404 Not Found.
  // - Otherwise (HTML request, clean route, or dotted application route like profile3.1), serve SPA shell.
  const ASSET_EXT_REGEX = /\.(js|mjs|ts|jsx|tsx|css|json|png|jpg|jpeg|gif|svg|ico|webp|avif|woff|woff2|ttf|eot|otf|wasm|map|br|gz)$/i;
  if (ASSET_EXT_REGEX.test(url.pathname)) {
    return new Response("404 Not Found", { status: 404, headers: { "Content-Type": "text/plain" } });
  }

  // C. Route Rendering according to active mode
  let responseHtml = "";
  const cleanPath = url.pathname;

  switch (config.mode) {
    case "ssr":
      responseHtml = await renderSSR(cleanPath);
      break;
    case "island":
      responseHtml = await renderIsland(cleanPath);
      break;
    case "progressive":
      responseHtml = await renderProgressive(cleanPath);
      break;
    case "csr":
    default: {
      const shellPath = join(SITE_DIR, "index.html");
      responseHtml = await Deno.readTextFile(shellPath);
      break;
    }
  }

  if (config.isWatch) {
    responseHtml = injectReload(responseHtml);
  }

  return new Response(responseHtml, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": config.isDev ? "no-cache" : "public, max-age=0, must-revalidate",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  });
}

// 7. Auto-Build and Git Watcher
function runBuild() {
  try {
    const p = new Deno.Command(Deno.execPath(), {
      args: ["run", "-A", "scripts/build.ts", "--minify"],
      stdout: "null",
      stderr: "inherit"
    });
    p.outputSync();
    console.log(`[serve] build: dist updated`);
  } catch (err) {
    console.error(`[serve] build failed:`, err);
  }
}

function gitCommit(paths: string[]) {
  try {
    const distArtifacts = [
      "dist/nexus-ux.js",
      "dist/nexus-ux.min.js",
      "dist/nexus-ux.min.js.br",
      "dist/logic.worker.js",
      "dist/logic.worker.min.js",
      "dist/manifest.json"
    ].filter((p) => {
      try {
        Deno.statSync(p);
        return true;
      } catch {
        return false;
      }
    });
    new Deno.Command("git", { args: ["add", ...distArtifacts, ...paths] }).outputSync();
    const diffCheck = new Deno.Command("git", { args: ["diff", "--staged", "--quiet"] }).outputSync();
    if (diffCheck.code === 0) {
      return; // No staged changes
    }
    const msg = `auto-snapshot (${paths.length} file(s) updated)`;
    const commitResult = new Deno.Command("git", { args: ["commit", "-m", msg] }).outputSync();
    if (commitResult.success) {
      console.log(`[serve] committed snapshot: ${msg}`);
    }
  } catch (_) {
    // Silent recovery on commit failure
  }
}

function startWatcher() {
  const watchDirs = [join(REPO_ROOT, "src"), join(REPO_ROOT, "site")];
  const watcher = Deno.watchFs(watchDirs, { recursive: true });
  const buffer = new Set<string>();
  let timer: number | undefined;

  const flush = () => {
    timer = undefined;
    const paths = [...buffer].filter((p) => !isIgnored(p));
    buffer.clear();
    if (paths.length === 0) return;

    console.log(`[serve] detected changes in ${paths.length} file(s)`);
    if (config.isBuild) runBuild();
    if (config.isAutocommit) gitCommit(paths);
    if (config.isWatch) broadcastReload();
  };

  (async () => {
    for await (const event of watcher) {
      if (event.kind === "access") continue;
      for (const p of event.paths) {
        if (!isIgnored(p)) buffer.add(p);
      }
      if (buffer.size === 0) continue;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(flush, DEBOUNCE_MS);
    }
  })();
}

// 7.5 Virtual Search API Resolver
async function handleServerSearch(url: URL): Promise<Response> {
  const rawQ = url.searchParams.get("q") || "";
  const q = rawQ.trim();
  if (!q) {
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=UTF-8" }
    });
  }

  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const searchIndexPath = join(SITE_DIR, "_pages", "search-index.json");
  const manifestPath = join(SITE_DIR, "_pages", "manifest.json");

  let entries: any[] = [];
  try {
    const raw = await Deno.readTextFile(searchIndexPath);
    entries = JSON.parse(raw);
  } catch (_) {
    try {
      const raw = await Deno.readTextFile(manifestPath);
      entries = JSON.parse(raw);
    } catch (_) {}
  }

  const navMatches: any[] = [];
  const contentMatches: any[] = [];
  const seenPaths = new Set<string>();
  const lowerQ = q.toLowerCase();

  for (const entry of entries) {
    if (!entry) continue;
    const title = (entry.title || entry.id || "").toLowerCase();
    const route = (entry.route || entry.path || "").toLowerCase();
    const cat = (entry.category || "General").toLowerCase();
    const id = (entry.id || "").toLowerCase();
    const kws = Array.isArray(entry.keywords) ? entry.keywords.join(" ").toLowerCase() : "";
    const searchable = `${title} ${route} ${cat} ${id} ${kws}`;

    if (terms.every(term => searchable.includes(term))) {
      let score = 0;
      if (title === lowerQ) score += 100;
      else if (title.startsWith(lowerQ)) score += 50;
      else if (title.includes(lowerQ)) score += 30;
      if (terms.every(t => title.includes(t))) score += 20;

      for (const t of terms) {
        if (title.includes(t)) score += 10;
        if (route.includes(t)) score += 5;
        if (cat.includes(t)) score += 3;
        if (kws.includes(t)) score += 4;
      }

      navMatches.push({
        id: entry.route || entry.path,
        path: entry.route || entry.path,
        component: entry.path,
        name: entry.id,
        meta: {
          title: entry.title || entry.id,
          icon: entry.icon || "material-symbols-light:description-outline"
        },
        category: entry.category || "General",
        score
      });
      seenPaths.add(entry.route || entry.path);
    }
  }

  navMatches.sort((a, b) => b.score - a.score);

  for (const entry of entries) {
    if (!entry || seenPaths.has(entry.route || entry.path)) continue;
    const text = entry.content || "";
    if (!text) continue;
    const lowerText = text.toLowerCase();

    if (terms.every(term => lowerText.includes(term))) {
      let bestPos = -1;
      for (const t of terms) {
        const p = lowerText.indexOf(t);
        if (p !== -1) {
          bestPos = (bestPos === -1) ? p : Math.min(bestPos, p);
        }
      }

      if (bestPos !== -1) {
        const start = Math.max(0, bestPos - 35);
        const end = Math.min(text.length, bestPos + 45);
        let snippet = text.slice(start, end).trim();
        if (start !== 0) snippet = "…" + snippet;
        if (end !== text.length) snippet = snippet + "…";

        contentMatches.push({
          id: "content_" + (entry.route || entry.path),
          path: entry.route || entry.path,
          component: entry.path,
          name: entry.id,
          meta: {
            title: entry.title || entry.id,
            icon: entry.icon || "material-symbols-light:description-outline"
          },
          category: entry.category || "General",
          snippet
        });
      }
    }
  }

  const groups: any[] = [];
  if (navMatches.length > 0) {
    groups.push({
      id: "nav_" + q,
      type: "nav",
      title: "Pages & Navigation",
      icon: "material-symbols-light:navigation-outline",
      items: navMatches
    });
  }
  if (contentMatches.length > 0) {
    groups.push({
      id: "content_" + q,
      type: "content",
      title: "Page Content Matches",
      icon: "material-symbols-light:description-outline",
      items: contentMatches
    });
  }

  return new Response(JSON.stringify(groups), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "Cache-Control": "no-store",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  });
}

// 8. Start Server
console.log(`
\x1b[1m\x1b[32m[Nexus Server]\x1b[0m Mode: \x1b[1m\x1b[36m${config.mode.toUpperCase()}\x1b[0m
\x1b[1m[Nexus Server]\x1b[0m Root: \x1b[33m${SITE_DIR}\x1b[0m
\x1b[1m[Nexus Server]\x1b[0m Dist: \x1b[33m${DIST_DIR}\x1b[0m
\x1b[1m[Nexus Server]\x1b[0m URL:  \x1b[34mhttp://localhost:${config.port}\x1b[0m
\x1b[1m[Nexus Server]\x1b[0m Watch: \x1b[35m${config.isWatch}\x1b[0m | Build: \x1b[35m${config.isBuild}\x1b[0m | Autocommit: \x1b[35m${config.isAutocommit}\x1b[0m
`);

if (config.isWatch) {
  startWatcher();
}

const NEXUS_CSP = Deno.env.get("NEXUS_CSP") || "";
Deno.serve({ port: config.port }, async (req) => {
  const res = await handler(req);
  if (NEXUS_CSP) {
    const h = new Headers(res.headers);
    h.set("Content-Security-Policy", NEXUS_CSP);
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
  return res;
});
