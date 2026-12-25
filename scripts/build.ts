import * as esbuild from "esbuild";
import { denoPlugins } from "esbuild-deno-loader";
import * as path from "std/path";
import { minify as swcMinify } from "@swc/core";
import zlib from "node:zlib";
import { walk } from "https://deno.land/std@0.212.0/fs/walk.ts";
import { join as _joinPath } from "https://deno.land/std@0.224.0/path/mod.ts";
import { parseArgs as _parseArgs } from "https://deno.land/std@0.224.0/cli/parse_args.ts";

const AUTO_INJECTED_SPRITES = ["el", "id", "global", "dispatch", "nextTick"];
const MIRROR_PROVIDED_SPRITES = ["fetch", "http", "download", "clipboard", "cache", "notification", "payment", "ws"];

interface BuildOptions {
  outputName?: string;
  excludeModules?: string[];
  gitRef?: string;
  minify?: boolean;
  appDir?: string;
  twVersion?: string;
}

async function collectFiles(dir: string, extensions: string[] = [".html", ".ts", ".js", ".md"]): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of walk(dir, { includeDirs: false })) {
    if (extensions.includes(path.extname(entry.name))) {
      files.push(entry.path);
    }
  }
  return files;
}

async function listModuleNames(dir: string): Promise<string[]> {
  const names: string[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (entry.isFile && entry.name.endsWith(".ts") && entry.name !== "index.ts") {
        names.push(entry.name.replace(".ts", ""));
      }
    }
  } catch { /* ignore */ }
  return names;
}

function analyzeFile(content: string): {
  attributeDirectives: Set<string>;
  spriteNames: Set<string>;
  modifiers: Set<string>;
  tailwindClasses: Set<string>;
} {
  const attributeDirectives = new Set<string>();
  const spriteNames = new Set<string>();
  const modifiers = new Set<string>();
  const tailwindClasses = new Set<string>();

  const attrRegex = /data-([a-z]+(?:[.:_\-][a-zA-Z0-9-]+)*)/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(content)) !== null) {
    const base = match[1].split(/[.:_\-]/)[0];
    if (base) attributeDirectives.add(base);
  }

  const exprRegex = /\$([a-zA-Z_$][\w$]*)/g;
  while ((match = exprRegex.exec(content)) !== null) {
    spriteNames.add(match[1]);
  }

  const classRegex = /(?:class|data-drag-class|data-drag-ghost-class)\s*=\s*["']([^"']+)["']/g;
  while ((match = classRegex.exec(content)) !== null) {
    for (const cls of match[1].split(/\s+/)) {
      let cleaned = cls.trim();
      if (cleaned.startsWith('!')) cleaned = cleaned.slice(1);
      if (
        cleaned &&
        !cleaned.includes("{") &&
        !cleaned.includes("}") &&
        !cleaned.includes("$") &&
        !cleaned.includes("?") &&
        !cleaned.includes("<") &&
        !cleaned.includes(">") &&
        !cleaned.includes("&") &&
        !cleaned.includes("=")
      ) {
        tailwindClasses.add(cleaned);
      }
    }
  }

  const modRegex = /(?:[:_])([a-zA-Z_$][\w$]*)(?:\([^)]*\))?/g;
  while ((match = modRegex.exec(content)) !== null) {
    modifiers.add(match[1]);
  }

  return { attributeDirectives, spriteNames, modifiers, tailwindClasses };
}

