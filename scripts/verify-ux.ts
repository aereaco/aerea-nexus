import { brotliDecompressSync, zstdDecompressSync } from 'node:zlib';

const BUDGETS_KB = {
  // Includes built-in zero-dependency strict-CSP NEG AST parser/evaluator (zero `new Function` / `unsafe-eval`);
  // compressed wire budgets (br <= 85 KB, zst <= 90 KB) remain unchanged.
  min: 320,
  br: 85,
  zst: 90,
} as const;

async function runCmd(label: string, args: string[]): Promise<void> {
  console.log(`\n[verify-ux] ${label}...`);
  const cmd = new Deno.Command(Deno.execPath(), {
    args,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const { code } = await cmd.output();
  if (code !== 0) {
    console.error(`[verify-ux] FAILED: ${label} (exit ${code})`);
    Deno.exit(code);
  }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const skipBuild = Deno.args.includes('--skip-build');

await runCmd('Type-check ux/src/index.ts', ['check', 'ux/src/index.ts']);
await runCmd('Run full Nexus-UX test suite', ['test', '-A', 'ux/tests/']);
if (!skipBuild) {
  await runCmd('Build production Nexus-UX bundle', ['task', 'build']);
}

console.log('\n[verify-ux] Verifying dist artifacts, compression round-trips & RC1 size budgets...');

const required = [
  'ux/dist/nexus-ux.js',
  'ux/dist/nexus-ux.min.js',
  'ux/dist/nexus-ux.min.js.br',
  'ux/dist/nexus-ux.min.js.zst',
  'ux/dist/logic.worker.min.js',
  'ux/dist/manifest.json',
];

for (const file of required) {
  const stat = await Deno.stat(file).catch(() => null);
  if (!stat || stat.size === 0) {
    console.error(`[verify-ux] Missing or empty artifact: ${file}`);
    Deno.exit(1);
  }
}

// Validate manifest.json structure
const manifest = JSON.parse(await Deno.readTextFile('ux/dist/manifest.json'));
if (!manifest || typeof manifest !== 'object') {
  console.error('[verify-ux] Invalid ux/dist/manifest.json');
  Deno.exit(1);
}

// Byte-exact compression round-trip checks
const minBytes = await Deno.readFile('ux/dist/nexus-ux.min.js');
const brBytes = await Deno.readFile('ux/dist/nexus-ux.min.js.br');
const zstBytes = await Deno.readFile('ux/dist/nexus-ux.min.js.zst');

const brRoundTrip = new Uint8Array(brotliDecompressSync(brBytes));
if (!bytesEqual(minBytes, brRoundTrip)) {
  console.error('[verify-ux] Brotli round-trip mismatch against nexus-ux.min.js!');
  Deno.exit(1);
}

const zstRoundTrip = new Uint8Array(zstdDecompressSync(zstBytes));
if (!bytesEqual(minBytes, zstRoundTrip)) {
  console.error('[verify-ux] Zstd round-trip mismatch against nexus-ux.min.js!');
  Deno.exit(1);
}

// Size budget guardrails
const minKb = minBytes.byteLength / 1024;
const brKb = brBytes.byteLength / 1024;
const zstKb = zstBytes.byteLength / 1024;

console.log(`[verify-ux] nexus-ux.min.js     : ${minKb.toFixed(2)} KB (budget <= ${BUDGETS_KB.min} KB)`);
console.log(`[verify-ux] nexus-ux.min.js.br  : ${brKb.toFixed(2)} KB (budget <= ${BUDGETS_KB.br} KB) [round-trip OK]`);
console.log(`[verify-ux] nexus-ux.min.js.zst : ${zstKb.toFixed(2)} KB (budget <= ${BUDGETS_KB.zst} KB) [round-trip OK]`);

const failures: string[] = [];
if (minKb > BUDGETS_KB.min) failures.push(`min ${minKb.toFixed(2)} KB > ${BUDGETS_KB.min} KB`);
if (brKb > BUDGETS_KB.br) failures.push(`br ${brKb.toFixed(2)} KB > ${BUDGETS_KB.br} KB`);
if (zstKb > BUDGETS_KB.zst) failures.push(`zst ${zstKb.toFixed(2)} KB > ${BUDGETS_KB.zst} KB`);

if (failures.length > 0) {
  console.error(`[verify-ux] Bundle size budget exceeded: ${failures.join(', ')}`);
  Deno.exit(1);
}

console.log('[verify-ux] ALL CHECKS PASSED.');
