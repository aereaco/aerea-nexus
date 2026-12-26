/**
 * Nexus-UX Expression Evaluator
 *
 * Evaluates NEG (Nexus Expression Grammar) expressions within directive
 * attributes and computed bindings. This is the runtime engine that turns
 * strings like `#router.route` or `$event.preventDefault()` into live
 * JavaScript execution.
 *
 * NEG Token Handling:
 *   - `#global` → __global.global (bypasses local scope shadowing)
 *   - `$expr` → passed through to Proxy scope (logic prefix)
 *   - `@rule(...) { body }` → _scopes.rule(...) (scope rules)
 *   - Native API tracking for any browser API via Proxy/Reflect
 *   - `&.parent` → context reference (resolved by scope chain)
 *
 * ZCZS Role:
 *   - Zero-copy: Expressions are parsed once into cached AST nodes (zero `new Function` /
 *     zero `unsafe-eval`, strict CSP compliant).
 *   - Zero-serialization: Scope Proxy wraps live objects by reference;
 *     no cloning or serialization occurs during evaluation.
 *
 * Coordination:
 *   - Parser (attributeParser.ts) extracts directive/argument/modifiers.
 *   - AST Evaluator (negAst.ts) parses and executes NEG expressions directly against live scope.
 *   - Scope (scope.ts) provides data stack and scope providers.
 *   - SelfHeal (agent.ts) captures evaluation errors as crash beacons.
 *
 * Nexus-UX Innovations Preserved:
 *   - Dynamic native API tracking for any browser API
 *   - Live scope resolution via data stack + global signals + providers
 *   - CSP-safe AST evaluation with explicit security boundaries
 *   - Loop guard preventing runaway recursive evaluation
 */

import { RuntimeContext } from './composition.ts';
import { getSelfHealAgent } from './agent.ts';
import { evaluationError, syntaxError, toError } from './debug.ts';
import {
  parseNegProgram,
  executeNegProgram,
  type CompiledNegProgram
} from './negAst.ts';
import {
  registerScopeProvider,
  getElementScope,
  getIndexedDBProxy,
  type IndexedDBStoreOperations
} from './scope.ts';

export { getIndexedDBProxy, type IndexedDBStoreOperations };

declare module "./composition.ts" {
  interface RuntimeContext {
    evaluate: (
      el: Element | Text | Comment,
      expression: string,
      extras?: Record<string, unknown>
    ) => unknown;
  }
}

// Register the internal global scope provider statically for # signal parsing
registerScopeProvider('__global', (_, runtime) => runtime.globalSignals());

let currentEvalDepth = 0;
const MAX_EVAL_DEPTH = 50;


export function evaluate(
  el: Element | Text | Comment,
  expression: string,
  runtime: RuntimeContext,
  extras?: Record<string, unknown>
): unknown {
  if (typeof expression !== 'string' || !expression || expression.trim() === '') return {};

  const func = compileExpression(expression, el);
  const scope = getElementScope(el, runtime);
  return executeCompiledExpression(func, el, expression, scope, runtime, extras);
}

/**
 * Pre-processes Nexus-UX specific syntax extensions (NEG Grammar).
 * 
 * DESIGN PRINCIPLE: "Zero-Overhead Evaluation" (Spec 1.10)
 * We minimize pre-processing. Only non-native JS characters (like # and @)
 * are transformed once at initialization. Valid JS identifiers like _ and $
 * are handled directly by the Proxy scope.
 */
