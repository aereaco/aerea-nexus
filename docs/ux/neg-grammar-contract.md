# Nexus Expression Grammar (NEG) — Language & Security Boundary Contract

**Status:** Authoritative Specification (Beta / RC1 Gate)
**Implementation:** `ux/src/engine/negAst.ts`, `ux/src/engine/evaluator.ts`, `ux/src/engine/scope.ts`, `ux/src/engine/reflect.ts`
**Strict CSP Posture:** Zero `eval()`, zero `new Function()`, zero `'unsafe-eval'` required in browser or worker runtimes.

---

## 1. Purpose & Design Boundary

NEG is the HTML-first reactive expression language embedded inside Nexus-UX directives (`data-signal`, `data-bind`, `data-on-*`, `data-class`, `data-style`, `data-effect`, `data-computed`, `data-if`, `data-show`, etc.).

NEG is **deliberately a bounded reactive expression and handler language**, not a general-purpose JavaScript VM:
- **Zero-Copy Zero-Serialization (ZCZS):** Expressions parse once into compact tuple AST nodes cached in a bounded LRU cache (`MAX_COMPILED_CACHE_SIZE = 2048`) and evaluate directly against the live `getElementScope()` Proxy chain without cloning reactive objects.
- **Explicit Language Surface:** Only constructs explicitly specified in Section 2 are supported. Unsupported JavaScript features fail cleanly with `SyntaxError` rather than falling back to dynamic code generation.
- **Honest Security Positioning:** NEG enforces an explicit property, constructor, and dynamic-execution boundary (Section 4) to uphold strict CSP and prevent accidental sandbox escapes or prototype pollution from templates. A client-side expression evaluator is **not** a substitute for server-side authorization or tenant isolation; untrusted user strings must never be concatenated into directive attribute expressions.

---

## 2. Supported Grammar

### 2.1 NEG Shorthand Pre-Processing (`evaluator.ts`)
Applied once before AST parsing (skipped on LRU cache hits):
- **Global Signal Shorthand (`#name`):** Outside string/template text, `#name` rewrites to `__global.name` (resolving directly against `runtime.globalSignals()` and bypassing local scope shadowing). `#name` inside template literal interpolations `${...}` is also expanded.
- **Scope Rules (`@rule(arg) { body }`):** Rewrites to `_scopes.rule(\`arg\`, () => { return body })`, binding the current `Element` into `_scopes` so `@media(...)`, `@container(...)`, `@os(...)`, `@view(...)`, `@auth(...)`, and `@native(...)` evaluate reactively against the element or environment.

### 2.2 Literals & Primary Expressions
- Numbers: decimal integers, floats, leading-dot floats (`.5`), scientific (`1e-3`), hex (`0xFF`), binary (`0b101`), octal (`0o77`), numeric separators (`1_000`).
- Strings: single-quoted (`'...'`) and double-quoted (`"..."`) with standard escape sequences (`\n`, `\r`, `\t`, `\\`, `\'`, `\"`, `\xHH`, `\uHHHH`, `\u{...}`).
- Template literals: `` `text ${expr} text` `` with nested expressions, object braces, and nested templates.
- Regular expression literals: `/pattern/flags` (context-disambiguated from division `/`).
- Booleans & nullish: `true`, `false`, `null`, `undefined`, `NaN`, `Infinity`, `this`.
- Arrays: `[a, b, ...spread]` (including sparse holes).
- Objects: `{ key: val, shorthand, 'str-key': val, [computed]: val, ...spread, method(a) { ... }, async method(a) { ... } }`.

### 2.3 Operators & Expressions
- **Member & Call Chains:** `.prop`, `[expr]`, `fn(a, ...rest)`, and full spec-accurate optional short-circuiting (`?.prop`, `?.[expr]`, `?.(args)`).
- **Construction:** `new Callee(args)` / `new Callee` (subject to Section 4 disallowed-constructor checks).
- **Unary & Update:** `!`, `-`, `+`, `~`, `typeof`, `void`, `delete obj.prop` / `delete obj[key]`, prefix/postfix `++` / `--`, `await` (inside `async` functions/arrows).
- **Binary & Logical (exact JS precedence):** `**` (right-associative), `* / %`, `+ -`, `<< >> >>>`, `< <= > >= in instanceof`, `== != === !==`, `&`, `^`, `|`, `&&`, `||`, `??`.
- **Conditional & Sequence:** `cond ? a : b`, `a, b`.
- **Assignment:** `=`, `+=`, `-=`, `*=`, `/=`, `%=`, `**=`, `??=`, `&&=`, `||=` on identifiers and member targets.
- **Functions & Closures:**
  - Arrow functions: `x => expr`, `(a, b = 1, { c }, [d], ...rest) => { ... }`, `async x => ...`, `async (a) => { ... }`.
  - Function expressions: `function name?(params) { ... }`, `async function name?(params) { ... }`.
  - Closures capture lexical block environments and the live `getElementScope()` Proxy; arrow functions preserve lexical `this`, while `function` expressions bind call-site `this`.

