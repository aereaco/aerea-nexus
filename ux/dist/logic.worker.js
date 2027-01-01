// ux/src/engine/negAst.ts
var AsyncFnCtor = Object.getPrototypeOf(async function() {
}).constructor;
var GenFnCtor = Object.getPrototypeOf(function* () {
}).constructor;
var AsyncGenFnCtor = Object.getPrototypeOf(async function* () {
}).constructor;
var DISALLOWED_IDS = /* @__PURE__ */ new Set([
  "eval",
  "Function",
  "AsyncFunction",
  "GeneratorFunction",
  "AsyncGeneratorFunction"
]);
var BLOCKED_READ = /* @__PURE__ */ new Set(["__proto__"]);
var BLOCKED_WRITE = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
function isDisallowedCallable(v) {
  return v === Function || v === eval || v === AsyncFnCtor || v === GenFnCtor || v === AsyncGenFnCtor;
}
function isGlobalObj(t) {
  return t === globalThis || typeof window !== "undefined" && t === window;
}
function canReadProp(t, k) {
  if (typeof k !== "string")
    return true;
  if (BLOCKED_READ.has(k))
    return false;
  if (k === "constructor" && typeof t === "function")
    return false;
  if (DISALLOWED_IDS.has(k) && isGlobalObj(t))
    return false;
  return true;
}
function assertWriteProp(t, k) {
  if (typeof k === "string" && (BLOCKED_WRITE.has(k) || DISALLOWED_IDS.has(k) && isGlobalObj(t))) {
    throw new TypeError(`[NEG Security] Disallowed property mutation: "${k}"`);
  }
}
function assertSafeCall(fn, args) {
  if (isDisallowedCallable(fn)) {
    throw new TypeError("[NEG Security] Dynamic code execution is disallowed");
  }
  if ((fn === globalThis.setTimeout || fn === globalThis.setInterval) && typeof args[0] === "string") {
    throw new TypeError("[NEG Security] String timer callbacks are disallowed");
  }
}
var T_EOF = 0;
var T_ID = 1;
var T_NUM = 2;
var T_STR = 3;
var T_REG = 4;
var T_TPL0 = 5;
var T_TPLH = 6;
var T_TPLM = 7;
var T_TPLT = 8;
var T_P = 9;
var N_IDPAT = 0;
var N_DEFPAT = 1;
var N_RESTPAT = 2;
var N_OBJPAT = 3;
var N_ARRPAT = 4;
var N_BLK = 5;
var N_EMPTY = 6;
var N_ESTMT = 7;
var N_VAR = 8;
var N_IF = 9;
var N_FOROF = 10;
var N_FORIN = 11;
var N_FOR = 12;
var N_WHILE = 13;
var N_TRY = 14;
var N_RET = 15;
var N_THROW = 16;
var N_BRK = 17;
var N_CONT = 18;
var N_LIT = 19;
var N_REG = 20;
var N_ID = 21;
var N_THIS = 22;
var N_TPL = 23;
var N_ARR = 24;
var N_OBJ = 25;
var N_SEQ = 26;
var N_UN = 27;
var N_UPD = 28;
var N_BIN = 29;
var N_LOG = 30;
var N_COND = 31;
var N_ASN = 32;
var N_MEM = 33;
var N_CALL = 34;
var N_NEW = 35;
var N_CHN = 36;
var N_ARROW = 37;
var N_FN = 38;
var N_SPR = 39;
var N_AWAIT = 40;
var REGEX_PREV_KW = /* @__PURE__ */ new Set([
  "return",
  "throw",
  "case",
  "delete",
  "void",
  "typeof",
  "in",
  "instanceof",
  "of",
  "new",
  "else",
  "do",
  "const",
  "let",
  "var",
  "if",
  "for",
  "while",
  "try",
  "catch",
  "finally",
  "function",
  "await"
]);
var MULTI_PUNCTS = [
  ">>>=",
  "===",
  "!==",
  ">>>",
  "<<=",
  ">>=",
  "**=",
  "&&=",
  "||=",
  "??=",
  "...",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "??",
  "?.",
  "=>",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "**",
  "<<",
  ">>"
];
var BIN_PREC = {
  "??": 1,
  "||": 2,
  "&&": 3,
  "|": 4,
  "^": 5,
  "&": 6,
  "==": 7,
  "!=": 7,
  "===": 7,
  "!==": 7,
  "<": 8,
  "<=": 8,
  ">": 8,
  ">=": 8,
  "in": 8,
  "instanceof": 8,
  "<<": 9,
  ">>": 9,
  ">>>": 9,
  "+": 10,
  "-": 10,
  "*": 11,
  "/": 11,
  "%": 11,
  "**": 12
};
var ASSIGN_OPS = /* @__PURE__ */ new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "??=", "&&=", "||="]);
var ESC_MAP = {
  n: "\n",
  r: "\r",
  t: "	",
  b: "\b",
  f: "\f",
  v: "\v",
  "0": "\0",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "`": "`",
  $: "$",
  "\n": ""
};
function isIdStart(c) {
  return c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 95 || c === 36;
}
function isDig(c) {
  return c >= 48 && c <= 57;
}
function isIdPart(c) {
  return isIdStart(c) || isDig(c);
}
function decodeEsc(src, idx) {
  if (idx >= src.length)
    return ["", idx];
  const e = src[idx];
  if (e === "\r")
    return ["", src[idx + 1] === "\n" ? idx + 2 : idx + 1];
  if (e in ESC_MAP)
    return [ESC_MAP[e], idx + 1];
  if (e === "x") {
    const h = src.slice(idx + 1, idx + 3);
    if (/^[0-9a-fA-F]{2}$/.test(h))
      return [String.fromCharCode(parseInt(h, 16)), idx + 3];
  } else if (e === "u") {
    if (src[idx + 1] === "{") {
      const end = src.indexOf("}", idx + 2);
      if (end !== -1) {
        const cp = parseInt(src.slice(idx + 2, end), 16);
        if (!Number.isNaN(cp))
          return [String.fromCodePoint(cp), end + 1];
      }
    } else {
      const h = src.slice(idx + 1, idx + 5);
      if (/^[0-9a-fA-F]{4}$/.test(h))
        return [String.fromCharCode(parseInt(h, 16)), idx + 5];
    }
  }
  return [e, idx + 1];
}
function canRegex(prev) {
  if (!prev)
    return true;
  if (prev[0] === T_ID)
    return REGEX_PREV_KW.has(prev[1]);
  if (prev[0] === T_P)
    return prev[1] !== ")" && prev[1] !== "]" && prev[1] !== "}" && prev[1] !== "++" && prev[1] !== "--";
  return false;
}
function tokenize(src) {
  const out = [];
  const len = src.length;
  let i = 0;
  const tplStack = [];
  let braces = 0;
  const readTpl = (start, head) => {
    let val = "";
    while (i < len) {
      const ch = src[i];
      if (ch === "\\") {
        const [d, n] = decodeEsc(src, i + 1);
        val += d;
        i = n;
        continue;
      }
      if (ch === "`") {
        i++;
        out.push([head ? T_TPL0 : T_TPLT, val, start]);
        return;
      }
      if (ch === "$" && src[i + 1] === "{") {
        i += 2;
        tplStack.push(braces++);
        out.push([head ? T_TPLH : T_TPLM, val, start]);
        return;
      }
      val += ch;
      i++;
    }
    throw new SyntaxError(`Unterminated template at ${start}`);
  };
  while (i < len) {
    const ch = src[i];
    const code = ch.charCodeAt(0);
    if (code <= 32) {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      i += 2;
      while (i < len && src[i] !== "\n" && src[i] !== "\r")
        i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      if (end === -1)
        throw new SyntaxError(`Unterminated comment at ${i}`);
      i = end + 2;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch, start = i++;
      let val = "", closed = false;
      while (i < len) {
        const c = src[i];
        if (c === "\\") {
          const [d, n] = decodeEsc(src, i + 1);
          val += d;
          i = n;
          continue;
        }
        if (c === q) {
          i++;
          closed = true;
          break;
        }
        val += c;
        i++;
      }
      if (!closed)
        throw new SyntaxError(`Unterminated string at ${start}`);
      out.push([T_STR, val, start]);
      continue;
    }
    if (ch === "`") {
      const s = i++;
      readTpl(s, true);
      continue;
    }
    if (ch === "}" && tplStack.length > 0 && tplStack[tplStack.length - 1] === braces - 1) {
      const s = i++;
      braces--;
      tplStack.pop();
      readTpl(s, false);
      continue;
    }
    if (ch === "/" && canRegex(out[out.length - 1])) {
      const start = i++;
      let pat = "", inCls = false, closed = false;
      while (i < len) {
        const c = src[i];
        if (c === "\\") {
          if (i + 1 >= len)
            break;
          pat += c + src[i + 1];
          i += 2;
          continue;
        }
        if (c === "[")
          inCls = true;
        else if (c === "]")
          inCls = false;
        else if (c === "/" && !inCls) {
          i++;
          closed = true;
          break;
        } else if (c === "\n" || c === "\r")
          break;
        pat += c;
        i++;
      }
      if (!closed)
        throw new SyntaxError(`Unterminated regex at ${start}`);
      let flags = "";
      while (i < len && /[a-zA-Z]/.test(src[i]))
        flags += src[i++];
      out.push([T_REG, pat, start, flags]);
      continue;
    }
    if (isDig(code) || ch === "." && i + 1 < len && isDig(src.charCodeAt(i + 1))) {
      const start = i;
      if (ch === "0" && /[xXbBoO]/.test(src[i + 1] || "")) {
        i += 2;
        while (i < len && /[0-9a-fA-F_]/.test(src[i]))
          i++;
      } else {
        while (i < len && (isDig(src.charCodeAt(i)) || src[i] === "_"))
          i++;
        if (src[i] === "." && src[i + 1] !== ".") {
          i++;
          while (i < len && (isDig(src.charCodeAt(i)) || src[i] === "_"))
            i++;
        }
        if (src[i] === "e" || src[i] === "E") {
          i++;
          if (src[i] === "+" || src[i] === "-")
            i++;
          while (i < len && (isDig(src.charCodeAt(i)) || src[i] === "_"))
            i++;
        }
      }
      out.push([T_NUM, src.slice(start, i).replace(/_/g, ""), start]);
      continue;
    }
    if (isIdStart(code)) {
      const start = i++;
      while (i < len && isIdPart(src.charCodeAt(i)))
        i++;
      out.push([T_ID, src.slice(start, i), start]);
      continue;
    }
    let mp = null;
    for (const p of MULTI_PUNCTS) {
      if (src.startsWith(p, i)) {
        if (p === "?." && i + 2 < len && isDig(src.charCodeAt(i + 2)))
          continue;
        mp = p;
        break;
      }
    }
    if (mp) {
      out.push([T_P, mp, i]);
      i += mp.length;
      continue;
    }
    if (ch === "{")
      braces++;
    else if (ch === "}")
      braces--;
    out.push([T_P, ch, i]);
    i++;
  }
  out.push([T_EOF, "", len]);
  return out;
}
function parseTokens(t, asProgram) {
  let i = 0;
  const last = t.length - 1;
  const pk = (o = 0) => t[i + o < last ? i + o : last];
  const nx = () => {
    const tok = pk();
    if (tok[0] !== T_EOF)
      i++;
    return tok;
  };
  const isP = (v, o = 0) => {
    const tok = pk(o);
    return tok[0] === T_P && tok[1] === v;
  };
  const isI = (v, o = 0) => {
    const tok = pk(o);
    return tok[0] === T_ID && (v === void 0 || tok[1] === v);
  };
  const eatP = (v) => isP(v) ? (i++, true) : false;
  const reqP = (v) => {
    if (!eatP(v))
      throw new SyntaxError(`Expected '${v}' at ${pk()[2]}`);
  };
  const reqI = () => {
    const tok = pk();
    if (tok[0] !== T_ID)
      throw new SyntaxError(`Expected id at ${tok[2]}`);
    i++;
    return tok[1];
  };
  const reqProp = () => {
    const tok = nx();
    if (tok[0] === T_ID || tok[0] === T_STR || tok[0] === T_NUM)
      return tok[1];
    throw new SyntaxError(`Expected prop at ${tok[2]}`);
  };
  const pPat = (allowDef) => {
    if (eatP("..."))
      return [N_RESTPAT, pPat(false)];
    let pat;
    if (eatP("{")) {
      const ps = [];
      let rest;
      while (!isP("}") && pk()[0] !== T_EOF) {
        if (eatP("...")) {
          rest = reqI();
          eatP(",");
          break;
        }
        const kt = nx();
        if (kt[0] !== T_ID && kt[0] !== T_STR && kt[0] !== T_NUM)
          throw new SyntaxError(`Bad key at ${kt[2]}`);
        let vp;
        if (eatP(":"))
          vp = pPat(true);
        else {
          vp = [N_IDPAT, kt[1]];
          if (eatP("="))
            vp = [N_DEFPAT, vp, pAssign()];
        }
        ps.push([kt[1], vp]);
        if (!eatP(","))
          break;
      }
      reqP("}");
      pat = [N_OBJPAT, ps, rest];
    } else if (eatP("[")) {
      const els = [];
      while (!isP("]") && pk()[0] !== T_EOF) {
        if (isP(",")) {
          els.push(null);
          i++;
          continue;
        }
        els.push(pPat(true));
        if (!eatP(","))
          break;
      }
      reqP("]");
      pat = [N_ARRPAT, els];
    } else
      pat = [N_IDPAT, reqI()];
    return allowDef && eatP("=") ? [N_DEFPAT, pat, pAssign()] : pat;
  };
  const pParams = () => {
    const ps = [];
    reqP("(");
    while (!isP(")") && pk()[0] !== T_EOF) {
      ps.push(pPat(true));
      if (!eatP(","))
        break;
    }
    reqP(")");
    return ps;
  };
  const pBlock = () => {
    reqP("{");
    const b = [];
    while (!isP("}") && pk()[0] !== T_EOF)
      b.push(pStmt());
    reqP("}");
    return [N_BLK, b];
  };
  const pVar = (semi) => {
    const dk = nx()[1];
    const d = [];
    do {
      const id = pPat(false);
      d.push([id, eatP("=") ? pAssign() : null]);
    } while (eatP(","));
    if (semi)
      eatP(";");
    return [N_VAR, dk, d];
  };
  const pFn = (isAsync = false) => {
    nx();
    const n = isI() ? nx()[1] : null;
    return [N_FN, n, pParams(), pBlock(), isAsync];
  };
  const pStmt = () => {
    if (eatP(";"))
      return [N_EMPTY];
    if (isP("{"))
      return pBlock();
    if (isI("const") || isI("let") || isI("var"))
      return pVar(true);
    if (isI("if")) {
      nx();
      reqP("(");
      const test = pSeq();
      reqP(")");
      const c = pStmt();
      return [N_IF, test, c, isI("else") ? (nx(), pStmt()) : null];
    }
    if (isI("for")) {
      nx();
      reqP("(");
      if (isI("const") || isI("let") || isI("var")) {
        const s = i, dk = nx()[1], pat = pPat(false);
        if (isI("of") || isI("in")) {
          const isOf = nx()[1] === "of", r = pSeq();
          reqP(")");
          return [isOf ? N_FOROF : N_FORIN, dk, pat, r, pStmt()];
        }
        i = s;
        const init2 = pVar(false);
        reqP(";");
        const test2 = isP(";") ? null : pSeq();
        reqP(";");
        const upd2 = isP(")") ? null : pSeq();
        reqP(")");
        return [N_FOR, init2, test2, upd2, pStmt()];
      }
      if (!isP(";")) {
        const s = i;
        try {
          const pat = pPat(false);
          if (isI("of") || isI("in")) {
            const isOf = nx()[1] === "of", r = pSeq();
            reqP(")");
            return [isOf ? N_FOROF : N_FORIN, null, pat, r, pStmt()];
          }
        } catch {
        }
        i = s;
      }
      const init = isP(";") ? null : pSeq();
      reqP(";");
      const test = isP(";") ? null : pSeq();
      reqP(";");
      const upd = isP(")") ? null : pSeq();
      reqP(")");
      return [N_FOR, init, test, upd, pStmt()];
    }
    if (isI("while")) {
      nx();
      reqP("(");
      const test = pSeq();
      reqP(")");
      return [N_WHILE, test, pStmt()];
    }
    if (isI("try")) {
      nx();
      const blk = pBlock();
      let cp = null, h = null, fin = null;
      if (isI("catch")) {
        nx();
        if (eatP("(")) {
          cp = pPat(false);
          reqP(")");
        }
        h = pBlock();
      }
      if (isI("finally")) {
        nx();
        fin = pBlock();
      }
      if (!h && !fin)
        throw new SyntaxError("Missing catch/finally");
      return [N_TRY, blk, cp, h, fin];
    }
    if (isI("return")) {
      nx();
      if (isP(";") || isP("}") || pk()[0] === T_EOF) {
        eatP(";");
        return [N_RET, null];
      }
      const arg = pSeq();
      eatP(";");
      return [N_RET, arg];
    }
    if (isI("throw")) {
      nx();
      const arg = pSeq();
      eatP(";");
      return [N_THROW, arg];
    }
    if (isI("break")) {
      nx();
      eatP(";");
      return [N_BRK];
    }
    if (isI("continue")) {
      nx();
      eatP(";");
      return [N_CONT];
    }
    if (isI("async") && isI("function", 1) && isI(void 0, 2)) {
      nx();
      const fn = pFn(true);
      return fn[1] ? [N_VAR, "var", [[[N_IDPAT, fn[1]], fn]]] : [N_ESTMT, fn];
    }
    if (isI("function") && isI(void 0, 1)) {
      const fn = pFn();
      return fn[1] ? [N_VAR, "var", [[[N_IDPAT, fn[1]], fn]]] : [N_ESTMT, fn];
    }
    const e2 = pSeq();
    eatP(";");
    return [N_ESTMT, e2];
  };
  const pArgs = () => {
    reqP("(");
    const args = [];
    while (!isP(")") && pk()[0] !== T_EOF) {
      args.push(eatP("...") ? [N_SPR, pAssign()] : pAssign());
      if (!eatP(","))
        break;
    }
    reqP(")");
    return args;
  };
  const pPrim = () => {
    const tok = pk();
    if (tok[0] === T_NUM) {
      nx();
      return [N_LIT, Number(tok[1])];
    }
    if (tok[0] === T_STR || tok[0] === T_TPL0) {
      nx();
      return [N_LIT, tok[1]];
    }
    if (tok[0] === T_REG) {
      nx();
      return [N_REG, tok[1], tok[3] || ""];
    }
    if (tok[0] === T_TPLH) {
      const qs = [nx()[1]], es = [];
      while (true) {
        es.push(pSeq());
        const nt = nx();
        qs.push(nt[1]);
        if (nt[0] === T_TPLT)
          break;
        if (nt[0] !== T_TPLM)
          throw new SyntaxError(`Bad template at ${nt[2]}`);
      }
      return [N_TPL, qs, es];
    }
    if (tok[0] === T_ID) {
      const v = tok[1];
      if (v === "true") {
        nx();
        return [N_LIT, true];
      }
      if (v === "false") {
        nx();
        return [N_LIT, false];
      }
      if (v === "null") {
        nx();
        return [N_LIT, null];
      }
      if (v === "this") {
        nx();
        return [N_THIS];
      }
      if (v === "async" && isI("function", 1)) {
        nx();
        return pFn(true);
      }
      if (v === "function")
        return pFn();
      nx();
      return [N_ID, v];
    }
    if (eatP("(")) {
      const e2 = pSeq();
      reqP(")");
      return e2;
    }
    if (eatP("[")) {
      const els = [];
      while (!isP("]") && pk()[0] !== T_EOF) {
        if (isP(",")) {
          els.push(null);
          i++;
          continue;
        }
        els.push(eatP("...") ? [N_SPR, pAssign()] : pAssign());
        if (!eatP(","))
          break;
      }
      reqP("]");
      return [N_ARR, els];
    }
    if (eatP("{")) {
      const ps = [];
      while (!isP("}") && pk()[0] !== T_EOF) {
        if (eatP("..."))
          ps.push([N_SPR, pAssign()]);
        else if (eatP("[")) {
          const ke = pAssign();
          reqP("]");
          ps.push([ke, true, isP("(") ? [N_FN, null, pParams(), pBlock()] : (reqP(":"), pAssign())]);
        } else {
          let isAsyncMethod = false;
          if (isI("async") && !isP(":", 1) && !isP(",", 1) && !isP("}", 1) && !isP("(", 1)) {
            isAsyncMethod = true;
            nx();
          }
          const kt = nx();
          if (kt[0] !== T_ID && kt[0] !== T_STR && kt[0] !== T_NUM)
            throw new SyntaxError(`Bad key at ${kt[2]}`);
          const val = isP("(") ? [N_FN, null, pParams(), pBlock(), isAsyncMethod] : eatP(":") ? pAssign() : kt[0] === T_ID ? [N_ID, kt[1]] : (() => {
            throw new SyntaxError(`Expected ':' at ${kt[2]}`);
          })();
          ps.push([kt[1], false, val]);
        }
        if (!eatP(","))
          break;
      }
      reqP("}");
      return [N_OBJ, ps];
    }
    throw new SyntaxError(`Unexpected '${tok[1] || "EOF"}' at ${tok[2]}`);
  };
  const pNew = () => {
    nx();
    let cal = isI("new") ? pNew() : pPrim();
    while (true) {
      if (eatP("."))
        cal = [N_MEM, cal, reqProp(), false];
      else if (eatP("[")) {
        const idx = pSeq();
        reqP("]");
        cal = [N_MEM, cal, idx, true];
      } else
        break;
    }
    return [N_NEW, cal, isP("(") ? pArgs() : []];
  };
  const pLhs = () => {
    const base = isI("new") ? pNew() : pPrim();
    const links = [];
    let opt = false;
    while (true) {
      if (eatP("?.")) {
        opt = true;
        if (eatP("[")) {
          const e2 = pSeq();
          reqP("]");
          links.push([1, e2, true]);
        } else if (isP("("))
          links.push([2, pArgs(), true]);
        else
          links.push([0, reqProp(), true]);
      } else if (eatP("."))
        links.push([0, reqProp(), false]);
      else if (eatP("[")) {
        const e2 = pSeq();
        reqP("]");
        links.push([1, e2, false]);
      } else if (isP("("))
        links.push([2, pArgs(), false]);
      else
        break;
    }
    if (!links.length)
      return base;
    if (opt)
      return [N_CHN, base, links];
    let cur = base;
    for (const [lk, val] of links) {
      cur = lk === 0 ? [N_MEM, cur, val, false] : lk === 1 ? [N_MEM, cur, val, true] : [N_CALL, cur, val];
    }
    return cur;
  };
  const pUnary = () => {
    const tok = pk();
    if (tok[0] === T_ID && tok[1] === "await") {
      nx();
      return [N_AWAIT, pUnary()];
    }
    if (tok[0] === T_P && (tok[1] === "!" || tok[1] === "-" || tok[1] === "+" || tok[1] === "~") || tok[0] === T_ID && (tok[1] === "typeof" || tok[1] === "void" || tok[1] === "delete")) {
      nx();
      return [N_UN, tok[1], pUnary()];
    }
    if (isP("++") || isP("--"))
      return [N_UPD, nx()[1], pUnary(), true];
    const e2 = pLhs();
    return isP("++") || isP("--") ? [N_UPD, nx()[1], e2, false] : e2;
  };
  const pBin = (minP) => {
    let l = pUnary();
    while (true) {
      const tok = pk();
      const op = tok[0] === T_P || tok[0] === T_ID && (tok[1] === "in" || tok[1] === "instanceof") ? tok[1] : "";
      const prec = BIN_PREC[op];
      if (!prec || prec < minP)
        break;
      nx();
      const r = pBin(op === "**" ? prec : prec + 1);
      l = [op === "&&" || op === "||" || op === "??" ? N_LOG : N_BIN, op, l, r];
    }
    return l;
  };
  const pAssign = () => {
    if (isI("async")) {
      const s = i;
      nx();
      if (isI() && isP("=>", 1)) {
        const n = nx()[1];
        nx();
        return [N_ARROW, [[N_IDPAT, n]], isP("{") ? pBlock() : pAssign(), true];
      }
      if (isP("(")) {
        try {
          const ps = pParams();
          if (eatP("=>"))
            return [N_ARROW, ps, isP("{") ? pBlock() : pAssign(), true];
        } catch {
        }
      }
      i = s;
    }
    if (isI() && isP("=>", 1)) {
      const n = nx()[1];
      nx();
      return [N_ARROW, [[N_IDPAT, n]], isP("{") ? pBlock() : pAssign(), false];
    }
    if (isP("(")) {
      const s = i;
      try {
        const ps = pParams();
        if (eatP("=>"))
          return [N_ARROW, ps, isP("{") ? pBlock() : pAssign(), false];
      } catch {
      }
      i = s;
    }
    let l = pBin(1);
    if (eatP("?")) {
      const c = pAssign();
      reqP(":");
      l = [N_COND, l, c, pAssign()];
    }
    const tok = pk();
    if (tok[0] === T_P && ASSIGN_OPS.has(tok[1])) {
      nx();
      return [N_ASN, tok[1], l, pAssign()];
    }
    return l;
  };
  const pSeq = () => {
    const first = pAssign();
    if (!isP(","))
      return first;
    const es = [first];
    while (eatP(","))
      es.push(pAssign());
    return [N_SEQ, es];
  };
  if (asProgram) {
    const body = [];
    while (pk()[0] !== T_EOF)
      body.push(pStmt());
    return body;
  }
  const e = pSeq();
  eatP(";");
  if (pk()[0] !== T_EOF)
    throw new SyntaxError(`Unexpected '${pk()[1]}' at ${pk()[2]}`);
  return e;
}
function parseNegProgram(source) {
  const tokens = tokenize(source);
  try {
    return { m: 0, a: parseTokens(tokens, false) };
  } catch (e) {
    if (e instanceof SyntaxError)
      return { m: 1, a: parseTokens(tokens, true) };
    throw e;
  }
}
function mkEnv(s, t, p = null, x, f = false) {
  return { s, t, p, x, f, l: /* @__PURE__ */ new Map() };
}
function envDecl(env, name, v, kind) {
  if (kind === "var") {
    let cur = env;
    while (cur.p && !cur.f)
      cur = cur.p;
    cur.l.set(name, [v, false]);
    return;
  }
  env.l.set(name, [v, kind === "const"]);
}
function envGet(env, name) {
  if (DISALLOWED_IDS.has(name))
    return void 0;
  for (let e = env; e; e = e.p) {
    if (e.l.has(name))
      return e.l.get(name)[0];
    if (e.x && Object.prototype.hasOwnProperty.call(e.x, name))
      return e.x[name];
  }
  const v = env.s[name];
  return isDisallowedCallable(v) ? void 0 : v;
}
function envSet(env, name, v) {
  if (DISALLOWED_IDS.has(name) || BLOCKED_WRITE.has(name)) {
    throw new TypeError(`[NEG Security] Disallowed assignment: "${name}"`);
  }
  for (let e = env; e; e = e.p) {
    if (e.l.has(name)) {
      const slot = e.l.get(name);
      if (slot[1])
        throw new TypeError(`Cannot assign to const "${name}"`);
      slot[0] = v;
      return v;
    }
    if (e.x && Object.prototype.hasOwnProperty.call(e.x, name)) {
      e.x[name] = v;
      return v;
    }
  }
  env.s[name] = v;
  return v;
}
var BRK = { t: 1 };
var CONT = { t: 2 };
var MAX_LOOPS = 1e5;
function bindPat(env, p, val, kind) {
  const put = (n, v) => kind ? envDecl(env, n, v, kind) : envSet(env, n, v);
  if (p[0] === N_IDPAT) {
    put(p[1], val);
    return;
  }
  if (p[0] === N_DEFPAT) {
    bindPat(env, p[1], val === void 0 ? evE(p[2], env) : val, kind);
    return;
  }
  if (p[0] === N_RESTPAT) {
    bindPat(env, p[1], val, kind);
    return;
  }
  if (p[0] === N_OBJPAT) {
    if (val == null)
      throw new TypeError("Cannot destructure null/undefined");
    const o = val;
    const used = p[2] ? /* @__PURE__ */ new Set() : null;
    for (const [k, vp] of p[1]) {
      used?.add(k);
      bindPat(env, vp, canReadProp(o, k) ? o[k] : void 0, kind);
    }
    if (p[2]) {
      const r = {};
      for (const k of Object.keys(o))
        if (!used.has(k) && canReadProp(o, k))
          r[k] = o[k];
      put(p[2], r);
    }
    return;
  }
  const arr = Array.from(val);
  for (let i = 0; i < p[1].length; i++) {
    const el = p[1][i];
    if (!el)
      continue;
    if (el[0] === N_RESTPAT) {
      bindPat(env, el[1], arr.slice(i), kind);
      break;
    }
    bindPat(env, el, arr[i], kind);
  }
}
function evArgs(args, env) {
  const out = [];
  for (const a of args) {
    if (a[0] === N_SPR) {
      const it = evE(a[1], env);
      if (it != null && typeof it[Symbol.iterator] === "function")
        for (const x of it)
          out.push(x);
    } else
      out.push(evE(a, env));
  }
  return out;
}
function cmpAssign(op, a, b) {
  if (op === "+=")
    return a + b;
  if (op === "-=")
    return a - b;
  if (op === "*=")
    return a * b;
  if (op === "/=")
    return a / b;
  if (op === "%=")
    return a % b;
  if (op === "**=")
    return a ** b;
  return b;
}
function evList(stmts, env) {
  for (const s of stmts) {
    const r = evS(s, env);
    if (r)
      return r;
  }
  return null;
}
function evS(s, env) {
  switch (s[0]) {
    case N_EMPTY:
      return null;
    case N_BLK:
      return evList(s[1], mkEnv(env.s, env.t, env));
    case N_ESTMT:
      evE(s[1], env);
      return null;
    case N_VAR:
      for (const [id, init] of s[2])
        bindPat(env, id, init ? evE(init, env) : void 0, s[1]);
      return null;
    case N_IF:
      return evE(s[1], env) ? evS(s[2], env) : s[3] ? evS(s[3], env) : null;
    case N_FOROF: {
      const it = evE(s[3], env);
      if (it == null || typeof it[Symbol.iterator] !== "function")
        throw new TypeError("Not iterable");
      let c = 0;
      for (const item of it) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const le = mkEnv(env.s, env.t, env);
        bindPat(le, s[2], item, s[1]);
        const r = evS(s[4], le);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_FORIN: {
      const o = evE(s[3], env);
      if (o == null)
        return null;
      let c = 0;
      for (const k in o) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const le = mkEnv(env.s, env.t, env);
        bindPat(le, s[2], k, s[1]);
        const r = evS(s[4], le);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_FOR: {
      const fe = mkEnv(env.s, env.t, env);
      if (s[1])
        s[1][0] === N_VAR ? evS(s[1], fe) : evE(s[1], fe);
      let c = 0;
      while (!s[2] || evE(s[2], fe)) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const r = evS(s[4], fe);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
        if (s[3])
          evE(s[3], fe);
      }
      return null;
    }
    case N_WHILE: {
      let c = 0;
      while (evE(s[1], env)) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const r = evS(s[2], env);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_TRY: {
      let sig = null;
      try {
        sig = evS(s[1], env);
      } catch (err) {
        if (s[3]) {
          const ce = mkEnv(env.s, env.t, env);
          if (s[2])
            bindPat(ce, s[2], err, "let");
          sig = evS(s[3], ce);
        } else {
          if (s[4])
            evS(s[4], env);
          throw err;
        }
      } finally {
        if (s[4]) {
          const fs = evS(s[4], env);
          if (fs)
            sig = fs;
        }
      }
      return sig;
    }
    case N_RET:
      return { t: 3, v: s[1] ? evE(s[1], env) : void 0 };
    case N_THROW:
      throw evE(s[1], env);
    case N_BRK:
      return BRK;
    case N_CONT:
      return CONT;
  }
  return null;
}
function mKey(p, c, env) {
  if (!c)
    return p;
  const k = evE(p, env);
  return typeof k === "symbol" ? k : String(k);
}
function evE(e, env) {
  switch (e[0]) {
    case N_LIT:
      return e[1];
    case N_REG:
      return new RegExp(e[1], e[2]);
    case N_ID:
      return envGet(env, e[1]);
    case N_THIS:
      return env.t;
    case N_TPL: {
      let out = e[1][0];
      for (let i = 0; i < e[2].length; i++)
        out += String(evE(e[2][i], env)) + e[1][i + 1];
      return out;
    }
    case N_ARR: {
      const out = [];
      for (const el of e[1]) {
        if (el === null)
          out.length++;
        else if (el[0] === N_SPR) {
          const it = evE(el[1], env);
          if (it != null && typeof it[Symbol.iterator] === "function")
            for (const x of it)
              out.push(x);
        } else
          out.push(evE(el, env));
      }
      return out;
    }
    case N_OBJ: {
      const out = {};
      for (const p of e[1]) {
        if (p[0] === N_SPR) {
          const src = evE(p[1], env);
          if (src && typeof src === "object") {
            for (const k of Object.keys(src))
              if (!BLOCKED_WRITE.has(k))
                out[k] = src[k];
          }
        } else {
          const k = p[1] ? evE(p[0], env) : p[0];
          if (typeof k === "string" && BLOCKED_READ.has(k))
            continue;
          out[k] = evE(p[2], env);
        }
      }
      return out;
    }
    case N_SEQ: {
      let v;
      for (const x of e[1])
        v = evE(x, env);
      return v;
    }
    case N_UN: {
      if (e[1] === "typeof")
        return typeof evE(e[2], env);
      if (e[1] === "delete") {
        if (e[2][0] !== N_MEM)
          throw new TypeError("[NEG Security] delete requires an object property");
        const o = evE(e[2][1], env), k = mKey(e[2][2], e[2][3], env);
        if (o == null)
          return true;
        assertWriteProp(o, k);
        return delete o[k];
      }
      const v = evE(e[2], env);
      return e[1] === "!" ? !v : e[1] === "-" ? -v : e[1] === "+" ? +v : e[1] === "~" ? ~v : void 0;
    }
    case N_UPD: {
      const d = e[1] === "++" ? 1 : -1;
      if (e[2][0] === N_ID) {
        const prev = Number(envGet(env, e[2][1])), next = prev + d;
        envSet(env, e[2][1], next);
        return e[3] ? next : prev;
      }
      if (e[2][0] === N_MEM) {
        const o = evE(e[2][1], env), k = mKey(e[2][2], e[2][3], env);
        assertWriteProp(o, k);
        const prev = Number(o[k]), next = prev + d;
        o[k] = next;
        return e[3] ? next : prev;
      }
      throw new SyntaxError("Invalid update target");
    }
    case N_LOG: {
      const l = evE(e[2], env);
      if (e[1] === "&&")
        return l ? evE(e[3], env) : l;
      if (e[1] === "||")
        return l ? l : evE(e[3], env);
      return l != null ? l : evE(e[3], env);
    }
    case N_BIN: {
      const l = evE(e[2], env), r = evE(e[3], env);
      switch (e[1]) {
        case "===":
          return l === r;
        case "!==":
          return l !== r;
        case "==":
          return l == r;
        case "!=":
          return l != r;
        case "<":
          return l < r;
        case "<=":
          return l <= r;
        case ">":
          return l > r;
        case ">=":
          return l >= r;
        case "+":
          return l + r;
        case "-":
          return l - r;
        case "*":
          return l * r;
        case "/":
          return l / r;
        case "%":
          return l % r;
        case "**":
          return l ** r;
        case "<<":
          return l << r;
        case ">>":
          return l >> r;
        case ">>>":
          return l >>> r;
        case "&":
          return l & r;
        case "|":
          return l | r;
        case "^":
          return l ^ r;
        case "in":
          return typeof r === "object" && r !== null ? l in r : false;
        case "instanceof":
          return typeof r === "function" ? l instanceof r : false;
      }
      return void 0;
    }
    case N_COND:
      return evE(e[1], env) ? evE(e[2], env) : evE(e[3], env);
    case N_ASN: {
      const op = e[1], lhs = e[2], rhs = e[3];
      if (lhs[0] === N_ID) {
        if (op === "=")
          return envSet(env, lhs[1], evE(rhs, env));
        const cur = envGet(env, lhs[1]);
        if (op === "??=")
          return cur != null ? cur : envSet(env, lhs[1], evE(rhs, env));
        if (op === "&&=")
          return cur ? envSet(env, lhs[1], evE(rhs, env)) : cur;
        if (op === "||=")
          return cur ? cur : envSet(env, lhs[1], evE(rhs, env));
        return envSet(env, lhs[1], cmpAssign(op, cur, evE(rhs, env)));
      }
      if (lhs[0] === N_MEM) {
        const o = evE(lhs[1], env);
        if (o == null)
          throw new TypeError("Cannot set properties of null/undefined");
        const k = mKey(lhs[2], lhs[3], env);
        assertWriteProp(o, k);
        if (op === "=")
          return o[k] = evE(rhs, env);
        const cur = o[k];
        if (op === "??=")
          return cur != null ? cur : o[k] = evE(rhs, env);
        if (op === "&&=")
          return cur ? o[k] = evE(rhs, env) : cur;
        if (op === "||=")
          return cur ? cur : o[k] = evE(rhs, env);
        return o[k] = cmpAssign(op, cur, evE(rhs, env));
      }
      throw new SyntaxError("Invalid assignment target");
    }
    case N_MEM: {
      const o = evE(e[1], env);
      if (o == null)
        throw new TypeError(`Cannot read properties of ${o} (reading '${e[3] ? "computed" : e[2]}')`);
      const k = mKey(e[2], e[3], env);
      if (!canReadProp(o, k))
        return void 0;
      const v = o[k];
      return isDisallowedCallable(v) ? void 0 : v;
    }
    case N_CALL: {
      let self2 = void 0, fn;
      if (e[1][0] === N_MEM) {
        const o = evE(e[1][1], env);
        if (o == null)
          throw new TypeError(`Cannot read properties of ${o} (reading '${e[1][3] ? "computed" : e[1][2]}')`);
        const k = mKey(e[1][2], e[1][3], env);
        if (!canReadProp(o, k))
          throw new TypeError(`[NEG Security] Disallowed property: "${String(k)}"`);
        self2 = o;
        fn = o[k];
      } else
        fn = evE(e[1], env);
      const args = evArgs(e[2], env);
      assertSafeCall(fn, args);
      if (typeof fn !== "function")
        throw new TypeError(`${String(fn)} is not a function`);
      return Reflect.apply(fn, self2, args);
    }
    case N_NEW: {
      const ctor = evE(e[1], env);
      const args = evArgs(e[2], env);
      if (isDisallowedCallable(ctor))
        throw new TypeError("[NEG Security] Dynamic constructor is disallowed");
      if (typeof ctor !== "function")
        throw new TypeError(`${String(ctor)} is not a constructor`);
      return Reflect.construct(ctor, args);
    }
    case N_CHN: {
      let cur = evE(e[1], env), self2 = void 0;
      for (const [lk, val, opt] of e[2]) {
        if (opt && cur == null)
          return void 0;
        if (lk === 0 || lk === 1) {
          if (cur == null)
            throw new TypeError(`Cannot read properties of ${cur}`);
          const k = lk === 1 ? mKey(val, true, env) : val;
          if (!canReadProp(cur, k))
            return void 0;
          self2 = cur;
          cur = cur[k];
          if (isDisallowedCallable(cur))
            cur = void 0;
        } else {
          const args = evArgs(val, env);
          assertSafeCall(cur, args);
          if (typeof cur !== "function")
            throw new TypeError(`${String(cur)} is not a function`);
          cur = Reflect.apply(cur, self2, args);
          self2 = void 0;
        }
      }
      return cur;
    }
    case N_ARROW: {
      const ps = e[1], b = e[2], isAsync = Boolean(e[3]);
      if (isAsync) {
        return async (...args) => {
          const fe = mkEnv(env.s, env.t, env, void 0, true);
          for (let i = 0; i < ps.length; i++) {
            if (ps[i][0] === N_RESTPAT) {
              await bindPatA(fe, ps[i][1], args.slice(i), "let");
              break;
            }
            await bindPatA(fe, ps[i], args[i], "let");
          }
          if (b[0] === N_BLK) {
            const s = await evSA(b, fe);
            return s && s.t === 3 ? s.v : void 0;
          }
          return await evEA(b, fe);
        };
      }
      return (...args) => {
        const fe = mkEnv(env.s, env.t, env, void 0, true);
        for (let i = 0; i < ps.length; i++) {
          if (ps[i][0] === N_RESTPAT) {
            bindPat(fe, ps[i][1], args.slice(i), "let");
            break;
          }
          bindPat(fe, ps[i], args[i], "let");
        }
        if (b[0] === N_BLK) {
          const s = evS(b, fe);
          return s && s.t === 3 ? s.v : void 0;
        }
        return evE(b, fe);
      };
    }
    case N_FN: {
      const n = e[1], ps = e[2], b = e[3], isAsync = Boolean(e[4]);
      if (isAsync) {
        const fn2 = async function(...args) {
          const fe = mkEnv(env.s, this, env, void 0, true);
          if (n)
            envDecl(fe, n, fn2, "const");
          for (let i = 0; i < ps.length; i++) {
            if (ps[i][0] === N_RESTPAT) {
              await bindPatA(fe, ps[i][1], args.slice(i), "let");
              break;
            }
            await bindPatA(fe, ps[i], args[i], "let");
          }
          const s = await evSA(b, fe);
          return s && s.t === 3 ? s.v : void 0;
        };
        return fn2;
      }
      const fn = function(...args) {
        const fe = mkEnv(env.s, this, env, void 0, true);
        if (n)
          envDecl(fe, n, fn, "const");
        for (let i = 0; i < ps.length; i++) {
          if (ps[i][0] === N_RESTPAT) {
            bindPat(fe, ps[i][1], args.slice(i), "let");
            break;
          }
          bindPat(fe, ps[i], args[i], "let");
        }
        const s = evS(b, fe);
        return s && s.t === 3 ? s.v : void 0;
      };
      return fn;
    }
    case N_AWAIT:
      return evE(e[1], env);
  }
  return void 0;
}
async function bindPatA(env, p, val, kind) {
  const put = (n, v) => kind ? envDecl(env, n, v, kind) : envSet(env, n, v);
  if (p[0] === N_IDPAT) {
    put(p[1], val);
    return;
  }
  if (p[0] === N_DEFPAT) {
    await bindPatA(env, p[1], val === void 0 ? await evEA(p[2], env) : val, kind);
    return;
  }
  if (p[0] === N_RESTPAT) {
    await bindPatA(env, p[1], val, kind);
    return;
  }
  if (p[0] === N_OBJPAT) {
    if (val == null)
      throw new TypeError("Cannot destructure null/undefined");
    const o = val;
    const used = p[2] ? /* @__PURE__ */ new Set() : null;
    for (const [k, vp] of p[1]) {
      used?.add(k);
      await bindPatA(env, vp, canReadProp(o, k) ? o[k] : void 0, kind);
    }
    if (p[2]) {
      const r = {};
      for (const k of Object.keys(o))
        if (!used.has(k) && canReadProp(o, k))
          r[k] = o[k];
      put(p[2], r);
    }
    return;
  }
  const arr = Array.from(val);
  for (let i = 0; i < p[1].length; i++) {
    const el = p[1][i];
    if (!el)
      continue;
    if (el[0] === N_RESTPAT) {
      await bindPatA(env, el[1], arr.slice(i), kind);
      break;
    }
    await bindPatA(env, el, arr[i], kind);
  }
}
async function evArgsA(args, env) {
  const out = [];
  for (const a of args) {
    if (a[0] === N_SPR) {
      const it = await evEA(a[1], env);
      if (it != null && typeof it[Symbol.iterator] === "function")
        for (const x of it)
          out.push(x);
    } else
      out.push(await evEA(a, env));
  }
  return out;
}
async function mKeyA(p, c, env) {
  if (!c)
    return p;
  const k = await evEA(p, env);
  return typeof k === "symbol" ? k : String(k);
}
async function evListA(stmts, env) {
  for (const s of stmts) {
    const r = await evSA(s, env);
    if (r)
      return r;
  }
  return null;
}
async function evSA(s, env) {
  switch (s[0]) {
    case N_EMPTY:
      return null;
    case N_BLK:
      return await evListA(s[1], mkEnv(env.s, env.t, env));
    case N_ESTMT:
      await evEA(s[1], env);
      return null;
    case N_VAR:
      for (const [id, init] of s[2])
        await bindPatA(env, id, init ? await evEA(init, env) : void 0, s[1]);
      return null;
    case N_IF:
      return await evEA(s[1], env) ? await evSA(s[2], env) : s[3] ? await evSA(s[3], env) : null;
    case N_FOROF: {
      const it = await evEA(s[3], env);
      if (it == null || typeof it[Symbol.iterator] !== "function")
        throw new TypeError("Not iterable");
      let c = 0;
      for (const item of it) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const le = mkEnv(env.s, env.t, env);
        await bindPatA(le, s[2], item, s[1]);
        const r = await evSA(s[4], le);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_FORIN: {
      const o = await evEA(s[3], env);
      if (o == null)
        return null;
      let c = 0;
      for (const k in o) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const le = mkEnv(env.s, env.t, env);
        await bindPatA(le, s[2], k, s[1]);
        const r = await evSA(s[4], le);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_FOR: {
      const fe = mkEnv(env.s, env.t, env);
      if (s[1])
        s[1][0] === N_VAR ? await evSA(s[1], fe) : await evEA(s[1], fe);
      let c = 0;
      while (!s[2] || await evEA(s[2], fe)) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const r = await evSA(s[4], fe);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
        if (s[3])
          await evEA(s[3], fe);
      }
      return null;
    }
    case N_WHILE: {
      let c = 0;
      while (await evEA(s[1], env)) {
        if (++c > MAX_LOOPS)
          throw new RangeError("[NEG Loop Guard] Loop limit exceeded");
        const r = await evSA(s[2], env);
        if (r === BRK)
          break;
        if (r && r !== CONT)
          return r;
      }
      return null;
    }
    case N_TRY: {
      let sig = null;
      try {
        sig = await evSA(s[1], env);
      } catch (err) {
        if (s[3]) {
          const ce = mkEnv(env.s, env.t, env);
          if (s[2])
            await bindPatA(ce, s[2], err, "let");
          sig = await evSA(s[3], ce);
        } else {
          if (s[4])
            await evSA(s[4], env);
          throw err;
        }
      } finally {
        if (s[4]) {
          const fs = await evSA(s[4], env);
          if (fs)
            sig = fs;
        }
      }
      return sig;
    }
    case N_RET:
      return { t: 3, v: s[1] ? await evEA(s[1], env) : void 0 };
    case N_THROW:
      throw await evEA(s[1], env);
    case N_BRK:
      return BRK;
    case N_CONT:
      return CONT;
  }
  return null;
}
async function evEA(e, env) {
  switch (e[0]) {
    case N_AWAIT:
      return await evEA(e[1], env);
    case N_LIT:
    case N_REG:
    case N_ID:
    case N_THIS:
    case N_ARROW:
    case N_FN:
      return evE(e, env);
    case N_TPL: {
      let out = e[1][0];
      for (let i = 0; i < e[2].length; i++)
        out += String(await evEA(e[2][i], env)) + e[1][i + 1];
      return out;
    }
    case N_ARR: {
      const out = [];
      for (const el of e[1]) {
        if (el === null)
          out.length++;
        else if (el[0] === N_SPR) {
          const it = await evEA(el[1], env);
          if (it != null && typeof it[Symbol.iterator] === "function")
            for (const x of it)
              out.push(x);
        } else
          out.push(await evEA(el, env));
      }
      return out;
    }
    case N_OBJ: {
      const out = {};
      for (const p of e[1]) {
        if (p[0] === N_SPR) {
          const src = await evEA(p[1], env);
          if (src && typeof src === "object") {
            for (const k of Object.keys(src))
              if (!BLOCKED_WRITE.has(k))
                out[k] = src[k];
          }
        } else {
          const k = p[1] ? await evEA(p[0], env) : p[0];
          if (typeof k === "string" && BLOCKED_READ.has(k))
            continue;
          out[k] = await evEA(p[2], env);
        }
      }
      return out;
    }
    case N_SEQ: {
      let v;
      for (const x of e[1])
        v = await evEA(x, env);
      return v;
    }
    case N_UN: {
      if (e[1] === "typeof")
        return typeof await evEA(e[2], env);
      if (e[1] === "delete") {
        if (e[2][0] !== N_MEM)
          throw new TypeError("[NEG Security] delete requires an object property");
        const o = await evEA(e[2][1], env), k = await mKeyA(e[2][2], e[2][3], env);
        if (o == null)
          return true;
        assertWriteProp(o, k);
        return delete o[k];
      }
      const v = await evEA(e[2], env);
      return e[1] === "!" ? !v : e[1] === "-" ? -v : e[1] === "+" ? +v : e[1] === "~" ? ~v : void 0;
    }
    case N_UPD: {
      const d = e[1] === "++" ? 1 : -1;
      if (e[2][0] === N_ID) {
        const prev = Number(envGet(env, e[2][1])), next = prev + d;
        envSet(env, e[2][1], next);
        return e[3] ? next : prev;
      }
      if (e[2][0] === N_MEM) {
        const o = await evEA(e[2][1], env), k = await mKeyA(e[2][2], e[2][3], env);
        assertWriteProp(o, k);
        const prev = Number(o[k]), next = prev + d;
        o[k] = next;
        return e[3] ? next : prev;
      }
      throw new SyntaxError("Invalid update target");
    }
    case N_LOG: {
      const l = await evEA(e[2], env);
      if (e[1] === "&&")
        return l ? await evEA(e[3], env) : l;
      if (e[1] === "||")
        return l ? l : await evEA(e[3], env);
      return l != null ? l : await evEA(e[3], env);
    }
    case N_BIN: {
      const l = await evEA(e[2], env), r = await evEA(e[3], env);
      return evE([N_BIN, e[1], [N_LIT, l], [N_LIT, r]], env);
    }
    case N_COND:
      return await evEA(e[1], env) ? await evEA(e[2], env) : await evEA(e[3], env);
    case N_ASN: {
      const op = e[1], lhs = e[2], rhs = e[3];
      if (lhs[0] === N_ID) {
        if (op === "=")
          return envSet(env, lhs[1], await evEA(rhs, env));
        const cur = envGet(env, lhs[1]);
        if (op === "??=")
          return cur != null ? cur : envSet(env, lhs[1], await evEA(rhs, env));
        if (op === "&&=")
          return cur ? envSet(env, lhs[1], await evEA(rhs, env)) : cur;
        if (op === "||=")
          return cur ? cur : envSet(env, lhs[1], await evEA(rhs, env));
        return envSet(env, lhs[1], cmpAssign(op, cur, await evEA(rhs, env)));
      }
      if (lhs[0] === N_MEM) {
        const o = await evEA(lhs[1], env);
        if (o == null)
          throw new TypeError("Cannot set properties of null/undefined");
        const k = await mKeyA(lhs[2], lhs[3], env);
        assertWriteProp(o, k);
        if (op === "=")
          return o[k] = await evEA(rhs, env);
        const cur = o[k];
        if (op === "??=")
          return cur != null ? cur : o[k] = await evEA(rhs, env);
        if (op === "&&=")
          return cur ? o[k] = await evEA(rhs, env) : cur;
        if (op === "||=")
          return cur ? cur : o[k] = await evEA(rhs, env);
        return o[k] = cmpAssign(op, cur, await evEA(rhs, env));
      }
      throw new SyntaxError("Invalid assignment target");
    }
    case N_MEM: {
      const o = await evEA(e[1], env);
      if (o == null)
        throw new TypeError(`Cannot read properties of ${o}`);
      const k = await mKeyA(e[2], e[3], env);
      if (!canReadProp(o, k))
        return void 0;
      const v = o[k];
      return isDisallowedCallable(v) ? void 0 : v;
    }
    case N_CALL: {
      let self2 = void 0, fn;
      if (e[1][0] === N_MEM) {
        const o = await evEA(e[1][1], env);
        if (o == null)
          throw new TypeError(`Cannot read properties of ${o}`);
        const k = await mKeyA(e[1][2], e[1][3], env);
        if (!canReadProp(o, k))
          throw new TypeError(`[NEG Security] Disallowed property: "${String(k)}"`);
        self2 = o;
        fn = o[k];
      } else
        fn = await evEA(e[1], env);
      const args = await evArgsA(e[2], env);
      assertSafeCall(fn, args);
      if (typeof fn !== "function")
        throw new TypeError(`${String(fn)} is not a function`);
      return Reflect.apply(fn, self2, args);
    }
    case N_NEW: {
      const ctor = await evEA(e[1], env);
      const args = await evArgsA(e[2], env);
      if (isDisallowedCallable(ctor))
        throw new TypeError("[NEG Security] Dynamic constructor is disallowed");
      if (typeof ctor !== "function")
        throw new TypeError(`${String(ctor)} is not a constructor`);
      return Reflect.construct(ctor, args);
    }
    case N_CHN: {
      let cur = await evEA(e[1], env), self2 = void 0;
      for (const [lk, val, opt] of e[2]) {
        if (opt && cur == null)
          return void 0;
        if (lk === 0 || lk === 1) {
          if (cur == null)
            throw new TypeError(`Cannot read properties of ${cur}`);
          const k = lk === 1 ? await mKeyA(val, true, env) : val;
          if (!canReadProp(cur, k))
            return void 0;
          self2 = cur;
          cur = cur[k];
          if (isDisallowedCallable(cur))
            cur = void 0;
        } else {
          const args = await evArgsA(val, env);
          assertSafeCall(cur, args);
          if (typeof cur !== "function")
            throw new TypeError(`${String(cur)} is not a function`);
          cur = Reflect.apply(cur, self2, args);
          self2 = void 0;
        }
      }
      return cur;
    }
  }
  return void 0;
}
function executeNegProgram(program, thisValue, scope, extras) {
  const root = mkEnv(scope, thisValue, null, extras, true);
  if (program.m === 0)
    return evE(program.a, root);
  const sig = evList(program.a, root);
  return sig && sig.t === 3 ? sig.v : void 0;
}

// ux/src/engine/logic.worker.ts
var _heapView = null;
var _heapFloatBits = null;
var _heapIntView = null;
var _heapBoolView = null;
var _heapShared = false;
var compiledFnCache = /* @__PURE__ */ new Map();
var _workerF64Buf = new ArrayBuffer(8);
var _workerF64View = new Float64Array(_workerF64Buf);
var _workerI64View = new BigInt64Array(_workerF64Buf);
var _WORKER_ATOMIC_F64 = typeof Atomics !== "undefined" && typeof BigInt64Array !== "undefined";
function readSharedFloat(index) {
  if (!_heapView || index < 0 || index >= _heapView.length)
    return void 0;
  if (_heapShared && _heapFloatBits && _WORKER_ATOMIC_F64) {
    _workerI64View[0] = Atomics.load(_heapFloatBits, index);
    return _workerF64View[0];
  }
  return _heapView[index];
}
function writeSharedFloat(index, value) {
  if (!_heapView || index < 0 || index >= _heapView.length)
    return false;
  if (_heapShared && _heapFloatBits && _WORKER_ATOMIC_F64) {
    _workerF64View[0] = value;
    Atomics.store(_heapFloatBits, index, _workerI64View[0]);
  } else {
    _heapView[index] = value;
  }
  return true;
}
var WORKER_SAFE_GLOBALS = {
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  Date,
  RegExp,
  JSON,
  Map,
  Set,
  Error,
  TypeError,
  RangeError,
  Float64Array,
  BigInt64Array: typeof BigInt64Array !== "undefined" ? BigInt64Array : void 0,
  Int32Array,
  Uint8Array,
  Atomics: typeof Atomics !== "undefined" ? Atomics : void 0,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  Infinity: Infinity,
  NaN: NaN,
  undefined: void 0
};
function describeWorkerFnError(err) {
  if (err instanceof ReferenceError) {
    return `${err.message} \u2014 runInWorker() cannot see variables closed over from the caller's scope; pass them explicitly via the "args" parameter instead.`;
  }
  return err instanceof Error ? err.message : String(err);
}
function handleWorkerMessage(e) {
  const { type, payload, id, taskName, fn, args } = e.data || {};
  switch (type) {
    case "INIT_HEAP":
      if (payload instanceof SharedArrayBuffer || payload instanceof ArrayBuffer) {
        const slotCount = Math.floor(payload.byteLength / 16);
        if (slotCount > 0) {
          _heapShared = typeof SharedArrayBuffer !== "undefined" && payload instanceof SharedArrayBuffer;
          _heapView = new Float64Array(payload, 0, slotCount);
          _heapFloatBits = _heapShared && _WORKER_ATOMIC_F64 ? new BigInt64Array(payload, 0, slotCount) : null;
          _heapIntView = new Int32Array(payload, slotCount * 8, slotCount);
          _heapBoolView = new Uint8Array(payload, slotCount * 12, slotCount);
          postLog("Heap initialized in worker");
        }
      }
      break;
    case "EXECUTE":
      try {
        const result = executeTask(taskName, payload);
        self.postMessage({ type: "RESULT", id, payload: result });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        self.postMessage({ type: "ERROR", id, error: message });
      }
      break;
    case "EXECUTE_FN":
      (async () => {
        try {
          if (typeof fn !== "string" || !fn.trim()) {
            throw new TypeError("Invalid worker function source");
          }
          let program = compiledFnCache.get(fn);
          if (!program) {
            program = parseNegProgram(fn);
            if (compiledFnCache.size > 256) {
              const firstKey = compiledFnCache.keys().next().value;
              if (firstKey !== void 0)
                compiledFnCache.delete(firstKey);
            }
            compiledFnCache.set(fn, program);
          }
          const workerScope = _heapView ? {
            ...WORKER_SAFE_GLOBALS,
            __heap: _heapView,
            __heapFloatBits: _heapFloatBits,
            __heapInt: _heapIntView,
            __heapBool: _heapBoolView,
            __readFloat: readSharedFloat,
            __writeFloat: writeSharedFloat
          } : WORKER_SAFE_GLOBALS;
          const evaluated = executeNegProgram(program, void 0, workerScope);
          if (typeof evaluated !== "function") {
            throw new TypeError("Worker EXECUTE_FN payload must evaluate to a function");
          }
          const callArgs = Array.isArray(args) ? args : [];
          const result = await evaluated(...callArgs);
          self.postMessage({ type: "RESULT", id, payload: result });
        } catch (err) {
          const message = describeWorkerFnError(err);
          self.postMessage({ type: "ERROR", id, error: message });
        }
      })();
      break;
  }
}
var isWorkerScope = typeof globalThis.WorkerGlobalScope !== "undefined" && typeof document === "undefined";
if (isWorkerScope) {
  self.onmessage = handleWorkerMessage;
}
function postLog(...args) {
  if (isWorkerScope) {
    self.postMessage({ type: "LOG", payload: args });
  }
}
var tasks = {
  "READ_HEAP": (data) => {
    const { index } = data || {};
    if (typeof index !== "number")
      return void 0;
    return readSharedFloat(index);
  },
  "WRITE_HEAP": (data) => {
    const { index, value } = data || {};
    if (typeof index !== "number" || typeof value !== "number")
      return false;
    return writeSharedFloat(index, value);
  },
  "READ_INT": (data) => {
    const { index } = data || {};
    if (!_heapIntView || typeof index !== "number" || index < 0 || index >= _heapIntView.length) {
      return void 0;
    }
    return _heapShared && typeof Atomics !== "undefined" ? Atomics.load(_heapIntView, index) : _heapIntView[index];
  },
  "WRITE_INT": (data) => {
    const { index, value } = data || {};
    if (!_heapIntView || typeof index !== "number" || index < 0 || index >= _heapIntView.length) {
      return false;
    }
    if (_heapShared && typeof Atomics !== "undefined") {
      Atomics.store(_heapIntView, index, value | 0);
    } else {
      _heapIntView[index] = value | 0;
    }
    return true;
  },
  "READ_BOOL": (data) => {
    const { index } = data || {};
    if (!_heapBoolView || typeof index !== "number" || index < 0 || index >= _heapBoolView.length) {
      return void 0;
    }
    const raw = _heapShared && typeof Atomics !== "undefined" ? Atomics.load(_heapBoolView, index) : _heapBoolView[index];
    return raw === 1;
  },
  "WRITE_BOOL": (data) => {
    const { index, value } = data || {};
    if (!_heapBoolView || typeof index !== "number" || index < 0 || index >= _heapBoolView.length) {
      return false;
    }
    const bit = value ? 1 : 0;
    if (_heapShared && typeof Atomics !== "undefined") {
      Atomics.store(_heapBoolView, index, bit);
    } else {
      _heapBoolView[index] = bit;
    }
    return true;
  },
  "PREDICT_TRAJECTORY": (data) => {
    const { history, candidates } = data;
    if (!history || history.length < 3)
      return { matchedIds: [] };
    const p0 = history[history.length - 3];
    const p2 = history[history.length - 1];
    const dt = (p2.t - p0.t) / 1e3;
    if (dt <= 0)
      return { matchedIds: [] };
    const vx = (p2.x - p0.x) / dt;
    const vy = (p2.y - p0.y) / dt;
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (speed < 50)
      return { matchedIds: [], speed };
    const timeHorizon = 0.15;
    const projX = p2.x + vx * timeHorizon;
    const projY = p2.y + vy * timeHorizon;
    const minX = Math.min(p2.x, projX) - 20;
    const minY = Math.min(p2.y, projY) - 20;
    const maxX = Math.max(p2.x, projX) + 20;
    const maxY = Math.max(p2.y, projY) + 20;
    const matchedIds = [];
    let minD = Infinity;
    let snappedId = void 0;
    let snappedCx = 0;
    let snappedCy = 0;
    const len = candidates ? candidates.length : 0;
    for (let i = 0; i < len; i++) {
      const c = candidates[i];
      const cx = c.left + c.width / 2;
      const cy = c.top + c.height / 2;
      if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) {
        matchedIds.push(c.id);
        const d = Math.hypot(cx - projX, cy - projY);
        if (d < minD) {
          minD = d;
          snappedId = c.id;
          snappedCx = cx;
          snappedCy = cy;
        }
      }
    }
    return {
      matchedIds,
      snappedId,
      snappedTarget: snappedId ? { cx: snappedCx, cy: snappedCy } : void 0,
      speed,
      vx,
      vy,
      projX,
      projY
    };
  }
};
function executeTask(taskName, data) {
  if (taskName in tasks) {
    return tasks[taskName](data);
  }
  throw new Error(`Unknown task: ${taskName}`);
}
postLog("Worker ready");
export {
  handleWorkerMessage
};