function scanBalanced(expr: string, start: number, open: string, close: string): number {
  let depth = 1, q: string | null = null, esc = false, i = start;
  while (i < expr.length && depth > 0) {
    const c = expr[i++];
    if (esc) { esc = false; continue; }
    if (q) { if (c === '\\') esc = true; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if (c === open) depth++;
    else if (c === close) depth--;
  }
  return depth === 0 ? i : -1;
}

function replaceScopeRules(expr: string): string {
  if (!expr.includes('@')) return expr;
  let out = '', i = 0, inQuote: string | null = null, escape = false;

  while (i < expr.length) {
    const ch = expr[i];
    if (escape) { out += ch; escape = false; i++; continue; }
    if (inQuote) { out += ch; if (ch === '\\') escape = true; else if (ch === inQuote) inQuote = null; i++; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { inQuote = ch; out += ch; i++; continue; }

    if (ch === '@') {
      const header = /^@(\w+)\s*\(/.exec(expr.slice(i));
      if (header) {
        const argStart = i + header[0].length;
        const j = scanBalanced(expr, argStart, '(', ')');
        if (j !== -1) {
          let k = j;
          while (k < expr.length && /\s/.test(expr[k])) k++;
          if (expr[k] === '{') {
            const bodyEnd = scanBalanced(expr, k + 1, '{', '}');
            if (bodyEnd !== -1) {
              let safeArg = expr.slice(argStart, j - 1).trim();
              if ((safeArg.startsWith("'") && safeArg.endsWith("'")) || (safeArg.startsWith('"') && safeArg.endsWith('"'))) {
                safeArg = safeArg.slice(1, -1);
              }
              safeArg = safeArg.replace(/`/g, '\\`');
              const innerBody = replaceScopeRules(expr.slice(k + 1, bodyEnd - 1).trim());
              out += `_scopes.${header[1]}(\`${safeArg}\`, () => { return ${innerBody} })`;
              i = bodyEnd;
              continue;
            }
          }
        }
      }
    }

    out += ch;
    i++;
  }
  return out;
}

function replaceGlobalShorthand(expr: string): string {
  if (!expr.includes('#')) return expr;
  let out = '';
  let i = 0;
  let inQuote: string | null = null;
  let escape = false;
  const templateBraceDepths: number[] = [];
  let braceDepth = 0;

  while (i < expr.length) {
    const ch = expr[i];
    if (escape) {
      out += ch;
      escape = false;
      i++;
      continue;
    }
    if (inQuote) {
      out += ch;
      if (ch === '\\') {
        escape = true;
      } else if (inQuote === '`' && ch === '$' && expr[i + 1] === '{') {
        out += '{';
        i += 2;
        templateBraceDepths.push(braceDepth);
        braceDepth++;
        inQuote = null;
        continue;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }

    if (ch === '{') {
      braceDepth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === '}') {
      braceDepth--;
      out += ch;
      if (templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === braceDepth) {
        templateBraceDepths.pop();
        inQuote = '`';
      }
      i++;
      continue;
    }

    if (ch === '#') {
      const prev = i > 0 ? expr[i - 1] : '';
      if (!prev || !/[a-zA-Z0-9_$]/.test(prev)) {
        const match = /^#([a-zA-Z_$][\w$]*)/.exec(expr.slice(i));
        if (match) {
          out += `__global.${match[1]}`;
          i += match[0].length;
          continue;
        }
      }
    }

    out += ch;
    i++;
  }
  return out;
}

function preProcessExpression(expression: string): string {
  let processed = expression;

  // 1. @ Scope Rules (@rule(...) { ... }) with balanced brace & string awareness
  if (processed.includes('@')) {
    processed = replaceScopeRules(processed);
  }

  // 2. # Global Signals (#name -> __global.name) outside string literals
  if (processed.includes('#')) {
    processed = replaceGlobalShorthand(processed);
  }

  return processed;
}

export interface UXDiagnostic {
  severity: 'error' | 'warning';
  message: string;
  suggestion: string;
  element: Element;
  expression: string;
}

function checkBalanced(expr: string): { type: string, expected: string, position: number } | null {
  const stack: { char: string, pos: number }[] = [];
  const pairs: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
  let inString: string | null = null;
  let escape = false;

  for (let i = 0; i < expr.length; i++) {
    const char = expr[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (inString) {
      if (char === inString) inString = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      inString = char;
      continue;
    }
    if (pairs[char]) {
      stack.push({ char, pos: i });
    } else if (char === '}' || char === ']' || char === ')') {
      const last = stack.pop();
      if (!last || pairs[last.char] !== char) {
        return { type: 'bracket', expected: last ? pairs[last.char] : 'none', position: i };
      }
    }
  }
  if (inString) {
    return { type: 'quote', expected: inString, position: expr.length };
  }
  if (stack.length > 0) {
    const last = stack[stack.length - 1];
    return { type: 'bracket', expected: pairs[last.char], position: last.pos };
  }
  return null;
}

function validateExpression(expression: string, el: Element | Text | Comment): UXDiagnostic | null {
  const trimmed = expression.trim();
  let attrName = '';

  if (typeof Element !== 'undefined' && el instanceof Element) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.value === expression) {
        attrName = attr.name;
        break;
      }
    }
  }

  // Declarative: data-for syntax check
  if (attrName === 'data-for') {
    if (!trimmed.includes(' in ')) {
      return {
        severity: 'error',
        message: `Invalid data-for syntax: "${trimmed}". Expected "item in items".`,
        suggestion: trimmed.includes(' of ')
          ? `Replace 'of' with 'in': "${trimmed.replace(' of ', ' in ')}"`
          : `Use pattern: "(item, index) in list"`,
        element: el as Element,
        expression: trimmed
      };
    }
  }

  // General: unbalanced brackets/parens/quotes
  const balanced = checkBalanced(trimmed);
  if (balanced) {
    return {
      severity: 'error',
      message: `Unbalanced ${balanced.type} in expression: "${trimmed.substring(0, 60)}..."`,
      suggestion: `Check for missing closing '${balanced.expected}' near position ${balanced.position}`,
      element: el as Element,
      expression: trimmed
    };
  }

  return null;
}


import { getEvalFrame, advanceEvalFrame } from './scheduler.ts';
export { getEvalFrame, advanceEvalFrame };

// Module-level parsed NEG AST cache with LRU eviction (strict CSP: zero `new Function`)
const MAX_COMPILED_CACHE_SIZE = 2048;
const compiledExpressionCache = new Map<string, CompiledNegProgram>();

export function getCompiledExpressionCacheSize(): number {
  return compiledExpressionCache.size;
}

export function clearExpressionCache(): void {
  compiledExpressionCache.clear();
}

const LRU_REFRESH_THRESHOLD = Math.floor(MAX_COMPILED_CACHE_SIZE * 0.75);

/**
 * Parses a standalone NEG expression (without element scope), e.g. for data-debug config
 * or worker expression tasks, using the same strict CSP-safe AST evaluator.
 */
export function evaluateStandaloneNeg(
  expression: string,
  scope: Record<string | symbol, unknown> = {},
  thisValue: unknown = undefined,
  extras?: Record<string, unknown>
): unknown {
  const processed = preProcessExpression(expression);
  const program = parseNegProgram(processed);
  return executeNegProgram(program, thisValue, scope, extras);
}

/**
 * Parses a NEG expression into a reusable AST program, caching by raw expression
 * so cache hits skip pre-processing and LRU delete/re-insert churn.
 */
function compileExpression(expression: string, el: Element | Text | Comment): CompiledNegProgram {
  let program = compiledExpressionCache.get(expression);
  if (program) {
    if (compiledExpressionCache.size > LRU_REFRESH_THRESHOLD) {
      compiledExpressionCache.delete(expression);
      compiledExpressionCache.set(expression, program);
    }
    return program;
  }

  const processedExpression = preProcessExpression(expression);
  const diagnostic = validateExpression(expression, el);
  if (diagnostic) {
    syntaxError(
      diagnostic.element ? diagnostic.element.tagName.toLowerCase() : 'unknown',
      expression,
      `${diagnostic.message}\n💡 Suggestion: ${diagnostic.suggestion}`,
      el instanceof HTMLElement ? el : undefined
    );
  }

  try {
    program = parseNegProgram(processedExpression);
  } catch (e) {
    if (e instanceof SyntaxError) {
      syntaxError('eval', expression, e.message, el instanceof HTMLElement ? el : undefined);
    }
    throw e;
  }

  // Evict oldest entry if at capacity before caching
  if (compiledExpressionCache.size >= MAX_COMPILED_CACHE_SIZE) {
    const oldestKey = compiledExpressionCache.keys().next().value;
    if (oldestKey !== undefined) {
      compiledExpressionCache.delete(oldestKey);
    }
  }
  compiledExpressionCache.set(expression, program);
  return program;
}

function executeCompiledExpression(
  program: CompiledNegProgram,
  el: Element | Text | Comment,
  expression: string,
  scope: Record<string | symbol, unknown>,
  runtime: RuntimeContext,
  callExtras?: Record<string, unknown>
): unknown {
  if (currentEvalDepth > MAX_EVAL_DEPTH) {
    console.warn(`[Nexus Loop Guard] Stopped runaway evaluation at depth ${currentEvalDepth} for expression: "${expression}"`);
    return undefined;
  }

  currentEvalDepth++;
  try {
    const extras = callExtras && hasOwnKeys(callExtras) ? callExtras : undefined;
    const result = executeNegProgram(program, el, scope, extras);
    if (typeof result === 'function') {
      const currentScope = extras
        ? Object.assign(Object.create(scope), extras)
        : scope;
      return result.call(el, currentScope);
    }
    return result;
  } catch (e) {
    if (e instanceof Promise) throw e; // Rethrow for Suspense support
    if ((e instanceof TypeError && e.message.includes('Cannot read properties of')) || e instanceof ReferenceError) {
      if (runtime.isDevMode) {
        // Agentic Resolution Beacon: Delegate console warnings to the SelfHeal agent
        // to suppress transient resolution noise during initial DOM hydration.
        try {
          getSelfHealAgent().reportResolutionFailure('expression', expression, {
            error: e.message,
            node: el
          });
        } catch (_err) { /* ignore during boot */ }
      }
      return undefined;
    } else {
      console.error(`[Evaluator Error] Expression "${expression}" failed:`, e);
      evaluationError(expression, toError(e), el as HTMLElement);
      return undefined;
    }
  } finally {
    currentEvalDepth--;
  }
}

function hasOwnKeys(obj: Record<string, unknown>): boolean {
  for (const _ in obj) return true;
  return false;
}

export function evaluateLater(
  el: Element | Text | Comment,
  expression: string,
  runtime: RuntimeContext,
  initialExtras: Record<string, unknown> = {}
): (receiver: (value: unknown) => void, callExtras?: Record<string, unknown>) => void {
  const func = compileExpression(expression, el);
  const scope = getElementScope(el, runtime, initialExtras);

  return (receiver: (value: unknown) => void, callExtras?: Record<string, unknown>) => {
    receiver(executeCompiledExpression(func, el, expression, scope, runtime, callExtras));
  };
}