### 2.4 Statements (Block Fallback & Function Bodies)
- `const`, `let`, `var` declarations with identifier, object destructuring (`{ a, b: c = 1, ...rest }`), and array destructuring (`[a, , b = 2, ...rest]`).
- `if (test) ... else ...`
- `for (init; test; update) ...`, `for (const/let/var pat of iterable) ...`, `for (const/let/var pat in obj) ...`, `while (test) ...`
- `try { ... } catch (e)? { ... } finally { ... }`
- `return expr?`, `throw expr`, `break`, `continue`, `{ ... }` block statements, `;` empty statements.

### 2.5 Explicitly Out-of-Scope JavaScript Constructs
The following are **not** part of NEG and should live in external ES modules (`data-signal-src`) when needed:
- `class` / `extends` / `super` declarations and private `#fields`
- Generators (`function*`, `yield`) and `for await ... of`
- `switch`, `do ... while`, labeled statements, `with`, `debugger`
- Dynamic `import()` expressions inside attributes, `eval()`, `new Function()`

---

## 3. Scope Resolution & Runtime Semantics

Identifier resolution follows the authoritative order in `ux/src/engine/scope.ts` (`getElementScope`) overlaid by lexical `const`/`let`/`var` frames and call-site `extras`:
1. Lexical local bindings (`const`/`let`/`var`/function params inside the current NEG block/closure)
2. Call-site extras (`$evt`, `$newValue`, `$time`, `$delta`, etc.)
3. `JS_BUILTIN_GLOBALS` fast path (`Math`, `Number`, `String`, `Boolean`, `Array`, `Object`, `Date`, `RegExp`, `JSON`, `console`, `Map`, `Set`, `WeakMap`, `WeakSet`, `Promise`, `Symbol`, `Error`, `TypeError`, `RangeError`, `window`, `document`, `globalThis`, etc.)
4. Registered scope providers (`$`, `$el`, `$auth`, `$native`, `$sql`, `$gql`, `$mcp`, `$animate`, `$flow`, `$drag`, `__global`, `_scopes`, etc.)
5. Local DOM Data Stack (`getDataStack(el)`, frame-memoized across `ShadowRoot` / `__scopeParent`)
6. Global Signals (`runtime.globalSignals()`)
7. Global Actions (`runtime.globalActions()`)
8. Runtime context (excluding `fetch` so native callable `fetch()` is never shadowed)
9. Reactive Reflect Proxy (`localStorage`, `sessionStorage`, `indexedDB`, `fetch`, safe `globalThis` APIs)

**Additional Runtime Invariants:**
- **Suspense Propagation:** Any `Promise` thrown during evaluation is rethrown unmodified out of `evaluate()` so `elementBoundEffect` can suspend and re-run on resolution.
- **Recursion & Loop Guards:** `MAX_EVAL_DEPTH = 50` caps re-entrant `evaluate()` depth; `MAX_LOOPS = 100,000` caps per-loop iterations inside `for`, `for..of`, `for..in`, and `while`.
- **Top-Level Function Invocation:** If a top-level directive expression evaluates directly to a function reference (e.g. `data-on-click="handleClick"`), `evaluator.ts` invokes it with `this = el` and `currentScope`.

---

## 4. Security Boundary Contract

Enforced at both `negAst.ts` and `reflect.ts`:

| Surface | Policy | Enforcement |
| :--- | :--- | :--- |
| **Dynamic code execution** | Blocked | `eval`, `Function`, `AsyncFunction`, `GeneratorFunction`, `AsyncGeneratorFunction` resolve to `undefined` and throw `TypeError` (`[NEG Security]`) if invoked or constructed. |
| **Function constructor escape** | Blocked | Reading `.constructor` on any `function` returns `undefined`, blocking `(() => {}).constructor(...)` chains. |
| **Prototype pollution** | Blocked | Reading `__proto__` returns `undefined`; writing or deleting `__proto__`, `prototype`, or `constructor` throws `TypeError`. |
| **Global deletion** | Blocked | `delete` is permitted only on explicit object property targets (`delete obj.k` / `delete obj[k]`); bare identifier deletion throws `TypeError`. |
| **String-evaluated timers** | Blocked | `setTimeout(str, ...)` and `setInterval(str, ...)` with a `string` first argument throw `TypeError`; function callbacks remain allowed. |
| **Worker execution (`logic.worker.ts`)** | CSP-safe | `EXECUTE_FN` parses & executes through `negAst.ts` against an explicit `WORKER_SAFE_GLOBALS` + `__heap` (`SharedArrayBuffer`) scope — zero `new Function`. |

---

## 5. Verification Gates

All changes to NEG must preserve:
1. `ux/tests/neg_ast_evaluator_test.ts` — syntax matrix, security negative tests, live Proxy reactivity & Suspense propagation, unchanged inline Shell blocks, and repo-wide parse check across `shell/`, `site/`, `platform/`, `apps/`, and `labs/`.
2. `ux/tests/csp_qualification_test.ts` — worker AST execution, `executeScript` CSP routing, and zero `new Function` / `eval(` scan across `ux/src/` and built `ux/dist/`.
3. `scripts/smoke-browser.mjs` — live Chromium verification against minified `nexus-ux.min.js` under strict `Content-Security-Policy` without `'unsafe-eval'`.
