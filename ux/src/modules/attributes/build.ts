import { AttributeModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { reportError, errMsg } from '../../engine/debug.ts';
import { getIndexedDBProxy } from '../../engine/scope.ts';
import { stylesheet } from './stylesheet.ts';
import { minifyCSS } from '../../engine/utils/styles.ts';

/**
 * Lightweight IndexedDB write helper for build output.
 * Replaces the previous VFS dependency — build targets are always IDB.
 */
const BUILD_STORE = 'builds';

async function writeToIDB(key: string, data: string, meta?: Record<string, unknown>): Promise<void> {
  await getIndexedDBProxy()[BUILD_STORE].put({ id: key, data, meta, updatedAt: Date.now() }, key);
}

/**
 * data-build="idb://my-app/bundle"
 * data-build="{ target: 'idb://my-app/bundle', scope: '#app', minify: true }"
 *
 * In-browser native bundler. Serializes the current DOM state and all
 * resolved assets into a deployable bundle, and writes to a VFS target.
 *
 * Dual strategy:
 *   1. AST Serialization — Captures the live DOM graph (resolved state + HTML)
 *   2. Asset Concatenation — Bundles inline CSS/JS for optimized output
 */

interface BuildConfig {
  target: string;              // VFS URI to write the bundle to (required)
  scope?: string;              // CSS selector for the root to serialize (default: 'html')
  minify?: boolean;            // Whether to minify CSS/JS in output (default: false)
  includeStyles?: boolean;     // Include adopted stylesheets (default: true)
  includeScripts?: boolean;    // Include ingested scripts (default: true)
  standalone?: boolean;        // Produce a full standalone HTML document (default: true)
  nexusSrc?: string;           // Custom nexus-ux.js source URL for the bundle
}

/**
 * Minifies JS by stripping comments outside string/template literals and collapsing whitespace.
 * Preserves URLs containing `//` inside quotes.
 */
function minifyJS(js: string): string {
  let out = '';
  let i = 0;
  let q: string | null = null;
  let esc = false;
  while (i < js.length) {
    const ch = js[i];
    if (esc) { out += ch; esc = false; i++; continue; }
    if (q) {
      out += ch;
      if (ch === '\\') esc = true;
      else if (ch === q) q = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; out += ch; i++; continue; }
    if (ch === '/' && js[i + 1] === '/') {
      i += 2;
      while (i < js.length && js[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && js[i + 1] === '*') {
      const end = js.indexOf('*/', i + 2);
      i = end === -1 ? js.length : end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Collects all adopted stylesheets and inline <style> elements.
 */
function collectStyles(root: Element, shouldMinify: boolean): string {
  const sheets: string[] = [];

  // Managed stylesheets via StyleSheetManager
  const managedRules = stylesheet.collectRules();
  if (managedRules) sheets.push(managedRules);

  // <style> elements in <head>
  document.querySelectorAll('head style').forEach(style => {
    if (style.textContent) sheets.push(style.textContent);
  });

  // <style> elements within scope
  root.querySelectorAll('style').forEach(style => {
    if (style.textContent) sheets.push(style.textContent);
  });

  const combined = sheets.join('\n\n');
  return shouldMinify ? minifyCSS(combined) : combined;
}

/**
 * Collects all inline <script> content within the scope.
 */
function collectScripts(root: Element, shouldMinify: boolean): string {
  const scripts: string[] = [];

  root.querySelectorAll('script:not([src])').forEach(script => {
    if (script.textContent) scripts.push(script.textContent);
  });

  const combined = scripts.join('\n\n');
  return shouldMinify ? minifyJS(combined) : combined;
}

/**
 * Serializes a DOM element tree into clean HTML, stripping Nexus-UX
 * runtime artifacts (loading classes, internal attributes, etc.)
 */
function serializeDOM(root: Element): string {
  const clone = root.cloneNode(true) as Element;

  // Clean runtime artifacts
  clone.querySelectorAll('[data-nexus-loading]').forEach(el => el.removeAttribute('data-nexus-loading'));
  clone.querySelectorAll('[data-nexus-ready]').forEach(el => el.removeAttribute('data-nexus-ready'));
  clone.querySelectorAll('.nexus-loading').forEach(el => el.classList.remove('nexus-loading'));
  clone.querySelectorAll('.nexus-ready').forEach(el => el.classList.remove('nexus-ready'));

  // Remove empty class attributes left behind
  clone.querySelectorAll('[class=""]').forEach(el => el.removeAttribute('class'));

  return clone.innerHTML;
}

/**
 * Builds a standalone HTML document from the serialized state.
 */
function buildStandaloneDocument(
  htmlContent: string,
  styles: string,
  scripts: string,
  config: BuildConfig,
  title: string
): string {
  const nexusSrc = config.nexusSrc || 'https://cdn.nexus-ux.dev/nexus-ux.js';
  
  return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <script type="module" src="${nexusSrc}"><\/script>
${styles ? `    <style>\n${styles}\n    </style>` : ''}
</head>
<body data-init>
${htmlContent}
${scripts ? `<script>\n${scripts}\n<\/script>` : ''}
</body>
</html>`;
}

// ─── Module Definition ──────────────────────────────────────────

const buildModule: AttributeModule = {
  name: 'build',
  attribute: 'build',
  handle: (el: HTMLElement, expression: string, runtime: RuntimeContext): (() => void) | void => {
    // The build is triggered explicitly by a user action (e.g., button click).
    // We register a `$build()` action on the element's scope.
    const doBuild = async () => {
      let config: BuildConfig;

      try {
        const evaluated = runtime.evaluate(el, expression);
        if (typeof evaluated === 'string') {
          config = { target: evaluated };
        } else if (typeof evaluated === 'object' && evaluated !== null) {
          config = evaluated as BuildConfig;
        } else {
          throw new Error('Invalid build configuration');
        }
      } catch (e) {
        reportError(new Error(`Build: Failed to evaluate configuration: ${e}`), el);
        return { success: false, error: String(e) };
      }

      if (!config.target) {
        reportError(new Error('Build: Missing target URI'), el);
        return { success: false, error: 'Missing target URI' };
      }

      const shouldMinify = config.minify ?? false;
      const includeStyles = config.includeStyles ?? true;
      const includeScripts = config.includeScripts ?? true;
      const standalone = config.standalone ?? true;

      try {
        // 1. Determine the scope root
        const scopeSelector = config.scope || 'html';
        const scopeRoot = scopeSelector === 'html' 
          ? document.documentElement 
          : (document.querySelector(scopeSelector) || document.documentElement);

        // 2. Serialize the DOM
        const htmlContent = serializeDOM(scopeRoot);

        // 3. Collect assets
        const styles = includeStyles ? collectStyles(scopeRoot, shouldMinify) : '';
        const scripts = includeScripts ? collectScripts(scopeRoot, shouldMinify) : '';

        // 4. Build the output
        let output: string;
        if (standalone) {
          const title = document.title || 'Nexus-UX Application';
          output = buildStandaloneDocument(htmlContent, styles, scripts, config, title);
        } else {
          // Fragment mode — just the HTML content
          output = htmlContent;
        }

        // 5. Write to IndexedDB
        const targetKey = config.target.replace(/^idb:\/\//, '');
        await writeToIDB(targetKey, output, {
          builtAt: Date.now(),
          scope: config.scope || 'html',
          minified: shouldMinify,
          standalone,
          size: output.length
        });

        runtime.log(`Nexus Build: Bundle written to ${config.target} (${output.length} bytes)`);
        return { 
          success: true, 
          target: config.target, 
          size: output.length,
          timestamp: Date.now() 
        };
      } catch (e) {
        const msg = errMsg(e);
        reportError(new Error(`Build failed: ${msg}`), el);
        return { success: false, error: msg };
      }
    };

    // Expose $build() as a callable action on the element
    runtime.setGlobalSignal('$build', doBuild);

    return () => {
      if (runtime.globalSignals().$build === doBuild) {
        runtime.setGlobalSignal('$build', undefined);
      }
    };
  }
};

export default buildModule;
