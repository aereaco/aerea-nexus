import { AttributeModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { ensureAdoptedStylesheet } from '../../engine/utils/styles.ts';

/**
 * Native Zero-Dependency GitHub Flavored Markdown (GFM) Parser
 * Transpiles markdown strings into accessible, DOM-ready UI structures
 * styled via standard CSS custom properties and adopted stylesheets,
 * completely independent of any external CSS framework.
 */

const MARKDOWN_BASE_CSS = `[data-markdown]{--p:var(--color-primary,#3b82f6);--b12:color-mix(in srgb,currentColor 12%,transparent);--b8:color-mix(in srgb,currentColor 8%,transparent);--b6:color-mix(in srgb,currentColor 6%,transparent);line-height:1.65;color:inherit;word-break:break-word;& h1,& .nexus-h1{font-size:2rem;font-weight:800;margin:2rem 0 1rem;letter-spacing:-.025em;border-bottom:1px solid var(--b12);padding-bottom:.5rem}& h2,& .nexus-h2{font-size:1.5rem;font-weight:700;margin:1.75rem 0 .75rem;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent);padding-bottom:.375rem}& h3,& .nexus-h3{font-size:1.25rem;font-weight:700;margin:1.5rem 0 .625rem}& h4,& .nexus-h4{font-size:1.1rem;font-weight:600;margin:1.25rem 0 .5rem}& h5,& .nexus-h5{font-size:1rem;font-weight:600;margin:1rem 0 .375rem}& h6,& .nexus-h6{font-size:.875rem;font-weight:600;margin:.75rem 0 .25rem;text-transform:uppercase;letter-spacing:.05em;opacity:.7}& .nexus-heading{display:flex;align-items:center;&:hover .nexus-anchor-link{opacity:.45}}& .nexus-anchor-link{opacity:0;margin-left:.5rem;text-decoration:none;color:var(--p);font-family:ui-monospace,monospace;font-size:.875rem;transition:opacity .15s;&:hover{opacity:1!important}}& p,& .nexus-p{margin-bottom:.75rem;line-height:1.65;font-size:.875rem}& a.nexus-link,& a:not([class]){color:var(--p);text-decoration:underline;text-underline-offset:3px;font-weight:500;transition:color .15s}& code.nexus-inline-code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:.875em;padding:.15em .35em;border-radius:.25rem;background:var(--b8);border:1px solid var(--b12);color:var(--p)}& .nexus-code-block{position:relative;margin:1rem 0;border-radius:.75rem;overflow:hidden;border:1px solid var(--b12);background:color-mix(in srgb,currentColor 5%,transparent)}& .nexus-code-header{display:flex;align-items:center;justify-content:space-between;padding:.375rem 1rem;font-family:ui-monospace,monospace;font-size:.75rem;background:var(--b8);border-bottom:1px solid var(--b8);opacity:.8}& .nexus-code-lang{font-weight:600;text-transform:uppercase;letter-spacing:.05em}& .nexus-copy-btn{display:inline-flex;align-items:center;gap:.25rem;background:0 0;border:1px solid color-mix(in srgb,currentColor 15%,transparent);border-radius:.25rem;padding:.2rem .5rem;font-size:.75rem;font-family:inherit;color:inherit;cursor:pointer;transition:background .15s,border-color .15s;&:hover{background:color-mix(in srgb,currentColor 10%,transparent)}}& .nexus-code-pre{margin:0;padding:1rem;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:.875rem;line-height:1.6}& .nexus-blockquote{border-left:4px solid var(--p);background:color-mix(in srgb,var(--p) 6%,transparent);padding:.625rem 1rem;margin:1rem 0;font-style:italic;border-radius:0 .5rem .5rem 0;opacity:.95}& .nexus-alert{display:flex;align-items:flex-start;gap:.75rem;margin:1rem 0;padding:.875rem 1rem;border-radius:.75rem;border:1px solid;box-shadow:0 1px 2px rgba(0,0,0,.05)}& .nexus-alert-icon{font-size:1.5rem;flex-shrink:0;margin-top:.125rem}& .nexus-alert-body{flex:1;min-width:0;font-size:.875rem}& .nexus-alert-title{font-weight:700;margin-bottom:.125rem}& .nexus-alert-content{line-height:1.6;opacity:.9}& .nexus-alert-note{--a:var(--color-info,#0284c7);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-info-content,inherit)}& .nexus-alert-tip{--a:var(--color-success,#16a34a);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-success-content,inherit)}& .nexus-alert-important{--a:var(--color-secondary,#9333ea);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-secondary-content,inherit)}& .nexus-alert-warning{--a:var(--color-warning,#d97706);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-warning-content,inherit)}& .nexus-alert-caution{--a:var(--color-error,#dc2626);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-error-content,inherit)}& .nexus-table-wrapper{overflow-x:auto;margin:1rem 0;border-radius:.75rem;border:1px solid var(--b12)}& .nexus-table{width:100%;border-collapse:collapse;text-align:left;font-size:.875rem;& thead tr{background:var(--b6);border-bottom:1px solid var(--b12)}& th{padding:.625rem 1rem;font-weight:600;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em}& td{padding:.5rem 1rem;border-bottom:1px solid var(--b6)}& tbody tr:hover{background:color-mix(in srgb,currentColor 4%,transparent)}}& .nexus-align-left{text-align:left}& .nexus-align-center{text-align:center}& .nexus-align-right{text-align:right}& ul.nexus-list-ul,& ol.nexus-list-ol{margin:.75rem 0;padding-left:1.5rem}& li.nexus-list-item,& li.nexus-list-item-ordered{margin-bottom:.25rem;font-size:.875rem;line-height:1.6}& ul.nexus-task-list{list-style:none;padding-left:0;margin:.75rem 0}& .nexus-task-item{display:flex;align-items:flex-start;gap:.625rem;padding:.25rem 0;font-size:.875rem}& .nexus-checkbox{margin-top:.2rem;accent-color:var(--p)}& .nexus-task-done{text-decoration:line-through;opacity:.6}& hr.nexus-divider,& .nexus-divider{border:none;border-top:1px solid var(--b12);margin:1.5rem 0}& .nexus-img{max-width:100%;height:auto;border-radius:.75rem;margin:1rem 0;border:1px solid var(--b12)}}`;

const markdownSheetRef: { sheet: CSSStyleSheet | null } = { sheet: null };

export function ensureMarkdownStyles(root?: Document | ShadowRoot | null) {
  ensureAdoptedStylesheet(MARKDOWN_BASE_CSS, markdownSheetRef, root);
}

const ALERT_CONFIGS: Record<string, [cls: string, icon: string, title: string]> = {
  NOTE: ['nexus-alert-note', 'material-symbols-light:info-outline', 'Note'],
  TIP: ['nexus-alert-tip', 'material-symbols-light:lightbulb-outline', 'Tip'],
  IMPORTANT: ['nexus-alert-important', 'material-symbols-light:priority-high', 'Important'],
  WARNING: ['nexus-alert-warning', 'material-symbols-light:warning-outline', 'Warning'],
  CAUTION: ['nexus-alert-caution', 'material-symbols-light:dangerous-outline', 'Caution'],
};

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const sanitizeMarkdownUrl = (rawUrl: string): string => {
  const trimmed = rawUrl.trim();
  const normalized = trimmed.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (
    normalized.startsWith('javascript:') ||
    normalized.startsWith('vbscript:') ||
    normalized.startsWith('data:text/html')
  ) {
    return '#';
  }
  return trimmed.replace(/"/g, '&quot;');
};

// Helper to generate URL/anchor friendly slug IDs
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

// Core GFM Transpiler
export function parseMarkdown(md: string): string {
  let html = (md || '').replace(/\r\n/g, '\n');
  const codeBlocks: string[] = [];
  const inlineCodes: string[] = [];

  // 1. Isolate and Preserve Fenced Code Blocks (```lang ... ```)
  html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gim, (_match, rawLang, code) => {
    const id = `%%NEXUS_CODE_BLOCK_${codeBlocks.length}%%`;
    const lang = (rawLang || 'text').trim();
    const escaped = escapeHtml(code);
    
    codeBlocks.push(
      `<div class="nexus-code-block">` +
        `<div class="nexus-code-header">` +
          `<span class="nexus-code-lang">${lang}</span>` +
          `<button type="button" class="nexus-copy-btn" ` +
            `data-on-click="navigator.clipboard?.writeText($el.closest('.nexus-code-block')?.querySelector('code')?.textContent || '').then(() => { const s = $el.querySelector('span'); if (s) { s.textContent = 'Copied!'; setTimeout(() => s.textContent = 'Copy', 1500); } })">` +
            `<svg width="14" height="14" style="display:inline-block; vertical-align: middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg> ` +
            `<span>Copy</span>` +
          `</button>` +
        `</div>` +
        `<pre data-ignore class="nexus-code-pre"><code data-ignore class="language-${lang}">${escaped}</code></pre>` +
      `</div>`
    );
    return id;
  });

  // 2. Isolate Inline Code (`code`)
  html = html.replace(/`([^`]+)`/g, (_m, code) => {
    const id = `%%NEXUS_INLINE_CODE_${inlineCodes.length}%%`;
    inlineCodes.push(`<code data-ignore class="nexus-inline-code">${escapeHtml(code)}</code>`);
    return id;
  });

  // 2b. Escape raw HTML in prose before generating markdown tags (preserves leading blockquote `>`)
  html = html
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;')
    .replace(/([^\n>])>/g, '$1&gt;');

  // 3. GFM Callout Alert Blocks & Blockquotes
  html = html.replace(/(?:^>[^\n]*(?:\n>[^\n]*)*)/gm, (block) => {
    const lines = block.split('\n').map(l => l.replace(/^>\s?/, ''));
    const alertMatch = lines[0].trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);

    if (alertMatch) {
      const type = alertMatch[1].toUpperCase();
      const content = lines.slice(1).join('\n').trim();
      const [cls, icon, title] = ALERT_CONFIGS[type] || ALERT_CONFIGS.NOTE;
      return (
        `<div class="nexus-alert ${cls}">` +
          `<iconify-icon icon="${icon}" class="nexus-alert-icon"></iconify-icon>` +
          `<div class="nexus-alert-body">` +
            `<div class="nexus-alert-title">${title}</div>` +
            `<div class="nexus-alert-content">${content}</div>` +
          `</div>` +
        `</div>`
      );
    }

    return `<blockquote class="nexus-blockquote">${lines.join('\n').trim()}</blockquote>`;
  });

  // 4. GFM Tables
  html = html.replace(/(?:^|\n)(\|[^\n]+\|\r?\n\|[ \t\-:|]+\|\r?\n(?:\|[^\n]+\|\r?\n?)+)/g, (_fullMatch, tableBlock) => {
    const rows = tableBlock.trim().split('\n').map((r: string) => r.trim());
    if (rows.length < 2) return tableBlock;

    const parseCells = (row: string) =>
      row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c: string) => c.trim());

    const headers = parseCells(rows[0]);
    const alignments = parseCells(rows[1]).map((d: string) =>
      d.startsWith(':') && d.endsWith(':') ? 'center' : d.endsWith(':') ? 'right' : 'left'
    );

    const thead = `<thead><tr>${headers.map((h, i) => `<th class="nexus-align-${alignments[i]}">${h}</th>`).join('')}</tr></thead>`;
    const tbody = `<tbody>${rows.slice(2).map((row: string) => `<tr>${parseCells(row).map((c, i) => `<td class="nexus-align-${alignments[i]}">${c || ''}</td>`).join('')}</tr>`).join('')}</tbody>`;

    return `\n\n<div class="nexus-table-wrapper"><table class="nexus-table">${thead}${tbody}</table></div>\n\n`;
  });

  // 5. Headings with Slug IDs and Anchor Links
  html = html.replace(/^(#{1,6})\s+(.*$)/gm, (_m, hashes, title) => {
    const level = hashes.length;
    const cleanTitle = title.trim();
    const slug = slugify(cleanTitle);

    return (
      `\n\n<h${level} id="${slug}" class="nexus-heading nexus-h${level}">` +
        `<span>${cleanTitle}</span>` +
        `<a href="#${slug}" class="nexus-anchor-link" aria-label="Permalink to ${cleanTitle}">#</a>` +
      `</h${level}>\n\n`
    );
  });

  // 6. Horizontal Rules (---, ***, ___)
  html = html.replace(/^(?:---|[*]{3}|_{3})\s*$/gm, '\n\n<hr class="nexus-divider" />\n\n');

  // 7. GFM Task Lists & Regular Lists
  html = html.replace(/^\s*-\s+\[([ xX])\]\s+(.*$)/gm, (_m, check, text) => {
    const isChecked = check.toLowerCase() === 'x';
    return `<li class="nexus-task-item"><input type="checkbox" ${isChecked ? 'checked' : ''} disabled class="nexus-checkbox" /><span class="${isChecked ? 'nexus-task-done' : ''}">${text}</span></li>`;
  });

  // Unordered lists (- or * or +)
  html = html.replace(/^\s*[-*+]\s+(.*$)/gm, '<li class="nexus-list-item">$1</li>');

  // Ordered lists (1. 2. etc)
  html = html.replace(/^\s*(\d+)\.\s+(.*$)/gm, '<li class="nexus-list-item-ordered">$2</li>');

  // Wrap consecutive <li> into <ul> or <ol>
  html = html.replace(/(<li class="nexus-list-item">[\s\S]*?<\/li>\s*)+/g, match => `\n\n<ul class="nexus-list-ul">\n${match}</ul>\n\n`);
  html = html.replace(/(<li class="nexus-list-item-ordered">[\s\S]*?<\/li>\s*)+/g, match => `\n\n<ol class="nexus-list-ol">\n${match}</ol>\n\n`);
  html = html.replace(/(<li class="nexus-task-item">[\s\S]*?<\/li>\s*)+/g, match => `\n\n<ul class="nexus-task-list">\n${match}</ul>\n\n`);

  // 8. Inline Typography Formatting
  html = html.replace(/~~(.*?)~~/g, '<del class="nexus-del">$1</del>');
  html = html.replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/(\*\*|__)(.*?)\1/g, '<strong>$2</strong>');
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
  html = html.replace(/(^|\s)_(.*?)_(\s|$)/g, '$1<em>$2</em>$3');
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => `<img src="${sanitizeMarkdownUrl(url)}" alt="${escapeHtml(alt)}" class="nexus-img" loading="lazy" />`);
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
    const safeUrl = sanitizeMarkdownUrl(url);
    const isExt = safeUrl.startsWith('http://') || safeUrl.startsWith('https://');
    return `<a href="${safeUrl}" class="nexus-link"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}</a>`;
  });
  html = html.replace(/(^|[^"'])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" class="nexus-link" target="_blank" rel="noopener noreferrer">$2</a>');

  // 9. Paragraph Processing
  html = html.split('\n\n').map(block => {
    const trimmed = block.trim();
    if (!trimmed) return '';
    if (/^<(\/?(?:div|h[1-6]|ul|ol|li|table|blockquote|pre|p|hr)|%%NEXUS_CODE_BLOCK_)/i.test(trimmed)) {
      return trimmed;
    }
    return `<p class="nexus-p">${trimmed.replace(/\n/g, '<br />')}</p>`;
  }).filter(Boolean).join('\n\n');

  // 10. Restore Preserved Tokens
  html = html.replace(/%%NEXUS_INLINE_CODE_(\d+)%%/g, (_match, idx) => inlineCodes[parseInt(idx, 10)]);
  html = html.replace(/%%NEXUS_CODE_BLOCK_(\d+)%%/g, (_match, idx) => codeBlocks[parseInt(idx, 10)]);

  return html;
}

const markdownModule: AttributeModule = {
  name: 'markdown',
  attribute: 'markdown',
  handle: (el: HTMLElement, value: string, runtime: RuntimeContext): (() => void) | void => {
    ensureMarkdownStyles(el.getRootNode() as Document | ShadowRoot);

    const cleanupState = () => {
      delete (el as any).__nexusMarkdownDone;
      delete (el as any).__nexusRawSource;
    };

    if (!value && (el as any).__nexusMarkdownDone) return cleanupState;
    if (!value) (el as any).__nexusMarkdownDone = true;

    if (!(el as any).__nexusRawSource) {
      (el as any).__nexusRawSource = value ? null : (el.textContent || el.innerText);
    }
    const initialSource = (el as any).__nexusRawSource;

    const render = (content?: unknown) => {
      const raw = value ? content : initialSource;
      const mdText = String(raw || '').trim();
      if (!el.classList.contains('nexus-markdown-body')) {
        el.classList.add('nexus-markdown-body');
      }
      const transpiled = parseMarkdown(mdText);
      if (el.innerHTML !== transpiled) {
        el.innerHTML = transpiled;
        el.querySelectorAll('.nexus-copy-btn').forEach(btn => {
          if (btn instanceof HTMLElement) runtime.processElement(btn, true);
        });
      }
    };

    if (value) {
      const effectCleanup = runtime.bind(el, value, render);
      return () => {
        cleanupState();
        if (effectCleanup) effectCleanup();
      };
    }
    render();
    return cleanupState;
  }
};

export default markdownModule;