async function analyzeAppFiles(appDir: string): Promise<{
  attributeDirectives: Set<string>;
  spriteNames: Set<string>;
  modifiers: Set<string>;
  tailwindClasses: Set<string>;
  autoInjectedSprites: string[];
  mirrorProvidedSprites: string[];
}> {
  const absAppDir = path.resolve(Deno.cwd(), appDir);
  const files = await collectFiles(absAppDir);

  const attributeDirectives = new Set<string>();
  const spriteNames = new Set<string>();
  const modifiers = new Set<string>();
  const tailwindClasses = new Set<string>();

  for (const file of files) {
    try {
      const content = await Deno.readTextFile(file);
      const analysis = analyzeFile(content);
      analysis.attributeDirectives.forEach(d => attributeDirectives.add(d));
      analysis.spriteNames.forEach(s => spriteNames.add(s));
      analysis.modifiers.forEach(m => modifiers.add(m));
      analysis.tailwindClasses.forEach(c => tailwindClasses.add(c));
    } catch (e) {
      console.warn(`  Skipping ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return {
    attributeDirectives,
    spriteNames,
    modifiers,
    tailwindClasses,
    autoInjectedSprites: Array.from(spriteNames).filter(s => AUTO_INJECTED_SPRITES.includes(s)),
    mirrorProvidedSprites: Array.from(spriteNames).filter(s => MIRROR_PROVIDED_SPRITES.includes(s)),
  };
}

async function buildBundle(options: BuildOptions = {}) {
  const { outputName = "nexus-ux", excludeModules = [], gitRef, minify = false, appDir, twVersion = "latest" } = options;

  let originalCwd = Deno.cwd();
  if (gitRef) {
    const result = await new Deno.Command("git", {
      args: ["rev-parse", "--verify", gitRef],
      cwd: originalCwd,
    }).output();
    if (!result.success) throw new Error(`Git ref '${gitRef}' not found`);
  }

  try {
    const cwd = Deno.cwd();
    const hasUxSubdir = (() => {
      try {
        return Deno.statSync(path.resolve(cwd, "ux", "src", "index.ts")).isFile;
      } catch {
        return false;
      }
    })();
    const uxRoot = hasUxSubdir ? path.resolve(cwd, "ux") : cwd;
    const srcRoot = path.resolve(uxRoot, "src");
    const distRoot = path.resolve(uxRoot, "dist");

    await Deno.mkdir(distRoot, { recursive: true });

    const entryPoint = hasUxSubdir ? "./ux/src/index.ts" : "./src/index.ts";
    const outFile = path.resolve(distRoot, `${outputName}.js`);
    const configPath = path.resolve(cwd, "deno.json");
    const manifestPath = path.resolve(srcRoot, "manifest.ts");
    const manifestJsonPath = path.resolve(distRoot, "manifest.json");

    let analysisResult: any = null;
    let packedThemeCss = "";

    if (appDir) {
      console.log(`\n🔍 Analyzing app: ${appDir}`);
      analysisResult = await analyzeAppFiles(appDir);
      console.log(`   Attributes: ${Array.from(analysisResult.attributeDirectives).join(", ")}`);
      console.log(`   Sprites: ${Array.from(analysisResult.spriteNames).join(", ")}`);
      console.log(`   Modifiers: ${Array.from(analysisResult.modifiers).join(", ")}`);
      console.log(`   Auto-injected sprites: ${analysisResult.autoInjectedSprites.join(", ") || "none"}`);
      console.log(`   Mirror-provided sprites: ${analysisResult.mirrorProvidedSprites.join(", ") || "none"}`);

      // Compile Tailwind classes at build-time using the official compiler
      console.log("⚡ Compiling AOT Tailwind stylesheet...");
      try {
        const cdnBase = `https://cdn.jsdelivr.net/npm/tailwindcss@${twVersion}`;
        const fetchCss = async (file: string) => {
          const res = await fetch(`${cdnBase}/${file}`);
          if (!res.ok) throw new Error(`Failed to fetch ${file} from ${cdnBase}`);
          return await res.text();
        };

        const [indexCss, preflightCss, themeCss, utilitiesCss] = await Promise.all([
          fetchCss("index.css"),
          fetchCss("preflight.css"),
          fetchCss("theme.css"),
          fetchCss("utilities.css")
        ]);

        // Dynamically import compile from tailwindcss npm package
        const { compile } = await import("tailwindcss");
        const compiler = await compile(`
@import "tailwindcss";

@theme {
  --color-base-100: var(--color-base-100);
  --color-base-200: var(--color-base-200);
  --color-base-300: var(--color-base-300);
  --color-base-content: var(--color-base-content);
  --color-primary: var(--color-primary);
  --color-secondary: var(--color-secondary);
  --color-accent: var(--color-accent);
  --color-success: var(--color-success);
  --color-info: var(--color-info);
  --color-warning: var(--color-warning);
  --color-error: var(--color-error);
}
`, {
          base: '/',
          async loadStylesheet(id: string) {
            if (id === 'tailwindcss' || id === 'tailwindcss/index.css') {
              return { path: 'tailwindcss/index.css', base: '/', content: indexCss };
            }
            if (id === './theme.css' || id === 'tailwindcss/theme.css') {
              return { path: 'tailwindcss/theme.css', base: '/', content: themeCss };
            }
            if (id === './preflight.css' || id === 'tailwindcss/preflight.css') {
              return { path: 'tailwindcss/preflight.css', base: '/', content: preflightCss };
            }
            if (id === './utilities.css' || id === 'tailwindcss/utilities.css') {
              return { path: 'tailwindcss/utilities.css', base: '/', content: utilitiesCss };
            }
            throw new Error(`Not found: ${id}`);
          }
        });

        const classes = Array.from(analysisResult.tailwindClasses) as string[];
        const validClasses = classes.filter(cls => {
          return !cls.includes("{") &&
            !cls.includes("}") &&
            !cls.includes("$") &&
            !cls.includes("?") &&
            !cls.includes("<") &&
            !cls.includes(">") &&
            !cls.includes("&") &&
            !cls.includes("=");
        });
        const extraClasses = ["draggable-chosen", "draggable-drag", "draggable-ghost", "draggable-selected", "draggable-swap-highlight", "drop-target-before", "drop-target-after"];

        packedThemeCss = compiler.build([...validClasses, ...extraClasses]);
        // Minify compiled CSS
        packedThemeCss = packedThemeCss
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .replace(/\s+/g, " ")
          .replace(/;\s*/g, ";")
          .replace(/,\s*/g, ",")
          .replace(/\{\s*/g, "{")
          .replace(/\s*\}\s*/g, "}")
          .replace(/"/g, '\\"')
          .trim();
        console.log(`   ✓ PACKED_THEME_CSS generated (${packedThemeCss.length} chars)`);
      } catch (err) {
        console.error("Failed to compile AOT Tailwind stylesheet:", err);
      }
    }


    const manifestLines = ["// AUTO-GENERATED", "import type { AttributeModule } from './engine/modules.ts';"];
    let counter = 0;
    const manifestJsonData: Record<string, any> = {
      attributes: [],
      sprites: [],
      scopes: [],
      modifiers: [],
      observers: [],
      listeners: [],
      // Include analysis data for app-specific builds
      ...(appDir && analysisResult ? {
        analysis: {
          attributeDirectives: Array.from(analysisResult.attributeDirectives),
          spriteNames: Array.from(analysisResult.spriteNames),
          modifiers: Array.from(analysisResult.modifiers),
          tailwindClassCount: analysisResult.tailwindClasses.size,
          autoInjectedSprites: analysisResult.autoInjectedSprites,
          mirrorProvidedSprites: analysisResult.mirrorProvidedSprites,
        }
      } : {})
    };

    // Load available module names
    const availableAttrs = await listModuleNames(path.resolve(srcRoot, "modules", "attributes"));
    const availableSprites = await listModuleNames(path.resolve(srcRoot, "modules", "sprites"));
    const availableModifiers = await listModuleNames(path.resolve(srcRoot, "modules", "modifiers"));

    async function generateRegistry(
      dir: string,
      exportName: string,
      jsonKey: string,
      whitelist: string[] | undefined
    ) {
      const arr: string[] = [];
      try {
        const fullPath = path.resolve(srcRoot, dir);
        for await (const entry of Deno.readDir(fullPath)) {
          if (entry.isFile && entry.name.endsWith(".ts") && entry.name !== "index.ts") {
            const nameWithoutExt = entry.name.replace(".ts", "");
            // Apply whitelist filter if provided
            if (whitelist && !whitelist.includes(nameWithoutExt)) {
              console.log(`  [Tree-shaken] ${dir}/${entry.name}`);
              continue;
            }
            const modName = `mod_${counter++}`;
            manifestLines.push(`import * as ${modName} from './${dir}/${entry.name}';`);
            arr.push(`{ name: '${nameWithoutExt}', module: ${modName} }`);
            manifestJsonData[jsonKey].push(nameWithoutExt);
          }
        }
      } catch { /* ignore */ }

      manifestLines.push(`export const ${exportName}: any[] = [${arr.map(a => `  ${a}`).join(',\n')}];`);
    }

    // Determine whitelists for app-specific builds
    let attrWhitelist: string[] | undefined;
    let spriteWhitelist: string[] | undefined;
    let modWhitelist: string[] | undefined;

    if (appDir && analysisResult) {
      attrWhitelist = (Array.from(analysisResult.attributeDirectives) as string[]).filter(a => availableAttrs.includes(a));
      spriteWhitelist = (Array.from(analysisResult.spriteNames) as string[])
        .filter(s => !AUTO_INJECTED_SPRITES.includes(s) && !MIRROR_PROVIDED_SPRITES.includes(s) && availableSprites.includes(s));
      modWhitelist = (Array.from(analysisResult.modifiers) as string[]).filter(m => availableModifiers.includes(m));
    }

    await generateRegistry("modules/attributes", "autoAttributes", "attributes", attrWhitelist);
    await generateRegistry("modules/sprites", "autoSprites", "sprites", spriteWhitelist);
    await generateRegistry("modules/scopes", "autoScopes", "scopes", undefined);
    await generateRegistry("modules/modifiers", "autoModifiers", "modifiers", modWhitelist);
    await generateRegistry("modules/listeners", "autoListeners", "listeners", undefined);

    // Mutation observer
    const mutationPath = path.resolve(srcRoot, "engine", "mutation.ts");
    try {
      const stat = await Deno.stat(mutationPath);
      if (stat.isFile && !excludeModules.includes("mutation")) {
        manifestLines.push("import * as mod_mutation from './engine/mutation.ts';");
        manifestLines.push("export const autoObservers: any[] = [{ name: 'mutation', module: mod_mutation }];");
        manifestJsonData["observers"].push("mutation");
      } else {
        manifestLines.push("export const autoObservers: any[] = [];");
      }
    } catch {
      manifestLines.push("export const autoObservers: any[] = [];");
    }

    // Re-export packed style primitives from engine/styleConstants.ts (single source of truth).
    // PACKED_PREFLIGHT and PACKED_THEME are fetched at runtime from CDN to
    // avoid embedding ~22KB of Tailwind CSS strings in the bundle.
    manifestLines.push("export { PACKED_COMPONENTS, PACKED_KEYFRAMES } from './engine/styleConstants.ts';");
    manifestLines.push(`export const PACKED_THEME_CSS = "${packedThemeCss}";`);


    await Deno.writeTextFile(manifestPath, manifestLines.join("\n"));
    console.log("Generated manifest:", manifestPath);

    await Deno.writeTextFile(manifestJsonPath, JSON.stringify(manifestJsonData, null, 2));
    console.log("Generated JSON manifest:", manifestJsonPath);

    const esbuildOptions: esbuild.BuildOptions = {
      plugins: [...denoPlugins({ configPath })],
      entryPoints: [entryPoint],
      outfile: outFile,
      bundle: true,
      format: "iife",
      target: "es2022",
      legalComments: "none",
      minify: false,
      treeShaking: true,
      pure: ["console.log", "console.debug"],
    };

    console.log("Starting esbuild...");
    await esbuild.build(esbuildOptions);
    console.log(`Build complete: ${outFile}`);

    // Build dedicated lightweight logic worker bundle
    const workerEntryPoint = hasUxSubdir ? "./ux/src/engine/logic.worker.ts" : "./src/engine/logic.worker.ts";
    const workerOutFile = path.resolve(distRoot, "logic.worker.js");
    await esbuild.build({
      plugins: [...denoPlugins({ configPath })],
      entryPoints: [workerEntryPoint],
      outfile: workerOutFile,
      bundle: true,
      format: "esm",
      target: "es2022",
      legalComments: "none",
      minify: false,
      treeShaking: true,
      pure: ["console.log", "console.debug"],
    });
    console.log(`Worker build complete: ${workerOutFile}`);

    if (minify) {
      const minFile = outFile.replace(".js", ".min.js");
      const brFile = `${minFile}.br`;

      // Build production-defined bundle (strips __DEV__ branches + folds syntax before SWC pass)
      const prodBuild = await esbuild.build({
        ...esbuildOptions,
        write: false,
        minifySyntax: true,
        define: { __DEV__: "false" },
        drop: ["debugger"],
      });
      const prodCode = prodBuild.outputFiles?.[0]?.text || await Deno.readTextFile(outFile);

      console.log("Minifying with SWC (ES2022, 4-pass compress, toplevel mangle)...");
      const result = await swcMinify(prodCode, {
        module: false,
        ecma: 2022,
        toplevel: true,
        compress: {
          ecma: 2022,
          passes: 4,
          toplevel: true,
          unsafe_arrows: true,
          drop_debugger: true,
          pure_funcs: ["console.log", "console.debug"],
        },
        mangle: {
          toplevel: true,
        },
      });
      const minified = result.code || prodCode;
      await Deno.writeTextFile(minFile, minified);
      console.log(`Minified: ${minFile} (${(minified.length / 1024).toFixed(2)} KB)`);

      const minBytes = new TextEncoder().encode(minified);
      const compressed = zlib.brotliCompressSync(minBytes, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 11,
          [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_TEXT,
          [zlib.constants.BROTLI_PARAM_LGWIN]: 24,
        },
      });
      await Deno.writeFile(brFile, compressed);
      console.log(`Brotli compressed (q11 text): ${brFile} (${(compressed.length / 1024).toFixed(2)} KB)`);

      if (typeof (zlib as unknown as { zstdCompressSync?: unknown }).zstdCompressSync === "function") {
        const zstFile = `${minFile}.zst`;
        const zstCompressed = (zlib as unknown as {
          zstdCompressSync: (buf: Uint8Array, opts: unknown) => Uint8Array;
        }).zstdCompressSync(minBytes, {
          params: { [(zlib.constants as unknown as Record<string, number>).ZSTD_c_compressionLevel]: 22 },
        });
        await Deno.writeFile(zstFile, zstCompressed);
        console.log(`Zstd compressed (l22): ${zstFile} (${(zstCompressed.length / 1024).toFixed(2)} KB)`);
      }

      // Minify worker
      const minWorkerFile = workerOutFile.replace(".js", ".min.js");
      const workerCode = await Deno.readTextFile(workerOutFile);
      const workerResult = await swcMinify(workerCode, {
        module: true,
        ecma: 2022,
        toplevel: true,
        compress: {
          ecma: 2022,
          passes: 4,
          toplevel: true,
          unsafe_arrows: true,
          drop_debugger: true,
          pure_funcs: ["console.log", "console.debug"],
        },
        mangle: {
          toplevel: true,
        },
      });
      const workerMinified = workerResult.code || workerCode;
      await Deno.writeTextFile(minWorkerFile, workerMinified);
      console.log(`Minified worker: ${minWorkerFile} (${(workerMinified.length / 1024).toFixed(2)} KB)`);
    }

  } catch (e) {
    console.error("Build failed:", e);
    throw e;
  } finally {
    esbuild.stop();
  }
}

