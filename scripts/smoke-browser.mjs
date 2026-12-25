import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const BASE_URL = process.env.SMOKE_URL || 'http://localhost:8081';
const USE_PROD_MIN = process.env.SMOKE_PROD_MIN !== '0';

const minBundlePath = resolve('ux/dist/nexus-ux.min.js');
const minBundleBytes = USE_PROD_MIN ? readFileSync(minBundlePath) : null;

const errors = [];

const browser = await chromium.launch({
  headless: true,
  ...(process.env.SMOKE_CHANNEL ? { channel: process.env.SMOKE_CHANNEL } : {}),
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const text = msg.text();
    // Ignore expected third-party COEP stock-image blocks in headless mode
    if (text.includes('ERR_BLOCKED_BY_RESPONSE') || text.includes('favicon.ico')) return;
    errors.push(`console.error: ${text}`);
  }
});

// Route /dist/nexus-ux.js -> production minified nexus-ux.min.js so CI validates the real shipped artifact
if (minBundleBytes) {
  await page.route('**/dist/nexus-ux.js*', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      headers: {
        'Cross-Origin-Resource-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      },
      body: minBundleBytes,
    });
  });
}

async function assertRoute(label, fn) {
  process.stdout.write(`[smoke] ${label}... `);
  await fn();
  console.log('PASS');
}

try {
  // 1. Home shell initializes
  await assertRoute('Home shell (/)', async () => {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () => document.body.innerText.includes('One Sovereign Runtime From Cloud to Device'),
      { timeout: 15000 },
    );
    const hasHeading = await page.evaluate(
      () =>
        document.body.innerText.includes('Aerea-Nexus') &&
        document.body.innerText.includes('Nexus-IO') &&
        document.body.innerText.includes('Nexus-DB') &&
        document.body.innerText.includes('Nexus-UX'),
    );
    if (!hasHeading) throw new Error('Aerea-Nexus platform home heading did not render');
  });

  // 2. SPA navigation to /io/architecture
  await assertRoute('Docs Markdown (/io/architecture)', async () => {
    await page.goto(`${BASE_URL}/io/architecture`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () => document.body.innerText.includes('Wasmtime') || document.body.innerText.includes('Architecture'),
      { timeout: 15000 },
    );
  });

  // 3. Browser Back / Forward
  await assertRoute('History back/forward', async () => {
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await page.goForward({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => location.pathname.includes('/io/architecture'), { timeout: 10000 });
  });

  // 4. Flow node-graph canvas
  await assertRoute('Flow canvas (/flow)', async () => {
    await page.goto(`${BASE_URL}/flow`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('[data-flow]', { timeout: 15000 });
    await page.waitForSelector('[data-flow-node]', { timeout: 15000 });
    const counts = await page.evaluate(() => ({
      nodes: document.querySelectorAll('[data-flow-node]').length,
      edges: document.querySelectorAll('path.flow-edge').length,
    }));
    if (counts.nodes < 1) throw new Error(`Expected flow nodes, found ${counts.nodes}`);
    await page.locator('[data-flow-node]').first().click();
  });

  // 5. Todo app + data-for + data-bind
  await assertRoute('Todo app (/todo)', async () => {
    await page.goto(`${BASE_URL}/todo`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.body.innerText.includes('Todo List'), { timeout: 15000 });
    const cb = page.locator('input[type="checkbox"].checkbox-primary:visible').first();
    await cb.waitFor({ state: 'visible', timeout: 15000 });
    const before = await cb.isChecked();
    await cb.click();
    const after = await cb.isChecked();
    if (before === after) throw new Error('Todo checkbox did not toggle');
  });

  // 6. Reactive signals lab (/labs/attributes/signal)
  await assertRoute('Signal reactivity (/labs/attributes/signal)', async () => {
    await page.goto(`${BASE_URL}/labs/attributes/signal`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => document.body.innerText.includes('data-signal'), { timeout: 15000 });
    const addBtn = page.getByRole('button', { name: /Add Node/i }).first();
    if (await addBtn.isVisible()) {
      const beforeText = await page.locator('body').innerText();
      await addBtn.click();
      await page.waitForTimeout(100);
      const afterText = await page.locator('body').innerText();
      if (beforeText === afterText) throw new Error('Signal click did not update DOM');
    }
  });

  // 7. Search (Ctrl+K) + native data-highlight
  await assertRoute('Search & data-highlight (Ctrl+K)', async () => {
    await page.keyboard.press('Control+k');
    const searchInput = page.locator('#search-modal-input');
    await searchInput.waitFor({ state: 'visible', timeout: 10000 });
    await searchInput.fill('architecture');
    await page.waitForFunction(
      () => {
        const vp = document.querySelector('#search-results-viewport');
        return !!vp && vp.innerText.toLowerCase().includes('architecture');
      },
      { timeout: 10000 },
    );
    await page.waitForFunction(
      () => typeof CSS !== 'undefined' && !!CSS.highlights?.has('search-match'),
      { timeout: 5000 },
    );
    await page.keyboard.press('Escape');
  });

  // 8. Multi-tab workspace open / navigate / switch / close (regression check for reactive highlight ping-pong freeze)
  await assertRoute('Multi-tab workspace open/navigate/switch/close', async () => {
    await page.goto(`${BASE_URL}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () => document.body.innerText.includes('One Sovereign Runtime From Cloud to Device'),
      { timeout: 15000 },
    );

    const addTabBtn = page.locator(
      'div[role="tablist"] button:has(iconify-icon[icon="material-symbols-light:add"])',
    );
    await addTabBtn.waitFor({ state: 'visible', timeout: 10000 });

    // Open Tab 2 & navigate to /platform/nexus-io
    await addTabBtn.click();
    await page.waitForFunction(() => document.querySelectorAll('div[role="tab"]').length === 2, {
      timeout: 5000,
    });
    await page.evaluate(() => {
      const g = window.Nexus?.coordinator?.runtimeContext?.globalSignals?.();
      g?.router?.navigate?.('/platform/nexus-io');
    });
    await page.waitForFunction(
      () => location.pathname === '/platform/nexus-io' && document.body.innerText.includes('Nexus-IO'),
      { timeout: 10000 },
    );

    // Open Tab 3 & navigate to /platform/nexus-shell
    await addTabBtn.click();
    await page.waitForFunction(() => document.querySelectorAll('div[role="tab"]').length === 3, {
      timeout: 5000,
    });
    await page.evaluate(() => {
      const g = window.Nexus?.coordinator?.runtimeContext?.globalSignals?.();
      g?.router?.navigate?.('/platform/nexus-shell');
    });
    await page.waitForFunction(
      () => location.pathname === '/platform/nexus-shell' && document.body.innerText.includes('Nexus-Shell'),
      { timeout: 10000 },
    );

    // Rapidly switch across all 3 tabs and assert responsiveness
    const tabs = page.locator('div[role="tab"]');
    for (let i = 0; i < 3; i++) {
      await tabs.nth(i).click({ timeout: 5000 });
      await page.evaluate(
        () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))),
      );
    }

    // Close middle tab (Tab 2) and ensure 2 tabs remain cleanly without stalling
    await tabs.nth(1).locator('button[aria-label="Close tab"]').click({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelectorAll('div[role="tab"]').length === 2, {
      timeout: 5000,
    });
  });

  if (errors.length > 0) {
    throw new Error(`Uncaught JS errors during smoke test:\n  - ${errors.join('\n  - ')}`);
  }

  console.log(`\n[smoke] ALL CHECKS PASSED (prodMin=${USE_PROD_MIN}, 0 JS errors).`);
} finally {
  await browser.close();
}