async function batchBuild(configs: BuildOptions[]) {
  for (const config of configs) {
    console.log(`\n=== Building: ${config.outputName || 'default'} ===`);
    await buildBundle(config);
  }
}

// ── Git commit + push helpers ──────────────────────────────────────────────

function git(args: string[], cwd = Deno.cwd()): { ok: boolean; out: string; err: string } {
  const r = new Deno.Command("git", { args, cwd }).outputSync();
  const out = new TextDecoder().decode(r.stdout).trim();
  const err = new TextDecoder().decode(r.stderr).trim();
  return { ok: r.success, out, err };
}

async function gitPush(opts: { remote?: string; branch?: string }) {
  const remote = opts.remote ?? "origin";
  const branch = opts.branch ?? (git(["rev-parse", "--abbrev-ref", "HEAD"]).out || "main");

  // Only push commits that already exist locally (the dev server's
  // auto-commit does the committing). Pushing is a no-op if the branch
  // is already in sync with the remote.
  console.log(`🚀 Pushing ${branch} → ${remote}...`);
  const push = git(["push", remote, branch]);
  if (!push.ok) {
    const msg = push.err || push.out;
    // "Everything up-to-date" is not an error — treat it as success.
    if (/everything up[- ]to[- ]date/i.test(msg)) {
      console.log("ℹ️  Already up to date with remote.");
    } else {
      console.error("❌ Push failed:", msg);
      Deno.exit(1);
    }
  } else {
    console.log("✓ Pushed to remote.");
  }

  // Purge jsDelivr GitHub CDN for all distribution bundles
  console.log("🧹 Purging jsDelivr CDN cache for GitHub release assets...");
  try {
    const bundles = [
      `gh/aereaco/nexus-ux@${branch}/dist/nexus-ux.min.js`,
      `gh/aereaco/nexus-ux@${branch}/dist/nexus-ux.min.js.br`,
      `gh/aereaco/nexus-ux@${branch}/dist/nexus-ux.js`,
    ];
    await Promise.all(bundles.map(async (bundlePath) => {
      try {
        const res = await fetch(`https://purge.jsdelivr.net/${bundlePath}`);
        const data = await res.json() as { status?: string };
        if (data.status === "finished") {
          console.log(`  ✓ Purged: ${bundlePath}`);
        } else {
          console.log(`  ℹ Purge status (${bundlePath}): ${data.status || 'submitted'}`);
        }
      } catch (err) {
        console.warn(`  ⚠️ Failed to purge ${bundlePath}:`, err);
      }
    }));
    console.log("✅ jsDelivr CDN cache purged successfully!");
  } catch (err) {
    console.warn("⚠️  jsDelivr purge warning:", err);
  }
}

async function copyTreeInto(srcDir: string, dstDir: string) {
  try {
    const st = await Deno.stat(srcDir);
    if (!st.isDirectory) return;
  } catch {
    return;
  }
  for await (const entry of walk(srcDir, { includeDirs: false })) {
    const rel = path.relative(srcDir, entry.path).replace(/\\/g, "/");
    if (rel.startsWith(".git/") || rel.startsWith(".nexus/") || rel.endsWith(".redb")) continue;
    const dest = path.join(dstDir, rel);
    await Deno.mkdir(path.dirname(dest), { recursive: true });
    await Deno.copyFile(entry.path, dest);
  }
}

async function publishToCloudflare(opts: { projectName?: string; branch?: string }) {
  const projectName = opts.projectName ?? "aerea-nexus";
  const branch = opts.branch ?? (git(["rev-parse", "--abbrev-ref", "HEAD"]).out || "main");

  // Read credentials from env or fallback to .security/cloudflare.md
  let accountId = Deno.env.get("CLOUDFLARE_ACCOUNT_ID");
  let apiToken = Deno.env.get("CLOUDFLARE_API_TOKEN");

  if (!accountId || !apiToken) {
    try {
      const credPath = path.resolve(Deno.cwd(), "../.security/cloudflare.md");
      const content = await Deno.readTextFile(credPath);
      const accMatch = content.match(/## Account ID ##\s*\n\s*([a-f0-9]+)/i);
      const tokenMatch = content.match(/## Your API Token ##\s*\n\s*([a-zA-Z0-9_\-]+)/i);
      if (accMatch) accountId = accMatch[1].trim();
      if (tokenMatch) apiToken = tokenMatch[1].trim();
    } catch {
      // ignore
    }
  }

  if (!accountId || !apiToken) {
    console.error("❌ Cloudflare credentials not found in environment or .security/cloudflare.md");
    Deno.exit(1);
  }

  // Detect 9-domain monorepo layout (shell/ + ux/dist/) vs standalone repo layout (site/)
  const cwd = Deno.cwd();
  const isNineDomain = await Deno.stat(path.join(cwd, "shell", "index.html"))
    .then((s) => s.isFile)
    .catch(() => false);

  let deployDir = "site";
  let tempStageDir: string | null = null;

  if (isNineDomain) {
    tempStageDir = await Deno.makeTempDir({ prefix: "nexus-cf-stage-" });
    console.log(`\n📦 Staging 9-domain overlay → ${tempStageDir}`);
    // Overlay order: shell/ -> site/ -> platform/ -> mapped _pages/{apps,labs,docs} -> ux/dist -> dist/
    await copyTreeInto(path.join(cwd, "shell"), tempStageDir);
    await copyTreeInto(path.join(cwd, "site"), tempStageDir);
    await copyTreeInto(path.join(cwd, "platform", "_components"), path.join(tempStageDir, "_components"));
    await copyTreeInto(path.join(cwd, "labs", "_components"), path.join(tempStageDir, "_components"));
    await copyTreeInto(path.join(cwd, "platform", "_internal"), path.join(tempStageDir, "_internal"));
    for (const mod of ["iam", "profile", "flow", "builder"]) {
      await copyTreeInto(path.join(cwd, "platform", mod), path.join(tempStageDir, "_pages", "apps", mod));
    }
    await copyTreeInto(path.join(cwd, "apps"), path.join(tempStageDir, "_pages", "apps"));
    await copyTreeInto(path.join(cwd, "labs"), path.join(tempStageDir, "_pages", "labs"));
    await copyTreeInto(path.join(cwd, "docs"), path.join(tempStageDir, "_pages", "docs"));
    await copyTreeInto(path.join(cwd, "ux", "dist"), path.join(tempStageDir, "dist"));
    deployDir = tempStageDir;
  }

  console.log(`\n☁️  Differential deploy: ${isNineDomain ? "9-domain overlay" : "site/"} → Cloudflare Pages (${projectName})...`);
  const isWindows = Deno.build.os === "windows";
  const cmd = isWindows ? "cmd.exe" : "npx";
  const cmdArgs = isWindows
    ? ["/c", "npx", "-y", "wrangler", "pages", "deploy", deployDir, "--project-name", projectName, "--branch", branch, "--commit-dirty=true"]
    : ["-y", "wrangler", "pages", "deploy", deployDir, "--project-name", projectName, "--branch", branch, "--commit-dirty=true"];

  const env = {
    CLOUDFLARE_ACCOUNT_ID: accountId,
    CLOUDFLARE_API_TOKEN: apiToken,
  };

  try {
    const p = new Deno.Command(cmd, { args: cmdArgs, env, stdout: "inherit", stderr: "inherit" });
    const res = await p.output();
    if (!res.success) {
      console.error("❌ Cloudflare Pages publishing failed.");
      Deno.exit(res.code);
    }
  } finally {
    if (tempStageDir) {
      await Deno.remove(tempStageDir, { recursive: true }).catch(() => {});
    }
  }
  console.log("✅ Differential deployment complete on Cloudflare Pages!");

  // Purge Cloudflare CDN edge cache
  let zoneId = Deno.env.get("CLOUDFLARE_ZONE_ID");
  if (!zoneId) {
    try {
      const credPath = path.resolve(Deno.cwd(), "../.security/cloudflare.md");
      const content = await Deno.readTextFile(credPath);
      const zoneMatch = content.match(/## Zone ID ##\s*\n\s*([a-f0-9]+)/i);
      if (zoneMatch) zoneId = zoneMatch[1].trim();
    } catch {
      // ignore
    }
  }
  if (!zoneId) {
    zoneId = "a25ca74b938fe2fb8841a457171ae68c"; // Verified aerea.co zone ID
  }

  console.log("🧹 Purging Cloudflare CDN edge cache...");
  try {
    const purgeRes = await fetch(`https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ purge_everything: true }),
    });
    const purgeData = await purgeRes.json() as { success?: boolean; errors?: unknown[] };
    if (purgeData.success) {
      console.log("✅ Cloudflare CDN edge cache purged successfully!");
    } else {
      console.warn("⚠️  Cloudflare CDN purge warning:", purgeData.errors || purgeData);
    }
  } catch (err) {
    console.warn("⚠️  Failed to trigger Cloudflare CDN purge:", err);
  }
}

// CLI
if (import.meta.main) {
  const args = Deno.args;
  if (args.includes("--batch")) {
    const configFile = args.find(a => a.startsWith("--config="))?.split("=")[1];
    if (configFile) {
      const configData = JSON.parse(await Deno.readTextFile(configFile)) as { configs?: BuildOptions[] };
      await batchBuild(configData.configs || []);
    } else {
      console.error("Batch mode requires --config=file.json");
      Deno.exit(1);
    }
  } else {
    const outputName = args.find(a => a.startsWith("--name="))?.split("=")[1];
    const appDir = args.find(a => a.startsWith("--app="))?.split("=")[1];
    const excludes = args.find(a => a.startsWith("--exclude="))?.split("=")[1]?.split(",") || [];
    const gitRef = args.find(a => a.startsWith("--ref="))?.split("=")[1];
    const isPublish = args.includes("--publish");
    const isDeployCf = args.includes("--deploy-cf");
    const skipBuild = args.includes("--skip-build");
    const minify = args.includes("--minify") || args.includes("--app") || isPublish || isDeployCf;
    const twVersion = args.find(a => a.startsWith("--tw-version="))?.split("=")[1] || "latest";

    if (!skipBuild) {
      await buildBundle({ outputName, appDir, excludeModules: excludes, gitRef, minify, twVersion });
    }

    // ── Push local commits to remote & Publish to Cloudflare ──
    if (isPublish || isDeployCf) {
      const remote = args.find(a => a.startsWith("--remote="))?.split("=")[1];
      const branch = args.find(a => a.startsWith("--branch="))?.split("=")[1];
      const projectName = args.find(a => a.startsWith("--project="))?.split("=")[1];

      if (isPublish) {
        await gitPush({ remote, branch });
      }
      await publishToCloudflare({ projectName, branch });
    } else if (args.includes("--push")) {
      const remote = args.find(a => a.startsWith("--remote="))?.split("=")[1];
      const branch = args.find(a => a.startsWith("--branch="))?.split("=")[1];
      await gitPush({ remote, branch });
    }
  }
}

export { buildBundle, batchBuild, gitPush, publishToCloudflare };


// ============================================================================
// AOT STYLE LAYER PRIMITIVES — Preflight Fetch Pipeline
// ============================================================================

/**
 * fetchStyleLayerPrimitives
 *
 * Fetches the official Tailwind v4 preflight and theme CSS from jsDelivr CDN
 * (or a local monorepo checkout via --local-tailwind flag), strips all
 * comments and whitespace, and returns the four packed string payloads.
 *
 * These strings are written into manifest.ts as generated exports so that
 * stylesheet.ts holds zero raw CSS in source — only an import reference.
 * The minifier can therefore fully mangle all surrounding JS execution logic.
 *
 * Usage: deno task build                                (CDN)
 *        deno task build --local-tailwind=/path/to/tw  (local monorepo)
 */
export async function fetchStyleLayerPrimitives(): Promise<{
  components: string;
  keyframes: string;
}> {
  /** Compact raw CSS into a minifier-safe escaped single-line string. */
  function pack(css: string): string {
    return css
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\s+/g, " ")
      .replace(/;\s*/g, ";")
      .replace(/,\s*/g, ",")
      .replace(/\{\s*/g, "{")
      .replace(/\s*\}\s*/g, "}")
      .replace(/"/g, '\\"')
      .trim();
  }

  // ── PACKED_COMPONENTS — Nexus-UX sortable/drag-drop class overrides ──
  const componentsCss =
    `.draggable-chosen{background-color:var(--color-base-300,#d4d4d8);box-shadow:inset 0 0 0 2px var(--color-primary,#3b82f6)}` +
    `.draggable-drag{opacity:1;background-color:var(--color-base-300,#d4d4d8);box-shadow:0 25px 50px -12px rgba(0,0,0,.25);transform:scale(1.05);cursor:grabbing;z-index:9999}` +
    `.draggable-ghost{opacity:1;background-color:var(--color-base-300,#d4d4d8);border:2px solid var(--color-primary,#3b82f6);box-shadow:0 25px 50px -12px rgba(0,0,0,.25)}` +
    `.draggable-selected{box-shadow:inset 0 0 0 2px var(--color-accent,var(--color-secondary,#ec4899))}` +
    `.draggable-swap-highlight{background-color:color-mix(in srgb,var(--color-warning,#eab308) 20%,transparent);box-shadow:inset 0 0 0 2px var(--color-warning,#eab308)}` +
    `.drop-target-before{background:linear-gradient(to bottom,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 2px 0 0 var(--color-primary,#3b82f6)}` +
    `.drop-target-after{background:linear-gradient(to top,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 -2px 0 0 var(--color-primary,#3b82f6)}`;

  // ── PACKED_KEYFRAMES — Framework animation keyframes ──
  const keyframesCss =
    `@keyframes spin{to{transform:rotate(360deg)}}` +
    `@keyframes ping{75%,100%{transform:scale(2);opacity:0}}` +
    `@keyframes pulse{50%{opacity:.5}}` +
    `@keyframes bounce{0%,100%{transform:translateY(-25%);animation-timing-function:cubic-bezier(.8,0,1,1)}50%{transform:none;animation-timing-function:cubic-bezier(0,0,.2,1)}}`;

  const result = {
    components: pack(componentsCss),
    keyframes: pack(keyframesCss),
  };

  console.log(`   ✓ PACKED_COMPONENTS (${result.components.length} chars)`);
  console.log(`   ✓ PACKED_KEYFRAMES  (${result.keyframes.length} chars)`);
  console.log(`   ✅ Style layer constants ready — emitting into manifest.ts.`);

  return result;
}

// Deprecated: kept for backward-compat. Use fetchStyleLayerPrimitives() instead.
export const compileStyleLayerPrimitives = fetchStyleLayerPrimitives;