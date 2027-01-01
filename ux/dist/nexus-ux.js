(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // ux/src/engine/consts.ts
  var ROOT_SELECTOR, STATE, ATTRIBUTE_PREFIX, CUSTOM_EVENT_PREFIX, DATA_PRESERVE_ATTR, NEG_TOKENS, MODIFIER_DELIMITER, DATA_STACK_KEY, LOCAL_SCOPES_KEY, COMPONENT_CONTEXT_KEY, CLEANUP_FUNCTIONS_KEY, EFFECT_RUNNERS_KEY, RUN_EFFECT_RUNNERS_KEY, MARKER_KEY, IS_TEMPLATE_KEY, HYDRATING_KEY, TIMER_MAP_KEY, DEFAULT_DEBOUNCE_TIME, DEFAULT_THROTTLE_TIME;
  var init_consts = __esm({
    "ux/src/engine/consts.ts"() {
      ROOT_SELECTOR = "[data-init], [data-ux-init], [data-signal], [data-router], [data-import], [data-stylesheet], [data-ux-theme], body";
      STATE = "nexus";
      ATTRIBUTE_PREFIX = "data-";
      CUSTOM_EVENT_PREFIX = "ux-";
      DATA_PRESERVE_ATTR = "data-preserve";
      NEG_TOKENS = {
        INTENT: "-",
        PATH: ".",
        GLOBAL: "#",
        MODIFIER: "_",
        LOGIC: "$",
        RULE: "@",
        CONTEXT: "&",
        OVERRIDE: "!",
        PSEUDO: "::",
        GRID: "||"
      };
      MODIFIER_DELIMITER = NEG_TOKENS.MODIFIER;
      DATA_STACK_KEY = Symbol.for("__data_stack__");
      LOCAL_SCOPES_KEY = Symbol.for("__local_scopes__");
      COMPONENT_CONTEXT_KEY = Symbol.for("__component_context__");
      CLEANUP_FUNCTIONS_KEY = Symbol.for("__cleanup_functions__");
      EFFECT_RUNNERS_KEY = Symbol.for("__effect_runners__");
      RUN_EFFECT_RUNNERS_KEY = Symbol.for("__run_effect_runners__");
      MARKER_KEY = Symbol.for("__nexus_marker__");
      IS_TEMPLATE_KEY = Symbol.for("__nexus_is_template__");
      HYDRATING_KEY = Symbol.for("__nexus_hydrating__");
      TIMER_MAP_KEY = Symbol.for("__nexus_timer_map__");
      DEFAULT_DEBOUNCE_TIME = 250;
      DEFAULT_THROTTLE_TIME = 250;
    }
  });

  // ux/src/engine/negAst.ts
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
        let self = void 0, fn;
        if (e[1][0] === N_MEM) {
          const o = evE(e[1][1], env);
          if (o == null)
            throw new TypeError(`Cannot read properties of ${o} (reading '${e[1][3] ? "computed" : e[1][2]}')`);
          const k = mKey(e[1][2], e[1][3], env);
          if (!canReadProp(o, k))
            throw new TypeError(`[NEG Security] Disallowed property: "${String(k)}"`);
          self = o;
          fn = o[k];
        } else
          fn = evE(e[1], env);
        const args = evArgs(e[2], env);
        assertSafeCall(fn, args);
        if (typeof fn !== "function")
          throw new TypeError(`${String(fn)} is not a function`);
        return Reflect.apply(fn, self, args);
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
        let cur = evE(e[1], env), self = void 0;
        for (const [lk, val, opt] of e[2]) {
          if (opt && cur == null)
            return void 0;
          if (lk === 0 || lk === 1) {
            if (cur == null)
              throw new TypeError(`Cannot read properties of ${cur}`);
            const k = lk === 1 ? mKey(val, true, env) : val;
            if (!canReadProp(cur, k))
              return void 0;
            self = cur;
            cur = cur[k];
            if (isDisallowedCallable(cur))
              cur = void 0;
          } else {
            const args = evArgs(val, env);
            assertSafeCall(cur, args);
            if (typeof cur !== "function")
              throw new TypeError(`${String(cur)} is not a function`);
            cur = Reflect.apply(cur, self, args);
            self = void 0;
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
        let self = void 0, fn;
        if (e[1][0] === N_MEM) {
          const o = await evEA(e[1][1], env);
          if (o == null)
            throw new TypeError(`Cannot read properties of ${o}`);
          const k = await mKeyA(e[1][2], e[1][3], env);
          if (!canReadProp(o, k))
            throw new TypeError(`[NEG Security] Disallowed property: "${String(k)}"`);
          self = o;
          fn = o[k];
        } else
          fn = await evEA(e[1], env);
        const args = await evArgsA(e[2], env);
        assertSafeCall(fn, args);
        if (typeof fn !== "function")
          throw new TypeError(`${String(fn)} is not a function`);
        return Reflect.apply(fn, self, args);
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
        let cur = await evEA(e[1], env), self = void 0;
        for (const [lk, val, opt] of e[2]) {
          if (opt && cur == null)
            return void 0;
          if (lk === 0 || lk === 1) {
            if (cur == null)
              throw new TypeError(`Cannot read properties of ${cur}`);
            const k = lk === 1 ? await mKeyA(val, true, env) : val;
            if (!canReadProp(cur, k))
              return void 0;
            self = cur;
            cur = cur[k];
            if (isDisallowedCallable(cur))
              cur = void 0;
          } else {
            const args = await evArgsA(val, env);
            assertSafeCall(cur, args);
            if (typeof cur !== "function")
              throw new TypeError(`${String(cur)} is not a function`);
            cur = Reflect.apply(cur, self, args);
            self = void 0;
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
  var AsyncFnCtor, GenFnCtor, AsyncGenFnCtor, DISALLOWED_IDS, BLOCKED_READ, BLOCKED_WRITE, T_EOF, T_ID, T_NUM, T_STR, T_REG, T_TPL0, T_TPLH, T_TPLM, T_TPLT, T_P, N_IDPAT, N_DEFPAT, N_RESTPAT, N_OBJPAT, N_ARRPAT, N_BLK, N_EMPTY, N_ESTMT, N_VAR, N_IF, N_FOROF, N_FORIN, N_FOR, N_WHILE, N_TRY, N_RET, N_THROW, N_BRK, N_CONT, N_LIT, N_REG, N_ID, N_THIS, N_TPL, N_ARR, N_OBJ, N_SEQ, N_UN, N_UPD, N_BIN, N_LOG, N_COND, N_ASN, N_MEM, N_CALL, N_NEW, N_CHN, N_ARROW, N_FN, N_SPR, N_AWAIT, REGEX_PREV_KW, MULTI_PUNCTS, BIN_PREC, ASSIGN_OPS, ESC_MAP, BRK, CONT, MAX_LOOPS;
  var init_negAst = __esm({
    "ux/src/engine/negAst.ts"() {
      AsyncFnCtor = Object.getPrototypeOf(async function() {
      }).constructor;
      GenFnCtor = Object.getPrototypeOf(function* () {
      }).constructor;
      AsyncGenFnCtor = Object.getPrototypeOf(async function* () {
      }).constructor;
      DISALLOWED_IDS = /* @__PURE__ */ new Set([
        "eval",
        "Function",
        "AsyncFunction",
        "GeneratorFunction",
        "AsyncGeneratorFunction"
      ]);
      BLOCKED_READ = /* @__PURE__ */ new Set(["__proto__"]);
      BLOCKED_WRITE = /* @__PURE__ */ new Set(["__proto__", "prototype", "constructor"]);
      T_EOF = 0;
      T_ID = 1;
      T_NUM = 2;
      T_STR = 3;
      T_REG = 4;
      T_TPL0 = 5;
      T_TPLH = 6;
      T_TPLM = 7;
      T_TPLT = 8;
      T_P = 9;
      N_IDPAT = 0;
      N_DEFPAT = 1;
      N_RESTPAT = 2;
      N_OBJPAT = 3;
      N_ARRPAT = 4;
      N_BLK = 5;
      N_EMPTY = 6;
      N_ESTMT = 7;
      N_VAR = 8;
      N_IF = 9;
      N_FOROF = 10;
      N_FORIN = 11;
      N_FOR = 12;
      N_WHILE = 13;
      N_TRY = 14;
      N_RET = 15;
      N_THROW = 16;
      N_BRK = 17;
      N_CONT = 18;
      N_LIT = 19;
      N_REG = 20;
      N_ID = 21;
      N_THIS = 22;
      N_TPL = 23;
      N_ARR = 24;
      N_OBJ = 25;
      N_SEQ = 26;
      N_UN = 27;
      N_UPD = 28;
      N_BIN = 29;
      N_LOG = 30;
      N_COND = 31;
      N_ASN = 32;
      N_MEM = 33;
      N_CALL = 34;
      N_NEW = 35;
      N_CHN = 36;
      N_ARROW = 37;
      N_FN = 38;
      N_SPR = 39;
      N_AWAIT = 40;
      REGEX_PREV_KW = /* @__PURE__ */ new Set([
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
      MULTI_PUNCTS = [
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
      BIN_PREC = {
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
      ASSIGN_OPS = /* @__PURE__ */ new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "??=", "&&=", "||="]);
      ESC_MAP = {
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
      BRK = { t: 1 };
      CONT = { t: 2 };
      MAX_LOOPS = 1e5;
    }
  });

  // ux/src/engine/mcp.ts
  var mcp_exports = {};
  __export(mcp_exports, {
    MCPClient: () => MCPClient
  });
  var MCPClient;
  var init_mcp = __esm({
    "ux/src/engine/mcp.ts"() {
      init_debug();
      MCPClient = class {
        url;
        eventSource = null;
        requestId = 0;
        pendingRequests = /* @__PURE__ */ new Map();
        onConnectCallback;
        notificationListeners = /* @__PURE__ */ new Set();
        disconnected = false;
        reconnectAttempts = 0;
        reconnectTimer = null;
        requestTimeoutMs;
        constructor(serverUrl, options) {
          this.url = serverUrl;
          this.requestTimeoutMs = options?.requestTimeoutMs ?? 3e4;
        }
        get isConnected() {
          return this.eventSource !== null && this.eventSource.readyState === 1;
        }
        /**
         * Connect to the MCP server via SSE.
         */
        connect() {
          this.disconnected = false;
          return new Promise((resolve, reject) => {
            let settled = false;
            try {
              this.eventSource?.close();
              this.eventSource = new EventSource(this.url);
              this.eventSource.onopen = () => {
                this.reconnectAttempts = 0;
                if (this.onConnectCallback)
                  this.onConnectCallback();
                if (!settled) {
                  settled = true;
                  resolve();
                }
              };
              this.eventSource.onerror = (err) => {
                if (!settled) {
                  settled = true;
                  reportError(new Error(`MCP Connection failed: ${this.url}`));
                  reject(err);
                }
                if (!this.disconnected && this.reconnectAttempts < 5) {
                  const delay = Math.min(1e3 * 2 ** this.reconnectAttempts++, 16e3);
                  if (this.reconnectTimer)
                    clearTimeout(this.reconnectTimer);
                  this.reconnectTimer = setTimeout(() => {
                    if (!this.disconnected)
                      this.connect().catch(() => {
                      });
                  }, delay);
                }
              };
              this.eventSource.onmessage = (event) => {
                try {
                  const payload = JSON.parse(event.data);
                  this.handleIncoming(payload);
                } catch (_e) {
                  reportError(new Error(`MCP Malformed JSON: ${event.data}`));
                }
              };
            } catch (e) {
              if (!settled) {
                settled = true;
                reject(e);
              }
            }
          });
        }
        /**
         * Send a JSON-RPC 2.0 request to the MCP server via POST.
         * Supports both immediate HTTP JSON-RPC responses and async SSE-delivered responses.
         */
        sendRequest(method, params = {}) {
          const id = ++this.requestId;
          const body = JSON.stringify({
            jsonrpc: "2.0",
            id,
            method,
            params
          });
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              if (this.pendingRequests.delete(id)) {
                reject(new Error(`MCP request "${method}" timed out after ${this.requestTimeoutMs}ms`));
              }
            }, this.requestTimeoutMs);
            this.pendingRequests.set(id, {
              resolve: (res) => resolve(res),
              reject,
              timer
            });
            fetch(this.url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body
            }).then(async (resp) => {
              if (!resp.ok) {
                const entry = this.pendingRequests.get(id);
                if (entry) {
                  clearTimeout(entry.timer);
                  this.pendingRequests.delete(id);
                  entry.reject(new Error(`MCP HTTP ${resp.status} for "${method}"`));
                }
                return;
              }
              const contentType = resp.headers?.get?.("content-type") || "";
              if (contentType.includes("application/json")) {
                try {
                  const json = await resp.json();
                  if (json && typeof json === "object" && "id" in json) {
                    this.handleIncoming(json);
                  }
                } catch {
                }
              }
            }).catch((err) => {
              const entry = this.pendingRequests.get(id);
              if (entry) {
                clearTimeout(entry.timer);
                this.pendingRequests.delete(id);
                entry.reject(err instanceof Error ? err : new Error(String(err)));
              }
            });
          });
        }
        /**
         * Handle incoming JSON-RPC messages (Responses or Notifications).
         */
        handleIncoming(payload) {
          if (payload.id !== void 0) {
            const entry = this.pendingRequests.get(payload.id);
            if (entry) {
              clearTimeout(entry.timer);
              this.pendingRequests.delete(payload.id);
              if (payload.error) {
                const msg = typeof payload.error === "object" && payload.error && "message" in payload.error ? String(payload.error.message) : String(payload.error);
                entry.reject(new Error(msg));
              } else {
                entry.resolve(payload.result);
              }
            }
          } else if (payload.method) {
            for (const listener of this.notificationListeners) {
              try {
                listener(payload.method, payload.params);
              } catch {
              }
            }
          }
        }
        onConnect(cb) {
          this.onConnectCallback = cb;
        }
        onNotification(topicOrCb, maybeCb) {
          const wrapped = typeof topicOrCb === "string" && typeof maybeCb === "function" ? (event, data) => {
            if (event === topicOrCb)
              maybeCb(data);
          } : topicOrCb;
          this.notificationListeners.add(wrapped);
          return () => {
            this.notificationListeners.delete(wrapped);
          };
        }
        disconnect() {
          this.disconnected = true;
          if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
          }
          this.eventSource?.close();
          this.eventSource = null;
          for (const [id, entry] of this.pendingRequests.entries()) {
            clearTimeout(entry.timer);
            entry.reject(new Error("MCP client disconnected"));
            this.pendingRequests.delete(id);
          }
        }
      };
    }
  });

  // ux/src/engine/debug.ts
  function reportError(error, element, expression) {
    const errorMessage = `[UX Error] ${error.message}`;
    console.error(errorMessage, { element, expression, originalError: error });
    const uxGlobal = globalThis.UX || globalThis.Nexus;
    const coordinator = uxGlobal?.coordinator;
    const runtime = uxGlobal?.runtime || coordinator?.runtimeContext;
    if (runtime?.mcp && runtime.isDevMode) {
      runtime.mcp.sendRequest("sampling/createMessage", {
        messages: [{
          role: "user",
          content: {
            type: "text",
            text: `Diagnose and suggest a fix for this Nexus-UX engine error:
Message: ${error.message}
Expression: ${expression || "N/A"}
Element: ${element?.outerHTML?.substring(0, 500) || "N/A"}
Stack: ${error.stack}`
          }
        }]
      }).then((res) => {
        const content = res?.content;
        const suggestion = content?.text || (Array.isArray(content) ? content[0]?.text : void 0);
        if (suggestion) {
          console.info(`[Nexus AI Diagnosis] \u2728 Suggested Fix:
${suggestion}`);
        }
      }).catch(() => {
      });
    }
    if (typeof CustomEvent !== "undefined") {
      const errorEvent = new CustomEvent(`${CUSTOM_EVENT_PREFIX}error`, {
        bubbles: true,
        cancelable: false,
        detail: {
          message: errorMessage,
          element,
          expression,
          originalError: error
        }
      });
      element?.dispatchEvent(errorEvent) || typeof document !== "undefined" && document.dispatchEvent(errorEvent);
    }
  }
  function initError(moduleName, message, element, expression) {
    const error = new UXError(`Initialization failed for ${moduleName}: ${message}`, element, expression);
    reportError(error, element, expression);
  }
  function syntaxError(directiveName, attributeValue, message, element) {
    const error = new UXError(
      `Syntax error in ${ATTRIBUTE_PREFIX}${directiveName}="${attributeValue}": ${message}`,
      element,
      attributeValue
    );
    reportError(error, element, attributeValue);
  }
  function evaluationError(expression, originalError, element) {
    const error = new UXError(
      `Expression evaluation failed: ${originalError.message}`,
      element,
      expression
    );
    error.stack = originalError.stack;
    reportError(error, element, expression);
  }
  function handleDebugAttributeChange(target, runtimeContext) {
    const debugValue = target.getAttribute("data-debug");
    runtimeContext.isDevMode = debugValue !== null;
    if (debugValue && debugValue.trim().startsWith("{")) {
      try {
        const config = executeNegProgram(parseNegProgram(debugValue), void 0, {});
        if (config && typeof config === "object" && config.mcp && !runtimeContext.mcp) {
          Promise.resolve().then(() => (init_mcp(), mcp_exports)).then(({ MCPClient: MCPClient2 }) => {
            runtimeContext.mcp = new MCPClient2(config.mcp);
            runtimeContext.mcp.connect().catch(() => {
              console.warn(`[UX Debug] MCP connection failed: ${config.mcp}`);
            });
          });
        }
      } catch {
      }
    }
  }
  function initSanitizingEngine(runtimeContext) {
    if (typeof document === "undefined" || !document.documentElement)
      return;
    try {
      if (document.documentElement.hasAttribute("data-debug")) {
        handleDebugAttributeChange(document.documentElement, runtimeContext);
      }
    } catch (e) {
      console.error("[UX Sanitizer] Failed to initialize:", e);
    }
  }
  var errMsg, toError, UXError, logger;
  var init_debug = __esm({
    "ux/src/engine/debug.ts"() {
      init_consts();
      init_negAst();
      errMsg = (e) => e instanceof Error ? e.message : String(e);
      toError = (e) => e instanceof Error ? e : new Error(String(e));
      UXError = class _UXError extends Error {
        constructor(message, element, expression) {
          super(message);
          this.element = element;
          this.expression = expression;
          this.name = "UXError";
          Object.setPrototypeOf(this, _UXError.prototype);
        }
      };
      logger = {
        log: (context, ...args) => {
          if (context.isDevMode)
            /* @__PURE__ */ console.log(`[UX]`, ...args);
        },
        warn: (context, ...args) => {
          if (context.isDevMode)
            console.warn(`[UX]`, ...args);
        },
        info: (context, ...args) => {
          if (context.isDevMode)
            console.info(`[UX]`, ...args);
        },
        debug: (context, ...args) => {
          if (context.isDevMode)
            /* @__PURE__ */ console.debug(`[UX Debug]`, ...args);
        },
        error: (_context, ...args) => {
          console.error(`[UX Error]`, ...args);
        }
      };
    }
  });

  // ux/src/engine/modules.ts
  init_consts();

  // ux/src/engine/reactivity.ts
  init_consts();
  init_debug();

  // ux/src/engine/scheduler.ts
  var PRIORITY_RANK = {
    "user-blocking": 3,
    "user-visible": 2,
    "background": 1
  };
  var MAX_CONSECUTIVE_INTERACTIVE = 8;
  var MAX_CONSECUTIVE_VISIBLE = 16;
  var MAX_LONG_JOB_RECORDS = 20;
  var currentEvalFrame = 0;
  function getEvalFrame() {
    return currentEvalFrame;
  }
  function advanceEvalFrame() {
    return ++currentEvalFrame;
  }
  var yieldChannel = null;
  var yieldCallbacks = [];
  function yieldToMain(priority = "user-visible") {
    if (priority === "background") {
      return new Promise((resolve) => setTimeout(resolve, 0));
    }
    const nativeScheduler = globalThis.scheduler;
    if (nativeScheduler && typeof nativeScheduler.yield === "function") {
      return nativeScheduler.yield();
    }
    if (typeof MessageChannel !== "undefined" && typeof globalThis.Deno === "undefined") {
      if (!yieldChannel) {
        yieldChannel = new MessageChannel();
        yieldChannel.port1.onmessage = () => {
          const cbs = yieldCallbacks.splice(0, yieldCallbacks.length);
          for (let i = 0; i < cbs.length; i++)
            cbs[i]();
        };
      }
      return new Promise((resolve) => {
        yieldCallbacks.push(resolve);
        yieldChannel.port2.postMessage(null);
      });
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  var Scheduler = class _Scheduler {
    queues = {
      "user-blocking": /* @__PURE__ */ new Set(),
      "user-visible": /* @__PURE__ */ new Set(),
      "background": /* @__PURE__ */ new Set()
    };
    queuedPriority = /* @__PURE__ */ new Map();
    queuedDomain = /* @__PURE__ */ new Map();
    domainCache = /* @__PURE__ */ new WeakMap();
    flushScheduled = false;
    isFlushing = false;
    nextTickScheduled = false;
    nextTickQueue = [];
    activePriority = "user-visible";
    sliceBudgetMs = 8;
    consecutiveInteractive = 0;
    consecutiveVisible = 0;
    metrics = {
      totalJobsRun: 0,
      totalFlushes: 0,
      totalYields: 0,
      maxJobDurationMs: 0,
      maxFlushDurationMs: 0,
      longJobs: []
    };
    /**
     * Returns the currently active priority context (defaults to 'user-visible').
     */
    getCurrentPriority() {
      return this.activePriority;
    }
    /**
     * Runs `fn` synchronously under the given priority context.
     * Restores the previous priority even if `fn` throws.
     * Note: synchronous propagation only; use `bindPriority()` across async boundaries.
     */
    runWithPriority(priority, fn) {
      const prev = this.activePriority;
      this.activePriority = priority;
      try {
        return fn();
      } finally {
        this.activePriority = prev;
      }
    }
    /**
     * Explicitly binds a callback to execute under `priority` (e.g. after `await`).
     */
    bindPriority(priority, fn) {
      return (...args) => this.runWithPriority(priority, () => fn(...args));
    }
    /**
     * Cooperative yield helper exposed on the scheduler singleton.
     */
    yieldToMain(priority = "user-visible") {
      return yieldToMain(priority);
    }
    /**
     * Adjusts the cooperative frame slice target in milliseconds (default 8 ms).
     */
    setSliceBudgetMs(ms) {
      if (Number.isFinite(ms) && ms > 0) {
        this.sliceBudgetMs = ms;
      }
    }
    getSliceBudgetMs() {
      return this.sliceBudgetMs;
    }
    /**
     * Returns a snapshot of scheduler telemetry, including individual long jobs.
     */
    getMetrics() {
      return {
        ...this.metrics,
        longJobs: [...this.metrics.longJobs]
      };
    }
    resetMetrics() {
      this.metrics = {
        totalJobsRun: 0,
        totalFlushes: 0,
        totalYields: 0,
        maxJobDurationMs: 0,
        maxFlushDurationMs: 0,
        longJobs: []
      };
    }
    /**
     * Resolve an element or context to its semantic ownership domain key.
     * Memoized per evaluation frame so repeated bursts avoid redundant closest() walks
     * while DOM moves (which advance the eval frame) never use stale domains.
     */
    resolveDomain(target) {
      if (typeof target === "string")
        return target;
      if (target && typeof target.closest === "function") {
        const el = target;
        const frame = currentEvalFrame;
        const cached = this.domainCache.get(el);
        if (cached && cached.frame === frame) {
          return cached.domain;
        }
        let domain;
        if (el.closest("aside, .dashboard-sidebar"))
          domain = "sidebar";
        else if (el.closest('tab-content, [role="tabpanel"], .tab-content'))
          domain = "tab-content";
        else if (el.closest("header, .navbar"))
          domain = "header";
        else
          domain = el.tagName.toLowerCase();
        this.domainCache.set(el, { frame, domain });
        return domain;
      }
      return "default";
    }
    /**
     * Enqueue a job with O(1) deduplication and highest-priority coalescing.
     * Preserves FIFO insertion order within each lane.
     */
    enqueueEvaluate(job, domainTarget, priority) {
      const effectivePriority = priority ?? this.activePriority;
      const domain = this.resolveDomain(domainTarget);
      const existingPriority = this.queuedPriority.get(job);
      if (existingPriority !== void 0) {
        if (PRIORITY_RANK[effectivePriority] > PRIORITY_RANK[existingPriority]) {
          this.queues[existingPriority].delete(job);
          this.queues[effectivePriority].add(job);
          this.queuedPriority.set(job, effectivePriority);
          this.queuedDomain.set(job, domain);
        }
      } else {
        this.queues[effectivePriority].add(job);
        this.queuedPriority.set(job, effectivePriority);
        this.queuedDomain.set(job, domain);
      }
      if (!this.flushScheduled && !this.isFlushing) {
        this.flushScheduled = true;
        queueMicrotask(() => this.flush());
      }
    }
    nextTick(job) {
      this.nextTickQueue.push(job);
      if (!this.nextTickScheduled) {
        this.nextTickScheduled = true;
        queueMicrotask(() => this.flushNextTick());
      }
    }
    hasPendingJobs() {
      return this.queues["user-blocking"].size > 0 || this.queues["user-visible"].size > 0 || this.queues["background"].size > 0;
    }
    /**
     * Selects the next lane with interactive precedence and bounded anti-starvation fairness.
     */
    pickNextLane() {
      const hasBlocking = this.queues["user-blocking"].size > 0;
      const hasVisible = this.queues["user-visible"].size > 0;
      const hasBackground = this.queues["background"].size > 0;
      if (!hasBlocking && !hasVisible && !hasBackground)
        return null;
      if (hasBlocking) {
        if (this.consecutiveInteractive >= MAX_CONSECUTIVE_INTERACTIVE && (hasVisible || hasBackground)) {
          this.consecutiveInteractive = 0;
          if (hasVisible) {
            this.consecutiveVisible++;
            return "user-visible";
          }
          this.consecutiveVisible = 0;
          return "background";
        }
        this.consecutiveInteractive++;
        return "user-blocking";
      }
      this.consecutiveInteractive = 0;
      if (hasVisible) {
        if (this.consecutiveVisible >= MAX_CONSECUTIVE_VISIBLE && hasBackground) {
          this.consecutiveVisible = 0;
          return "background";
        }
        this.consecutiveVisible++;
        return "user-visible";
      }
      this.consecutiveVisible = 0;
      return "background";
    }
    shiftFromLane(lane) {
      const queue = this.queues[lane];
      const iter = queue.values().next();
      if (iter.done)
        return null;
      const job = iter.value;
      queue.delete(job);
      this.queuedPriority.delete(job);
      const domain = this.queuedDomain.get(job) ?? "default";
      this.queuedDomain.delete(job);
      return { job, domain };
    }
    drainRunCounts = /* @__PURE__ */ new Map();
    static MAX_RUNS_PER_DRAIN = 100;
    /**
     * Drain queued jobs by priority lane with cooperative time-slicing.
     * Fast batches complete in one microtask; heavy batches yield to the browser
     * once the slice budget is exceeded so input and paint stay responsive.
     */
    flush() {
      this.flushScheduled = false;
      if (this.isFlushing || !this.hasPendingJobs())
        return;
      this.isFlushing = true;
      this.metrics.totalFlushes++;
      advanceEvalFrame();
      const sliceStart = performance.now();
      try {
        while (true) {
          const lane = this.pickNextLane();
          if (!lane)
            break;
          const entry = this.shiftFromLane(lane);
          if (!entry)
            continue;
          const runs = (this.drainRunCounts.get(entry.job) ?? 0) + 1;
          this.drainRunCounts.set(entry.job, runs);
          if (runs > _Scheduler.MAX_RUNS_PER_DRAIN) {
            if (runs === _Scheduler.MAX_RUNS_PER_DRAIN + 1) {
              console.error(
                `[Nexus Scheduler] Runaway reactive cycle detected in domain '${entry.domain}' (${lane}) after ${_Scheduler.MAX_RUNS_PER_DRAIN} runs \u2014 breaking loop.`
              );
            }
            continue;
          }
          const jobStart = performance.now();
          try {
            this.runWithPriority(lane, entry.job);
          } catch (err) {
            console.error(`[Nexus Scheduler] Error in domain '${entry.domain}' (${lane}):`, err);
          }
          const jobDuration = performance.now() - jobStart;
          this.metrics.totalJobsRun++;
          if (jobDuration > this.metrics.maxJobDurationMs) {
            this.metrics.maxJobDurationMs = jobDuration;
          }
          if (jobDuration > this.sliceBudgetMs) {
            if (this.metrics.longJobs.length >= MAX_LONG_JOB_RECORDS) {
              this.metrics.longJobs.shift();
            }
            this.metrics.longJobs.push({
              domain: entry.domain,
              priority: lane,
              durationMs: jobDuration,
              timestamp: jobStart
            });
          }
          if (this.hasPendingJobs()) {
            const elapsed = performance.now() - sliceStart;
            const nextIsBlocking = this.queues["user-blocking"].size > 0;
            const nextIsVisible = this.queues["user-visible"].size > 0;
            const effectiveBudget = nextIsBlocking ? this.sliceBudgetMs * 2 : this.sliceBudgetMs;
            if (elapsed >= effectiveBudget) {
              this.metrics.totalYields++;
              this.flushScheduled = true;
              const nextPriority = nextIsBlocking ? "user-blocking" : nextIsVisible ? "user-visible" : "background";
              yieldToMain(nextPriority).then(() => this.flush());
              break;
            }
          }
        }
      } finally {
        const flushDuration = performance.now() - sliceStart;
        if (flushDuration > this.metrics.maxFlushDurationMs) {
          this.metrics.maxFlushDurationMs = flushDuration;
        }
        this.isFlushing = false;
        if (!this.hasPendingJobs() && !this.flushScheduled) {
          this.drainRunCounts.clear();
        } else if (this.hasPendingJobs() && !this.flushScheduled) {
          this.flushScheduled = true;
          queueMicrotask(() => this.flush());
        }
      }
    }
    flushNextTick() {
      this.nextTickScheduled = false;
      const ticks = this.nextTickQueue.splice(0, this.nextTickQueue.length);
      if (ticks.length > 0)
        advanceEvalFrame();
      for (let i = 0; i < ticks.length; i++) {
        try {
          ticks[i]();
        } catch (err) {
          console.error("[Nexus Scheduler] nextTick error:", err);
        }
      }
    }
  };
  var scheduler = new Scheduler();

  // ux/src/engine/reactivity.ts
  var ZCZS_SUPPORTED = typeof SharedArrayBuffer !== "undefined";
  var _f64BitBuf = new ArrayBuffer(8);
  var _f64BitView = new Float64Array(_f64BitBuf);
  var _i64BitView = new BigInt64Array(_f64BitBuf);
  var _ATOMIC_F64_SUPPORTED = typeof Atomics !== "undefined" && typeof BigInt64Array !== "undefined";
  var OVERFLOW_SEGMENT_SIZE = 1024;
  function isInt32(v) {
    return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;
  }
  var SignalHeap = class {
    _segments;
    _seg0Capacity;
    _totalCapacity;
    _stringHeap;
    _stringPool;
    _objectHeap;
    _arrayHeap;
    _indexMap;
    _typeMap;
    _freeSlots = [];
    _nextIndex = 0;
    _shared = false;
    _sharedBuffer = null;
    constructor(size = 1024, shared = false) {
      this._shared = shared && ZCZS_SUPPORTED;
      this._seg0Capacity = size;
      this._totalCapacity = size;
      if (this._shared) {
        const sab = new SharedArrayBuffer(size * 16);
        this._sharedBuffer = sab;
        this._segments = [{
          float: new Float64Array(sab, 0, size),
          floatBits: _ATOMIC_F64_SUPPORTED ? new BigInt64Array(sab, 0, size) : null,
          int: new Int32Array(sab, size * 8, size),
          bool: new Uint8Array(sab, size * 12, size),
          capacity: size,
          shared: true
        }];
      } else {
        this._segments = [{
          float: new Float64Array(size),
          floatBits: null,
          int: new Int32Array(size),
          bool: new Uint8Array(size),
          capacity: size,
          shared: false
        }];
      }
      this._stringHeap = /* @__PURE__ */ new Map();
      this._stringPool = /* @__PURE__ */ new Map();
      this._objectHeap = /* @__PURE__ */ new Map();
      this._arrayHeap = /* @__PURE__ */ new Map();
      this._indexMap = /* @__PURE__ */ new Map();
      this._typeMap = /* @__PURE__ */ new Map();
    }
    _ensureCapacityFor(index) {
      while (index >= this._totalCapacity) {
        const cap = OVERFLOW_SEGMENT_SIZE;
        this._segments.push({
          float: new Float64Array(cap),
          floatBits: null,
          int: new Int32Array(cap),
          bool: new Uint8Array(cap),
          capacity: cap,
          shared: false
        });
        this._totalCapacity += cap;
      }
    }
    _locate(index) {
      if (index < 0 || index >= this._totalCapacity)
        return null;
      if (index < this._seg0Capacity) {
        return { seg: this._segments[0], offset: index };
      }
      const rel = index - this._seg0Capacity;
      const segIdx = 1 + Math.floor(rel / OVERFLOW_SEGMENT_SIZE);
      const seg = this._segments[segIdx];
      return seg ? { seg, offset: rel % OVERFLOW_SEGMENT_SIZE } : null;
    }
    _allocateSlot(key, type) {
      if (this._indexMap.has(key)) {
        this._typeMap.set(key, type);
        return this._indexMap.get(key);
      }
      const index = this._freeSlots.length > 0 ? this._freeSlots.pop() : this._nextIndex++;
      this._ensureCapacityFor(index);
      this._indexMap.set(key, index);
      this._typeMap.set(key, type);
      return index;
    }
    get capacity() {
      return this._totalCapacity;
    }
    get sharedCapacity() {
      return this._shared ? this._seg0Capacity : 0;
    }
    get activeCount() {
      return this._indexMap.size;
    }
    get freeSlotCount() {
      return this._freeSlots.length;
    }
    get segmentCount() {
      return this._segments.length;
    }
    get isShared() {
      return this._shared;
    }
    getSharedBuffer() {
      return this._sharedBuffer;
    }
    getSlot(key) {
      return this._indexMap.get(key);
    }
    /**
     * Returns true strictly when `slot` resides inside the SharedArrayBuffer-backed segment 0
     * visible to off-thread workers. Overflow segments (>= seg0Capacity) always return false.
     */
    isSlotShared(slot) {
      return this._shared && Number.isInteger(slot) && slot >= 0 && slot < this._seg0Capacity;
    }
    /** Returns true strictly when `key` is mapped to a worker-visible SharedArrayBuffer slot. */
    isKeyShared(key) {
      const slot = this._indexMap.get(key);
      return slot !== void 0 && this.isSlotShared(slot);
    }
    getLayout() {
      return { slotCount: this._seg0Capacity, shared: this._shared };
    }
    allocateForValue(key, value) {
      if (typeof value === "number") {
        if (isInt32(value))
          return this.allocateInt(key);
        return this.allocateNumeric(key);
      } else if (typeof value === "boolean") {
        return this.allocateBoolean(key);
      } else if (typeof value === "string") {
        return this.allocateString(key);
      } else if (Array.isArray(value)) {
        return this.allocateArray(key);
      } else if (typeof value === "object" && value !== null) {
        return this.allocateObject(key);
      }
      return this.allocateObject(key);
    }
    allocateNumeric(key) {
      return this._allocateSlot(key, "float");
    }
    allocateInt(key) {
      return this._allocateSlot(key, "int");
    }
    allocateBoolean(key) {
      return this._allocateSlot(key, "bool");
    }
    allocateString(key) {
      return this._allocateSlot(key, "string");
    }
    allocateObject(key) {
      return this._allocateSlot(key, "object");
    }
    allocateArray(key) {
      return this._allocateSlot(key, "array");
    }
    set(key, value) {
      if (typeof value === "number") {
        const existing = this._typeMap.get(key);
        if (existing === "float") {
          this.setNumeric(key, value);
        } else if (isInt32(value)) {
          this.setInt(key, value);
        } else {
          this.setNumeric(key, value);
        }
      } else if (typeof value === "boolean") {
        this.setBoolean(key, value);
      } else if (typeof value === "string") {
        this.setString(key, value);
      } else if (Array.isArray(value)) {
        this.setArray(key, value);
      } else if (typeof value === "object" && value !== null) {
        this.setObject(key, value);
      }
    }
    get(key) {
      const type = this._typeMap.get(key);
      switch (type) {
        case "float":
          return this.getNumeric(key);
        case "int":
          return this.getInt(key);
        case "bool":
          return this.getBoolean(key);
        case "string":
          return this.getString(key);
        case "array":
          return this.getArray(key);
        case "object":
          return this.getObject(key);
        default:
          return void 0;
      }
    }
    setNumeric(key, value) {
      const index = this.allocateNumeric(key);
      const loc = this._locate(index);
      if (!loc)
        return;
      if (loc.seg.shared && loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
        _f64BitView[0] = value;
        Atomics.store(loc.seg.floatBits, loc.offset, _i64BitView[0]);
      } else {
        loc.seg.float[loc.offset] = value;
      }
    }
    getNumeric(key) {
      const index = this._indexMap.get(key);
      const loc = index !== void 0 ? this._locate(index) : null;
      if (!loc)
        return void 0;
      if (loc.seg.shared && loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
        _i64BitView[0] = Atomics.load(loc.seg.floatBits, loc.offset);
        return _f64BitView[0];
      }
      return loc.seg.float[loc.offset];
    }
    setInt(key, value) {
      const index = this.allocateInt(key);
      const loc = this._locate(index);
      if (!loc)
        return;
      if (loc.seg.shared && typeof Atomics !== "undefined") {
        Atomics.store(loc.seg.int, loc.offset, value | 0);
      } else {
        loc.seg.int[loc.offset] = value | 0;
      }
    }
    getInt(key) {
      const index = this._indexMap.get(key);
      const loc = index !== void 0 ? this._locate(index) : null;
      if (!loc || index === void 0)
        return void 0;
      if (loc.seg.shared && typeof Atomics !== "undefined") {
        return Atomics.load(loc.seg.int, loc.offset);
      }
      return loc.seg.int[loc.offset];
    }
    setBoolean(key, value) {
      const index = this.allocateBoolean(key);
      const loc = this._locate(index);
      if (!loc)
        return;
      const bit = value ? 1 : 0;
      if (loc.seg.shared && typeof Atomics !== "undefined") {
        Atomics.store(loc.seg.bool, loc.offset, bit);
      } else {
        loc.seg.bool[loc.offset] = bit;
      }
    }
    getBoolean(key) {
      const index = this._indexMap.get(key);
      const loc = index !== void 0 ? this._locate(index) : null;
      if (!loc || index === void 0)
        return void 0;
      if (loc.seg.shared && typeof Atomics !== "undefined") {
        return Atomics.load(loc.seg.bool, loc.offset) === 1;
      }
      return loc.seg.bool[loc.offset] === 1;
    }
    setString(key, value) {
      this._allocateSlot(key, "string");
      if (!this._stringPool.has(value)) {
        this._stringPool.set(value, this._stringPool.size);
      }
      this._stringHeap.set(key, value);
    }
    getString(key) {
      return this._stringHeap.get(key);
    }
    setObject(key, value) {
      this._allocateSlot(key, "object");
      this._objectHeap.set(key, value);
    }
    getObject(key) {
      return this._objectHeap.get(key);
    }
    setArray(key, value) {
      this._allocateSlot(key, "array");
      this._arrayHeap.set(key, value);
    }
    getArray(key) {
      return this._arrayHeap.get(key);
    }
    has(key) {
      return this._indexMap.has(key);
    }
    getType(key) {
      return this._typeMap.get(key);
    }
    delete(key) {
      const idx = this._indexMap.get(key);
      if (idx !== void 0) {
        const loc = this._locate(idx);
        if (loc) {
          if (loc.seg.shared && typeof Atomics !== "undefined") {
            if (loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
              Atomics.store(loc.seg.floatBits, loc.offset, 0n);
            } else {
              loc.seg.float[loc.offset] = 0;
            }
            Atomics.store(loc.seg.int, loc.offset, 0);
            Atomics.store(loc.seg.bool, loc.offset, 0);
          } else {
            loc.seg.float[loc.offset] = 0;
            loc.seg.int[loc.offset] = 0;
            loc.seg.bool[loc.offset] = 0;
          }
        }
        this._freeSlots.push(idx);
      }
      const strVal = this._stringHeap.get(key);
      this._indexMap.delete(key);
      this._typeMap.delete(key);
      this._stringHeap.delete(key);
      if (strVal !== void 0) {
        let stillReferenced = false;
        for (const existing of this._stringHeap.values()) {
          if (existing === strVal) {
            stillReferenced = true;
            break;
          }
        }
        if (!stillReferenced) {
          this._stringPool.delete(strVal);
        }
      }
      this._objectHeap.delete(key);
      this._arrayHeap.delete(key);
    }
    attachSharedBuffer(sab) {
      if (this._shared)
        return;
      const slotCount = Math.floor(sab.byteLength / 16);
      if (slotCount <= 0)
        return;
      if (this._segments.length > 1 && slotCount !== this._seg0Capacity) {
        throw new RangeError(
          `[SignalHeap] Cannot attach SharedArrayBuffer of ${slotCount} slots after overflow segments were allocated for seg0=${this._seg0Capacity}`
        );
      }
      if (slotCount < this._nextIndex) {
        throw new RangeError(
          `[SignalHeap] Cannot attach SharedArrayBuffer of ${slotCount} slots: ${this._nextIndex} slots already allocated`
        );
      }
      const prevSeg0 = this._segments[0];
      const newFloat = new Float64Array(sab, 0, slotCount);
      const newFloatBits = _ATOMIC_F64_SUPPORTED ? new BigInt64Array(sab, 0, slotCount) : null;
      const newInt = new Int32Array(sab, slotCount * 8, slotCount);
      const newBool = new Uint8Array(sab, slotCount * 12, slotCount);
      newFloat.set(prevSeg0.float.subarray(0, Math.min(prevSeg0.float.length, slotCount)));
      newInt.set(prevSeg0.int.subarray(0, Math.min(prevSeg0.int.length, slotCount)));
      newBool.set(prevSeg0.bool.subarray(0, Math.min(prevSeg0.bool.length, slotCount)));
      this._shared = true;
      this._sharedBuffer = sab;
      const delta = slotCount - this._seg0Capacity;
      this._seg0Capacity = slotCount;
      this._totalCapacity += delta;
      this._segments[0] = {
        float: newFloat,
        floatBits: newFloatBits,
        int: newInt,
        bool: newBool,
        capacity: slotCount,
        shared: true
      };
      /* @__PURE__ */ console.log("[SignalHeap] Attached SharedArrayBuffer");
    }
  };
  var heap = new SignalHeap();
  var OWNERSHIP_KEY = Symbol.for("nexus.ownership");
  var BORROW_KEY = Symbol.for("nexus.borrow");
  var OwnershipTracker = class {
    _ownerships = /* @__PURE__ */ new WeakMap();
    _borrows = /* @__PURE__ */ new WeakMap();
    acquire(value, ownerId) {
      const ownership2 = { ownerId, refCount: 1, acquiredAt: Date.now() };
      this._ownerships.set(value, ownership2);
      value[OWNERSHIP_KEY] = ownership2;
    }
    release(value, ownerId) {
      const ownership2 = this._ownerships.get(value);
      if (!ownership2 || ownership2.ownerId !== ownerId)
        return;
      ownership2.refCount--;
      if (ownership2.refCount <= 0) {
        this._ownerships.delete(value);
        delete value[OWNERSHIP_KEY];
      }
    }
    borrowImmutable(value, borrower) {
      const borrows = this._borrows.get(value) || [];
      if (borrows.some((b) => b.type === "mutable"))
        return false;
      borrows.push({ borrower, type: "immutable", borrowedAt: Date.now() });
      this._borrows.set(value, borrows);
      value[BORROW_KEY] = borrows[borrows.length - 1];
      return true;
    }
    borrowMutable(value, borrower) {
      const borrows = this._borrows.get(value);
      if (borrows && borrows.length > 0)
        return false;
      const borrow = { borrower, type: "mutable", borrowedAt: Date.now() };
      this._borrows.set(value, [borrow]);
      value[BORROW_KEY] = borrow;
      return true;
    }
    returnBorrow(value, borrower) {
      const borrows = this._borrows.get(value);
      if (!borrows)
        return;
      const idx = borrows.findIndex((b) => b.borrower === borrower);
      if (idx !== -1) {
        borrows.splice(idx, 1);
        if (borrows.length === 0)
          this._borrows.delete(value);
        delete value[BORROW_KEY];
      }
    }
    validateBorrow(value, type) {
      const borrows = this._borrows.get(value);
      if (type === "mutable" && borrows && borrows.length > 0) {
        throw new Error(`Mutable borrow denied for ${type}: active borrows exist`);
      }
      if (type === "immutable" && borrows?.some((b) => b.type === "mutable")) {
        throw new Error(`Immutable borrow denied for ${type}: mutable borrow exists`);
      }
    }
    getBorrowers(value) {
      return this._borrows.get(value) || [];
    }
  };
  var ownership = new OwnershipTracker();
  var ITERATE_KEY = Symbol.for("iterate");
  var targetMap = /* @__PURE__ */ new WeakMap();
  var activeEffect = null;
  function untrack(fn) {
    const prev = activeEffect;
    activeEffect = null;
    try {
      return fn();
    } finally {
      activeEffect = prev;
    }
  }
  function track(target, key) {
    if (!activeEffect)
      return;
    let depsMap = targetMap.get(target);
    if (!depsMap) {
      depsMap = /* @__PURE__ */ new Map();
      targetMap.set(target, depsMap);
    }
    let dep = depsMap.get(key);
    if (!dep) {
      dep = /* @__PURE__ */ new Set();
      depsMap.set(key, dep);
    }
    if (!dep.has(activeEffect)) {
      dep.add(activeEffect);
      activeEffect.deps.add(dep);
    }
  }
  function trigger(target, key) {
    const depsMap = targetMap.get(target);
    if (!depsMap)
      return;
    const effectsToRun = /* @__PURE__ */ new Set();
    const addEffects = (effects) => {
      if (effects) {
        for (const eff of effects) {
          if (eff !== activeEffect)
            effectsToRun.add(eff);
        }
      }
    };
    addEffects(depsMap.get(key));
    if (Array.isArray(target)) {
      if (key === "length") {
        depsMap.forEach((effects, k) => {
          if (k === "length" || typeof k === "string" && Number(k) >= target.length) {
            addEffects(effects);
          }
        });
      } else if (typeof key === "string" && !isNaN(Number(key))) {
        addEffects(depsMap.get("length"));
        addEffects(depsMap.get(ITERATE_KEY));
      }
    }
    for (const eff of effectsToRun) {
      if (eff.scheduler)
        eff.scheduler();
      else
        eff.run();
    }
  }
  var reactiveMap = /* @__PURE__ */ new WeakMap();
  var shallowReactiveMap = /* @__PURE__ */ new WeakMap();
  var readonlyMap = /* @__PURE__ */ new WeakMap();
  var shallowReadonlyMap = /* @__PURE__ */ new WeakMap();
  var rawMap = /* @__PURE__ */ new WeakMap();
  var readonlyProxySet = /* @__PURE__ */ new WeakSet();
  function isReactive(value) {
    if (!value || typeof value !== "object")
      return false;
    if (readonlyProxySet.has(value)) {
      return isReactive(value.__v_raw);
    }
    return rawMap.has(value) && !readonlyProxySet.has(value);
  }
  function isReadonly(value) {
    if (!value || typeof value !== "object")
      return false;
    return readonlyProxySet.has(value) || value.__v_isReadonly === true;
  }
  function isProxy(value) {
    return isReactive(value) || isReadonly(value);
  }
  function toRaw(observed) {
    const raw = observed?.__v_raw;
    return raw ? toRaw(raw) : observed;
  }
  function canObserve(value) {
    if (!value || typeof value !== "object")
      return false;
    if (value.__v_skip)
      return false;
    if (rawMap.has(value))
      return false;
    if (typeof Node !== "undefined" && value instanceof Node)
      return false;
    if (typeof Window !== "undefined" && value instanceof Window)
      return false;
    if (typeof Event !== "undefined" && value instanceof Event)
      return false;
    if (value.nodeType !== void 0)
      return false;
    return true;
  }
  function canWrapReadonly(value) {
    if (!value || typeof value !== "object")
      return false;
    if (value.__v_skip)
      return false;
    if (readonlyProxySet.has(value))
      return false;
    if (typeof Node !== "undefined" && value instanceof Node)
      return false;
    if (typeof Window !== "undefined" && value instanceof Window)
      return false;
    if (typeof Event !== "undefined" && value instanceof Event)
      return false;
    if (value.nodeType !== void 0)
      return false;
    return true;
  }
  function createReactive(target, isShallow, map) {
    if (!canObserve(target))
      return target;
    if (isShallow && target.__v_isShallow && target.__v_isReactive)
      return target;
    let proxy = map.get(target);
    if (proxy)
      return proxy;
    proxy = new Proxy(target, {
      get(t, key, receiver) {
        if (key === "__v_raw")
          return t;
        if (key === "__v_isReactive")
          return true;
        if (key === "__v_isReadonly")
          return false;
        if (isShallow && key === "__v_isShallow")
          return true;
        track(t, key);
        const res = Reflect.get(t, key, receiver);
        return !isShallow && canObserve(res) ? reactive(res) : res;
      },
      set(t, key, value, receiver) {
        if (t !== toRaw(receiver))
          return Reflect.set(t, key, value, receiver);
        const oldVal = Reflect.get(t, key, receiver);
        const oldLength = Array.isArray(t) ? t.length : 0;
        const isNewKey = !Object.prototype.hasOwnProperty.call(t, key);
        const nextVal = isShallow ? value : toRaw(value);
        const success = Reflect.set(t, key, nextVal);
        if (success && (oldVal !== nextVal || isNewKey || Array.isArray(t) && t.length !== oldLength)) {
          trigger(t, key);
          if (isNewKey)
            trigger(t, ITERATE_KEY);
        }
        return success;
      },
      deleteProperty(t, key) {
        const hasKey = Object.prototype.hasOwnProperty.call(t, key);
        const success = Reflect.deleteProperty(t, key);
        if (success && hasKey) {
          trigger(t, key);
          trigger(t, ITERATE_KEY);
        }
        return success;
      },
      has(t, key) {
        track(t, key);
        return Reflect.has(t, key);
      },
      ownKeys(t) {
        track(t, Array.isArray(t) ? "length" : ITERATE_KEY);
        return Reflect.ownKeys(t);
      }
    });
    map.set(target, proxy);
    rawMap.set(proxy, target);
    return proxy;
  }
  function createReadonly(target, isShallow, map) {
    if (!canWrapReadonly(target))
      return target;
    if (isShallow && target.__v_isShallow && target.__v_isReadonly)
      return target;
    let proxy = map.get(target);
    if (proxy)
      return proxy;
    const rawTarget = toRaw(target);
    proxy = new Proxy(target, {
      get(t, key, receiver) {
        if (key === "__v_raw")
          return t;
        if (key === "__v_isReadonly")
          return true;
        if (key === "__v_isReactive")
          return isReactive(t);
        if (isShallow && key === "__v_isShallow")
          return true;
        track(rawTarget, key);
        const res = Reflect.get(t, key, receiver);
        if (!isShallow && res !== null && typeof res === "object" && canWrapReadonly(res)) {
          return readonly(res);
        }
        return res;
      },
      set(_t, _key, _value) {
        return false;
      },
      deleteProperty(_t, _key) {
        return false;
      },
      defineProperty(_t, _key, _descriptor) {
        return false;
      },
      setPrototypeOf(_t, _proto) {
        return false;
      },
      has(t, key) {
        track(rawTarget, key);
        return Reflect.has(t, key);
      },
      ownKeys(t) {
        track(rawTarget, Array.isArray(rawTarget) ? "length" : ITERATE_KEY);
        return Reflect.ownKeys(t);
      }
    });
    map.set(target, proxy);
    rawMap.set(proxy, target);
    readonlyProxySet.add(proxy);
    return proxy;
  }
  function reactive(target) {
    return createReactive(target, false, reactiveMap);
  }
  function shallowReactive(target) {
    return createReactive(target, true, shallowReactiveMap);
  }
  function readonly(target) {
    return createReadonly(target, false, readonlyMap);
  }
  function shallowReadonly(target) {
    return createReadonly(target, true, shallowReadonlyMap);
  }
  function effect(fn, options) {
    const effectRunner = {
      deps: /* @__PURE__ */ new Set(),
      scheduler: options?.scheduler,
      run() {
        if (!this.deps)
          return;
        cleanupEffect(this);
        const lastActiveEffect = activeEffect;
        activeEffect = this;
        try {
          return fn();
        } finally {
          activeEffect = lastActiveEffect;
        }
      },
      stop() {
        cleanupEffect(this);
        if (this.deps) {
          this.deps.clear();
          this.deps = null;
        }
      }
    };
    if (!options?.lazy) {
      effectRunner.run();
    }
    const runner = effectRunner.run.bind(effectRunner);
    runner.effect = effectRunner;
    return runner;
  }
  function cleanupEffect(eff) {
    if (!eff.deps)
      return;
    for (const dep of eff.deps) {
      dep.delete(eff);
    }
    eff.deps.clear();
  }
  function stop(runner) {
    const eff = runner?.effect || runner;
    if (eff && typeof eff.stop === "function") {
      eff.stop();
    }
  }
  var RefImpl = class {
    _value;
    _rawValue;
    __v_isRef = true;
    constructor(value, shallow = false) {
      this._rawValue = shallow ? value : toRaw(value);
      this._value = shallow ? value : typeof value === "object" && value !== null ? reactive(value) : value;
    }
    get value() {
      track(this, "value");
      return this._value;
    }
    set value(newValue) {
      newValue = toRaw(newValue);
      if (newValue !== this._rawValue) {
        this._rawValue = newValue;
        this._value = typeof newValue === "object" && newValue !== null ? reactive(newValue) : newValue;
        trigger(this, "value");
      }
    }
  };
  function ref(value) {
    return new RefImpl(value);
  }
  function isRef(value) {
    return !!(value && value.__v_isRef === true);
  }
  function shallowRef(value) {
    return new RefImpl(value, true);
  }
  function triggerRef(r) {
    trigger(r, "value");
  }
  function unref(r) {
    return isRef(r) ? r.value : r;
  }
  function customRef(factory) {
    const { get, set } = factory(
      () => track(refObj, "value"),
      () => trigger(refObj, "value")
    );
    const refObj = {
      __v_isRef: true,
      get value() {
        return get();
      },
      set value(v) {
        set(v);
      }
    };
    return refObj;
  }
  var ComputedRefImpl = class {
    _value;
    _dirty = true;
    _runner;
    __v_isRef = true;
    __v_isReadonly = true;
    constructor(getter) {
      this._runner = effect(getter, {
        lazy: true,
        scheduler: () => {
          if (!this._dirty) {
            this._dirty = true;
            trigger(this, "value");
          }
        }
      });
    }
    get value() {
      track(this, "value");
      if (this._dirty) {
        this._value = this._runner();
        this._dirty = false;
      }
      return this._value;
    }
    stop() {
      stop(this._runner);
    }
  };
  function computed(getter) {
    return new ComputedRefImpl(getter);
  }
  function watch(source, cb, options) {
    let getter;
    if (isRef(source))
      getter = () => source.value;
    else if (isReactive(source))
      getter = () => traverse(source);
    else if (typeof source === "function")
      getter = source;
    else if (Array.isArray(source)) {
      getter = () => source.map((s) => isRef(s) ? s.value : isReactive(s) ? traverse(s) : s);
    } else
      getter = () => {
      };
    let oldValue;
    const job = () => {
      const newValue = runner();
      if (cb) {
        cb(newValue, oldValue);
        oldValue = newValue;
      }
    };
    const runner = effect(getter, {
      lazy: true,
      scheduler: () => {
        if (options?.scheduler)
          options.scheduler(job);
        else
          job();
      }
    });
    if (options?.immediate)
      job();
    else
      oldValue = runner();
    return () => {
      stop(runner);
    };
  }
  function traverse(value, seen = /* @__PURE__ */ new Set()) {
    if (typeof value !== "object" || value === null || seen.has(value))
      return value;
    seen.add(value);
    if (isRef(value))
      traverse(value.value, seen);
    else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++)
        traverse(value[i], seen);
    } else {
      for (const key of Object.keys(value))
        traverse(value[key], seen);
    }
    return value;
  }
  var ObjectRefImpl = class {
    constructor(_object, _key, _defaultValue) {
      this._object = _object;
      this._key = _key;
      this._defaultValue = _defaultValue;
    }
    __v_isRef = true;
    get value() {
      const val = this._object[this._key];
      return val === void 0 ? this._defaultValue : val;
    }
    set value(newVal) {
      this._object[this._key] = newVal;
    }
  };
  function toRef(object, key, defaultValue) {
    const val = object[key];
    return isRef(val) ? val : new ObjectRefImpl(object, key, defaultValue);
  }
  function toRefs(object) {
    const ret = Array.isArray(object) ? new Array(object.length) : {};
    for (const key in object)
      ret[key] = toRef(object, key);
    return ret;
  }
  function onEffectCleanup(fn) {
    if (activeEffect) {
      let cleanupFns4 = activeEffect.cleanupFns;
      if (!cleanupFns4) {
        cleanupFns4 = [];
        activeEffect.cleanupFns = cleanupFns4;
        const originalRun = activeEffect.run;
        activeEffect.run = function() {
          for (const cleanup of cleanupFns4) {
            try {
              cleanup();
            } catch {
            }
          }
          cleanupFns4.length = 0;
          return originalRun.apply(this, arguments);
        };
      }
      cleanupFns4.push(fn);
    }
  }
  var effectIdCounter = 0;
  function elementBoundEffect(el, effectCallback, options) {
    const pendingPromises = /* @__PURE__ */ new WeakSet();
    let pendingCount = 0;
    let consecutiveFailures = 0;
    let lastErrorMessage = "";
    const suspenseWrappedCallback = () => {
      try {
        effectCallback();
        consecutiveFailures = 0;
        lastErrorMessage = "";
      } catch (err) {
        if (err instanceof Promise) {
          if (pendingPromises.has(err))
            return;
          if (window._nexusDebug)
            /* @__PURE__ */ console.debug(`[Nexus Suspense] <${el.tagName}> suspended pending network resolution.`);
          pendingCount++;
          pendingPromises.add(err);
          err.finally(() => {
            pendingCount--;
            pendingPromises.delete(err);
            if (window._nexusDebug)
              /* @__PURE__ */ console.debug(`[Nexus Suspense] <${el.tagName}> resumed.`);
            if (runner) {
              let reEntryCount = 0;
              const MAX_REENTRY = 10;
              const safeRun = () => {
                if (pendingCount > 0)
                  return;
                if (reEntryCount++ > MAX_REENTRY) {
                  console.warn(`[Nexus Loop Guard] Stopped runaway effect on <${el.tagName}> after ${MAX_REENTRY} re-entries.`);
                  return;
                }
                runner();
              };
              queueMicrotask(safeRun);
            }
          });
        } else {
          const msg = errMsg(err);
          if (msg === lastErrorMessage)
            consecutiveFailures++;
          else {
            consecutiveFailures = 1;
            lastErrorMessage = msg;
          }
          if (consecutiveFailures >= 3) {
            console.error(`[Nexus Diagnostic] Persistent error on <${el.tagName}> (${consecutiveFailures}x):`, err);
            reportError(toError(err), el, `Persistent failure (${consecutiveFailures}x) \u2014 effect quarantined`);
            stop(runner);
            const enhanced = el;
            enhanced[EFFECT_RUNNERS_KEY]?.delete(runner);
          } else {
            if (globalThis.UX?.runtime?.isDevMode || globalThis.Nexus?.coordinator?.runtimeContext?.isDevMode) {
              /* @__PURE__ */ console.debug(`[UX Transient] <${el.tagName}> effect attempt ${consecutiveFailures}/3:`, msg);
            }
          }
        }
      }
    };
    let runner;
    const stableJob = () => {
      if (runner)
        runner();
    };
    try {
      const schedulerOptions = {
        scheduler: () => {
          scheduler.enqueueEvaluate(stableJob, el, scheduler.getCurrentPriority());
        },
        ...options
      };
      runner = effect(suspenseWrappedCallback, schedulerOptions);
    } catch (e) {
      console.error(`[Reactivity Error] effect() failed for <${el.tagName}>:`, e);
      throw e;
    }
    const enhancedEl = el;
    if (!enhancedEl[EFFECT_RUNNERS_KEY]) {
      enhancedEl[EFFECT_RUNNERS_KEY] = /* @__PURE__ */ new Set();
      if (!enhancedEl.nexus)
        enhancedEl.nexus = {};
      enhancedEl.nexus.effectRunners = enhancedEl[EFFECT_RUNNERS_KEY];
    }
    enhancedEl[EFFECT_RUNNERS_KEY].add(runner);
    if (!enhancedEl[RUN_EFFECT_RUNNERS_KEY]) {
      enhancedEl[RUN_EFFECT_RUNNERS_KEY] = () => {
        if (!enhancedEl[EFFECT_RUNNERS_KEY])
          return;
        for (const r of enhancedEl[EFFECT_RUNNERS_KEY]) {
          try {
            r();
          } catch (err) {
            console.error(`[Nexus Isolation] Effect failed on <${enhancedEl.tagName}>, isolated from ${enhancedEl[EFFECT_RUNNERS_KEY].size - 1} sibling effects:`, err);
            reportError(toError(err), enhancedEl, "Isolated effect failure");
          }
        }
      };
    }
    const cleanup = () => {
      stop(runner);
      const enhancedEl2 = el;
      if (enhancedEl2[EFFECT_RUNNERS_KEY]) {
        enhancedEl2[EFFECT_RUNNERS_KEY].delete(runner);
        if (enhancedEl2[EFFECT_RUNNERS_KEY].size === 0) {
          delete enhancedEl2[EFFECT_RUNNERS_KEY];
          delete enhancedEl2[RUN_EFFECT_RUNNERS_KEY];
        }
      }
    };
    if (!enhancedEl[CLEANUP_FUNCTIONS_KEY]) {
      enhancedEl[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
    }
    const cleanupKey = `effect-${effectIdCounter++}`;
    enhancedEl[CLEANUP_FUNCTIONS_KEY].set(cleanupKey, cleanup);
    return [runner, cleanup];
  }
  function unifiedRef(initialValue, key, typeHints) {
    const allocatedKeys = /* @__PURE__ */ new Set();
    const heapBackedProps = /* @__PURE__ */ new Set();
    const heapKey = key || `unified_${Math.random().toString(36).slice(2)}`;
    if (typeHints) {
      Object.entries(typeHints).forEach(([k, type]) => {
        const fullKey = `${heapKey}.${k}`;
        if (type === "number") {
          const init = initialValue[k];
          if (typeof init === "number")
            heap.set(fullKey, init);
          else
            heap.allocateNumeric(fullKey);
          allocatedKeys.add(fullKey);
          heapBackedProps.add(k);
        } else if (type === "boolean") {
          const init = initialValue[k];
          if (typeof init === "boolean")
            heap.setBoolean(fullKey, init);
          else
            heap.allocateBoolean(fullKey);
          allocatedKeys.add(fullKey);
          heapBackedProps.add(k);
        }
      });
    } else {
      Object.entries(initialValue).forEach(([k, v]) => {
        const fullKey = `${heapKey}.${k}`;
        if (typeof v === "number" || typeof v === "boolean") {
          heap.set(fullKey, v);
          allocatedKeys.add(fullKey);
          heapBackedProps.add(k);
        }
      });
    }
    let state = reactive(initialValue);
    const ownerId = heapKey;
    ownership.acquire(state, ownerId);
    const createHeapProxy = (targetState) => new Proxy(targetState, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && heapBackedProps.has(prop)) {
          track(target, prop);
          const val = heap.get(`${heapKey}.${prop}`);
          if (val !== void 0)
            return val;
        }
        return Reflect.get(target, prop, receiver);
      },
      set(target, prop, value, receiver) {
        if (typeof prop === "string") {
          const fullKey = `${heapKey}.${prop}`;
          if (typeof value === "number" || typeof value === "boolean") {
            const prev = heapBackedProps.has(prop) ? heap.get(fullKey) : target[prop];
            heap.set(fullKey, value);
            allocatedKeys.add(fullKey);
            heapBackedProps.add(prop);
            if (!Object.is(prev, value)) {
              target[prop] = value;
              trigger(target, prop);
            }
            return true;
          } else if (heapBackedProps.has(prop)) {
            heap.delete(fullKey);
            allocatedKeys.delete(fullKey);
            heapBackedProps.delete(prop);
          }
        }
        return Reflect.set(target, prop, value, receiver);
      }
    });
    let proxiedState = createHeapProxy(state);
    const uRef = customRef((trackRef, triggerRefFn) => ({
      get() {
        trackRef();
        ownership.validateBorrow(state, "immutable");
        return proxiedState;
      },
      set(newValue) {
        ownership.validateBorrow(state, "mutable");
        if (newValue && typeof newValue === "object") {
          Object.entries(newValue).forEach(([k, v]) => {
            proxiedState[k] = v;
          });
        } else {
          state = newValue;
          proxiedState = state;
        }
        triggerRefFn();
      }
    }));
    uRef.heapSlot = (prop) => heap.getSlot(`${heapKey}.${prop}`);
    uRef.isPropShared = (prop) => heap.isKeyShared(`${heapKey}.${prop}`);
    uRef.notifyHeapChange = (prop) => {
      if (prop) {
        trigger(state, prop);
      } else {
        for (const p of heapBackedProps) {
          trigger(state, p);
        }
      }
      trigger(uRef, "value");
    };
    uRef.dispose = () => {
      ownership.release(state, ownerId);
      for (const fullKey of allocatedKeys) {
        heap.delete(fullKey);
      }
      allocatedKeys.clear();
      heapBackedProps.clear();
    };
    return uRef;
  }
  function unifiedComputed(getter, key) {
    const heapKey = key || `computed_${Math.random().toString(36).slice(2)}`;
    return computed(() => {
      const value = getter();
      if (typeof value === "number" || typeof value === "boolean") {
        heap.set(heapKey, value);
      }
      return value;
    });
  }

  // ux/src/engine/reconciler.ts
  init_consts();

  // ux/src/modules/attributes/stylesheet.ts
  var stylesheet_exports = {};
  __export(stylesheet_exports, {
    NexusStyleSheet: () => NexusStyleSheet,
    PACKED_COMPONENTS: () => PACKED_COMPONENTS,
    PREFLIGHT_CSS: () => PREFLIGHT_CSS,
    _setJitCompilerForTest: () => _setJitCompilerForTest,
    buildTailwindThemeBridge: () => buildTailwindThemeBridge,
    default: () => stylesheet_default,
    discoverColorTokens: () => discoverColorTokens,
    initializeJitEngine: () => initializeJitEngine,
    jitSheet: () => jitSheet,
    markExternalStylesSettled: () => markExternalStylesSettled,
    stylesheet: () => stylesheet
  });

  // ux/src/engine/cache.ts
  var DB_NAME = "nexus-media-cache";
  var DB_VERSION = 1;
  var STORE_NAME = "media_blobs";
  var dbPromise = null;
  function getIDB() {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") {
      return Promise.resolve(null);
    }
    if (dbPromise)
      return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          console.warn("[Nexus Cache] IndexedDB open failed, falling back.");
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }
  async function getIDBItem(key) {
    const db = await getIDB();
    if (!db)
      return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  async function setIDBItem(key, entry) {
    const db = await getIDB();
    if (!db)
      return;
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(entry, key);
    } catch {
    }
  }
  function readResponseBody(res, responseType) {
    switch (responseType) {
      case "json":
        return res.json();
      case "blob":
        return res.blob();
      case "arrayBuffer":
        return res.arrayBuffer();
      case "formData":
        return res.formData();
      default:
        return res.text();
    }
  }
  var isDebugMode = () => typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug");
  var UniversalCacheEngine = class {
    inMemoryCache = /* @__PURE__ */ new Map();
    /**
     * Retrieves a resource with 0ms instant cache hit, followed by background
     * ETag revalidation.
     */
    async fetchWithCache(url, options = {}) {
      const {
        storage = url.startsWith("http") && !url.includes(location?.host || "") ? "local" : "session",
        responseType = "text",
        timeoutMs = 5e3,
        onUpdate
      } = options;
      const cacheKey = `nx_cache:${url}`;
      let cachedEntry = this.inMemoryCache.get(cacheKey) || null;
      if (!cachedEntry) {
        if (storage === "db" || responseType === "blob" || responseType === "arrayBuffer") {
          cachedEntry = await getIDBItem(cacheKey);
        } else if (typeof window !== "undefined") {
          try {
            const store = storage === "local" ? localStorage : sessionStorage;
            const raw = store.getItem(cacheKey);
            if (raw) {
              cachedEntry = JSON.parse(raw);
            }
          } catch {
          }
        }
      }
      if (cachedEntry) {
        this.inMemoryCache.set(cacheKey, cachedEntry);
        if (isDebugMode())
          /* @__PURE__ */ console.log(`[Cache Engine] INSTANT HIT (0ms): ${url}`);
        this.revalidateInBackground(url, cacheKey, cachedEntry, options);
        return cachedEntry.content;
      }
      if (isDebugMode())
        /* @__PURE__ */ console.log(`[Cache Engine] MISS: Fetching ${url}`);
      const freshEntry = await this.performNetworkFetch(url, options, void 0);
      await this.saveCacheEntry(cacheKey, freshEntry, storage, responseType);
      this.inMemoryCache.set(cacheKey, freshEntry);
      return freshEntry.content;
    }
    /**
     * Non-blocking background HTTP fetch with If-None-Match header
     */
    revalidateInBackground(url, cacheKey, cachedEntry, options) {
      setTimeout(async () => {
        try {
          const isSameOrigin = typeof location === "undefined" || !url.startsWith("http") || url.startsWith(location.origin);
          const headers = {};
          if (cachedEntry.etag && isSameOrigin)
            headers["If-None-Match"] = cachedEntry.etag;
          const res = await fetch(url, { headers, cache: isSameOrigin ? "no-cache" : "default" });
          if (res.status === 304) {
            if (isDebugMode())
              /* @__PURE__ */ console.log(`[Cache Engine] VERIFIED 304 (Not Modified): ${url}`);
            return;
          }
          if (res.status === 200) {
            const etag = res.headers.get("ETag") || void 0;
            const content = await readResponseBody(res, options.responseType);
            const newEntry = { content, etag, timestamp: Date.now() };
            await this.saveCacheEntry(cacheKey, newEntry, options.storage || "session", options.responseType || "text");
            this.inMemoryCache.set(cacheKey, newEntry);
            if (isDebugMode())
              /* @__PURE__ */ console.log(`[Cache Engine] UPDATE DETECTED (200 OK): ${url}`);
            options.onUpdate?.(content);
          }
        } catch {
        }
      }, 100);
    }
    async performNetworkFetch(url, options, etagHeader) {
      const isSameOrigin = typeof location === "undefined" || !url.startsWith("http") || url.startsWith(location.origin);
      const headers = {};
      if (etagHeader && isSameOrigin)
        headers["If-None-Match"] = etagHeader;
      let controller;
      let timer;
      if (options.timeoutMs) {
        controller = new AbortController();
        timer = setTimeout(() => controller?.abort(), options.timeoutMs);
      }
      let res;
      try {
        res = await fetch(url, { signal: controller?.signal, headers, cache: isSameOrigin ? "no-cache" : "default" });
      } finally {
        if (timer)
          clearTimeout(timer);
      }
      if (!res.ok)
        throw new Error(`HTTP error! status: ${res.status}`);
      const etag = res.headers.get("ETag") || void 0;
      const content = await readResponseBody(res, options.responseType);
      return { content, etag, timestamp: Date.now() };
    }
    async saveCacheEntry(key, entry, storage, responseType) {
      if (storage === "db" || responseType === "blob" || responseType === "arrayBuffer") {
        await setIDBItem(key, entry);
      } else if (typeof window !== "undefined") {
        try {
          const store = storage === "local" ? localStorage : sessionStorage;
          store.setItem(key, JSON.stringify(entry));
        } catch {
        }
      }
    }
    clearMemoryCache() {
      this.inMemoryCache.clear();
    }
  };
  var cacheEngine = new UniversalCacheEngine();

  // ux/src/modules/attributes/assert.ts
  var assert_exports = {};
  __export(assert_exports, {
    default: () => assert_default
  });
  init_debug();
  var assertModule = {
    name: "assert",
    attribute: "assert",
    handle: (el, value, runtime) => {
      try {
        const result = runtime.evaluate(el, value);
        if (!result) {
          const msg = `Assertion failed: "${value}" evaluated to falsy value based on ${result}`;
          console.error(msg, el);
          initError("assert", msg, el, value);
        }
      } catch (e) {
        initError("assert", `Assertion error: ${errMsg(e)}`, el, value);
      }
    }
  };
  var assert_default = assertModule;

  // ux/src/modules/attributes/bind.ts
  var bind_exports = {};
  __export(bind_exports, {
    default: () => bind_default
  });
  init_debug();
  function readInputValue(el, e) {
    if (el instanceof HTMLInputElement && el.type === "checkbox")
      return { value: el.checked };
    if (el instanceof HTMLInputElement && el.type === "radio")
      return el.checked ? { value: el.value } : { skip: true, value: void 0 };
    if (el instanceof HTMLSelectElement && el.multiple)
      return { value: Array.from(el.selectedOptions).map((o) => o.value) };
    if (el instanceof HTMLInputElement && (el.type === "range" || el.type === "number")) {
      const raw = e?.target?.value ?? el.value;
      return { value: raw === "" ? "" : Number(raw) };
    }
    return { value: e?.target?.value ?? el.value };
  }
  var getInputEventName = (el, parsed) => {
    const isLazy = el.hasAttribute("data-bind_lazy") || parsed?.modifiers?.includes("lazy") === true;
    if (isLazy)
      return "change";
    return el instanceof HTMLSelectElement || el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? "change" : "input";
  };
  function setValuePreservingCursor(el, value) {
    if (el.value === value)
      return;
    const isFocused = typeof document !== "undefined" && document.activeElement === el;
    if (isFocused && typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      el.value = value;
      try {
        el.setSelectionRange(start, end);
      } catch (_) {
      }
    } else {
      el.value = value;
    }
  }
  function applyBindingResult(result, el) {
    if (typeof result === "object" && result !== null && !Array.isArray(result)) {
      Object.entries(result).forEach(([param, val]) => {
        if (param in el) {
          if (el[param] !== val)
            el[param] = val;
        } else {
          if (val === false || val === null || val === void 0) {
            if (el.hasAttribute(param))
              el.removeAttribute(param);
          } else {
            const strVal2 = String(val);
            if (el.getAttribute(param) !== strVal2)
              el.setAttribute(param, strVal2);
          }
        }
      });
      return;
    }
    const strVal = result !== void 0 && result !== null ? String(result) : "";
    if (el instanceof HTMLInputElement) {
      if (el.type === "checkbox") {
        el.checked = Boolean(result);
      } else if (el.type === "radio") {
        el.checked = result !== void 0 && result !== null && el.value === strVal;
      } else {
        setValuePreservingCursor(el, strVal);
      }
    } else if (el instanceof HTMLSelectElement) {
      const options = Array.from(el.options);
      const found = options.some((opt) => opt.value === strVal);
      if (found || strVal === "") {
        if (el.value !== strVal) {
          el.value = strVal;
        }
      }
    } else if (el instanceof HTMLTextAreaElement) {
      setValuePreservingCursor(el, strVal);
    } else {
      if (el.textContent !== strVal) {
        el.textContent = strVal;
      }
    }
  }
  var bindModule = {
    name: "bind",
    attribute: "bind",
    handle: (el, value, runtime, parsedAttr) => {
      if (!value)
        return;
      const parsed = parsedAttr || runtime.parseAttribute("data-bind", runtime, el);
      const target = parsed?.argument;
      if (!target) {
        const cleanupFns5 = [];
        try {
          const [runner, cleanup2] = runtime.elementBoundEffect(el, () => {
            const result = runtime.evaluate(el, value);
            applyBindingResult(result, el);
          });
          cleanupFns5.push(cleanup2);
          if (value.includes("innerWidth") || value.includes("innerHeight")) {
            const onResize = () => {
              runner();
            };
            globalThis.addEventListener("resize", onResize);
            cleanupFns5.push(() => globalThis.removeEventListener("resize", onResize));
          } else if (value.includes("scrollX") || value.includes("scrollY")) {
            const onScroll = () => {
              runner();
            };
            globalThis.addEventListener("scroll", onScroll);
            cleanupFns5.push(() => globalThis.removeEventListener("scroll", onScroll));
          }
          const isFormInput = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el.isContentEditable;
          if (isFormInput) {
            const eventName = getInputEventName(el, parsed);
            const inputHandler = (e) => {
              const read = readInputValue(el, e);
              if (read.skip)
                return;
              const trimmedVal = value.trim();
              if (/^#?[a-zA-Z_$][a-zA-Z0-9_$]*(\.[a-zA-Z_$][a-zA-Z0-9_$]*|\[[^\]]+\])*$/.test(trimmedVal)) {
                try {
                  const current = runtime.evaluate(el, value);
                  const lhs = current && typeof current === "object" && "value" in current ? `${value}.value` : value;
                  runtime.evaluate(el, `${lhs} = $newValue`, { $newValue: read.value });
                } catch {
                }
              }
            };
            el.addEventListener(eventName, inputHandler);
            cleanupFns5.push(() => el.removeEventListener(eventName, inputHandler));
          }
        } catch (e) {
          runtime.reportError(toError(e), el, `Auto-bind failed: ${value}`);
        }
        return () => cleanupFns5.forEach((fn) => fn());
      }
      const cleanupFns4 = [];
      const cleanup = runtime.bind(el, value, (result) => {
        const attrValue = result !== void 0 && result !== null ? String(result) : "";
        if (target === "value" || target === "checked") {
          if (el instanceof HTMLInputElement && el.type === "checkbox") {
            if (el.checked !== Boolean(result))
              el.checked = Boolean(result);
          } else if (el instanceof HTMLInputElement && el.type === "radio") {
            if (target === "checked") {
              if (el.checked !== Boolean(result))
                el.checked = Boolean(result);
            } else {
              if (el.value !== attrValue)
                el.value = attrValue;
            }
          } else if ("value" in el) {
            setValuePreservingCursor(el, attrValue);
          }
        } else if (target === "text") {
          if (el.textContent !== attrValue)
            el.textContent = attrValue;
        } else if (target === "html") {
          if (el.innerHTML !== attrValue)
            el.innerHTML = attrValue;
        } else if (target === "style") {
          runtime.reconcileStyle(el, result);
        } else if (target === "draggable") {
          const newVal = result ? "true" : "false";
          if (el.getAttribute("draggable") !== newVal) {
            el.setAttribute("draggable", newVal);
          }
        } else if (target === "dir") {
          if (el.getAttribute("dir") !== attrValue) {
            el.setAttribute("dir", attrValue);
          }
          if (document.documentElement.getAttribute("dir") !== attrValue) {
            document.documentElement.setAttribute("dir", attrValue);
          }
        } else {
          if (result === false || result === null || result === void 0) {
            if (el.hasAttribute(target))
              el.removeAttribute(target);
          } else {
            if (el.getAttribute(target) !== attrValue)
              el.setAttribute(target, attrValue);
          }
        }
      });
      if (cleanup)
        cleanupFns4.push(cleanup);
      if (target === "value" || target === "checked") {
        const eventName = getInputEventName(el, parsed);
        const inputHandler = (e) => {
          const { value: newValue } = readInputValue(el, e);
          runtime.evaluate(el, `${value} = $newValue`, { $newValue: newValue });
        };
        el.addEventListener(eventName, inputHandler);
        cleanupFns4.push(() => el.removeEventListener(eventName, inputHandler));
      }
      return () => cleanupFns4.forEach((fn) => fn());
    }
  };
  var bind_default = bindModule;

  // ux/src/modules/attributes/build.ts
  var build_exports = {};
  __export(build_exports, {
    default: () => build_default
  });
  init_debug();

  // ux/src/engine/scope.ts
  init_consts();

  // ux/src/engine/reflect.ts
  function createStorageProxy(storage) {
    const ITERATE_KEY2 = Symbol.for("iterate");
    return new Proxy(storage, {
      has(target, prop) {
        if (typeof prop === "string") {
          if (prop in target || typeof target[prop] === "function")
            return true;
          return target.getItem(prop) !== null;
        }
        return Reflect.has(target, prop);
      },
      get(target, prop) {
        if (prop === Symbol.unscopables)
          return void 0;
        if (typeof prop === "string") {
          if (prop === "getItem") {
            return (key) => {
              track(storage, key);
              return target.getItem(key);
            };
          }
          if (prop === "setItem") {
            return (key, value) => {
              const strVal = String(value);
              target.setItem(key, strVal);
              trigger(storage, key);
            };
          }
          if (prop === "removeItem") {
            return (key) => {
              target.removeItem(key);
              trigger(storage, key);
            };
          }
          if (prop === "clear") {
            return () => {
              target.clear();
              trigger(storage, ITERATE_KEY2);
            };
          }
          if (prop === "key") {
            return (index) => target.key(index);
          }
          if (prop === "length") {
            track(storage, "length");
            return target.length;
          }
          track(storage, prop);
          const item = target.getItem(prop);
          if (item !== null)
            return item;
          if (prop in target)
            return target[prop];
          return void 0;
        }
        return Reflect.get(target, prop);
      },
      set(target, prop, value) {
        if (typeof prop === "string") {
          if (typeof Storage.prototype[prop] === "function") {
            return false;
          }
          target.setItem(prop, String(value));
          trigger(storage, prop);
          return true;
        }
        return Reflect.set(target, prop, value);
      },
      deleteProperty(target, prop) {
        if (typeof prop === "string") {
          target.removeItem(prop);
          trigger(storage, prop);
          return true;
        }
        return Reflect.deleteProperty(target, prop);
      },
      ownKeys(target) {
        track(storage, ITERATE_KEY2);
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, prop) {
        return Reflect.getOwnPropertyDescriptor(target, prop);
      }
    });
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (e) => {
      if (typeof localStorage !== "undefined") {
        if (e.key) {
          trigger(localStorage, e.key);
        } else {
          trigger(localStorage, Symbol.for("iterate"));
        }
      }
    });
  }
  var reactiveLocalStorage = typeof localStorage !== "undefined" ? createStorageProxy(localStorage) : void 0;
  var reactiveSessionStorage = typeof sessionStorage !== "undefined" ? createStorageProxy(sessionStorage) : void 0;
  var DEFAULT_IDB_DATABASE = "nexus-store";
  var cachedIDB = null;
  var idbOpenLock = Promise.resolve();
  function openRawIDB(version, ensureStoreName) {
    return new Promise((resolve, reject) => {
      const req = version !== void 0 ? indexedDB.open(DEFAULT_IDB_DATABASE, version) : indexedDB.open(DEFAULT_IDB_DATABASE);
      req.onupgradeneeded = (e) => {
        const udb = e.target.result;
        if (ensureStoreName && !udb.objectStoreNames.contains(ensureStoreName)) {
          udb.createObjectStore(ensureStoreName);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          if (cachedIDB === db)
            cachedIDB = null;
        };
        db.onclose = () => {
          if (cachedIDB === db)
            cachedIDB = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }
  async function openAndEnsureStore(storeName) {
    if (typeof indexedDB === "undefined") {
      throw new Error("IndexedDB is not supported in this environment");
    }
    if (cachedIDB && cachedIDB.objectStoreNames.contains(storeName)) {
      return cachedIDB;
    }
    let resultDb;
    const run = async () => {
      if (cachedIDB && cachedIDB.objectStoreNames.contains(storeName)) {
        resultDb = cachedIDB;
        return;
      }
      if (!cachedIDB) {
        cachedIDB = await openRawIDB(void 0, storeName);
      }
      if (cachedIDB.objectStoreNames.contains(storeName)) {
        resultDb = cachedIDB;
        return;
      }
      const nextVersion = cachedIDB.version + 1;
      cachedIDB.close();
      cachedIDB = null;
      cachedIDB = await openRawIDB(nextVersion, storeName);
      resultDb = cachedIDB;
    };
    const next = idbOpenLock.then(run, run);
    idbOpenLock = next.catch(() => {
    });
    await next;
    return resultDb;
  }
  function createStoreOperations(storeName) {
    const ITERATE_KEY2 = Symbol.for("iterate");
    const runRead = async (op, map, fallback) => {
      const db = await openAndEnsureStore(storeName);
      return new Promise((resolve) => {
        try {
          const req = op(db.transaction(storeName, "readonly").objectStore(storeName));
          req.onsuccess = () => resolve(map(req.result));
          req.onerror = () => resolve(fallback);
        } catch {
          resolve(fallback);
        }
      });
    };
    const runWrite = async (op, onDone) => {
      const db = await openAndEnsureStore(storeName);
      return new Promise((resolve, reject) => {
        try {
          const tx = db.transaction(storeName, "readwrite");
          op(tx.objectStore(storeName));
          tx.oncomplete = () => {
            onDone();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        } catch (e) {
          reject(e);
        }
      });
    };
    const baseOps = {
      all: () => {
        track(baseOps, ITERATE_KEY2);
        return runRead((s) => s.getAll(), (r) => r || [], []);
      },
      keys: (prefix) => {
        track(baseOps, ITERATE_KEY2);
        return runRead((s) => s.getAllKeys(), (r) => {
          const raw = (r || []).map(String);
          return prefix ? raw.filter((k) => k.startsWith(prefix)) : raw;
        }, []);
      },
      list: (prefix) => baseOps.keys(prefix),
      get: (key) => {
        track(baseOps, String(key));
        return runRead((s) => s.get(key), (r) => r ?? null, null);
      },
      put: (item, key) => runWrite((store) => {
        if (store.keyPath) {
          if (key !== void 0 && typeof item === "object" && item !== null && typeof store.keyPath === "string" && !(store.keyPath in item)) {
            item[store.keyPath] = key;
          }
          store.put(item);
        } else {
          key !== void 0 ? store.put(item, key) : store.put(item);
        }
      }, () => {
        if (key !== void 0)
          trigger(baseOps, String(key));
        trigger(baseOps, ITERATE_KEY2);
      }),
      delete: (key) => runWrite((s) => s.delete(key), () => {
        trigger(baseOps, String(key));
        trigger(baseOps, ITERATE_KEY2);
      }),
      clear: () => runWrite((s) => s.clear(), () => trigger(baseOps, ITERATE_KEY2))
    };
    return new Proxy(baseOps, {
      set(target, prop, value) {
        if (typeof prop === "string" && !(prop in target)) {
          target.put(value, prop).catch(() => {
          });
          return true;
        }
        target[prop] = value;
        return true;
      }
    });
  }
  var cachedIDBProxy = null;
  function getIndexedDBProxy() {
    if (cachedIDBProxy)
      return cachedIDBProxy;
    if (typeof indexedDB === "undefined")
      return globalThis.indexedDB;
    const storeOpsCache = /* @__PURE__ */ new Map();
    cachedIDBProxy = new Proxy(globalThis.indexedDB, {
      get(target, prop) {
        if (typeof prop === "symbol" || prop in target) {
          const val = target[prop];
          return typeof val === "function" ? val.bind(target) : val;
        }
        if (typeof prop === "string") {
          if (!storeOpsCache.has(prop)) {
            storeOpsCache.set(prop, createStoreOperations(prop));
          }
          return storeOpsCache.get(prop);
        }
        return void 0;
      }
    });
    return cachedIDBProxy;
  }
  var globalFnProxyCache = /* @__PURE__ */ new WeakMap();
  function wrapGlobalFunction(fn, globalContext) {
    let proxy = globalFnProxyCache.get(fn);
    if (!proxy) {
      proxy = new Proxy(fn, {
        apply(target, thisArg, args) {
          const isScopeReceiver = thisArg == null || thisArg === proxy || thisArg !== globalContext && typeof thisArg === "object" && !(typeof Window !== "undefined" && thisArg instanceof Window);
          return Reflect.apply(target, isScopeReceiver ? globalContext : thisArg, args);
        },
        construct(target, args, newTarget) {
          return Reflect.construct(target, args, newTarget === proxy ? target : newTarget);
        },
        get(target, prop) {
          if (prop === "prototype")
            return target.prototype;
          const val = Reflect.get(target, prop);
          return typeof val === "function" ? val.bind(target) : val;
        }
      });
      globalFnProxyCache.set(fn, proxy);
    }
    return proxy;
  }
  var BLOCKED_GLOBAL_KEYS = /* @__PURE__ */ new Set([
    "eval",
    "Function",
    "AsyncFunction",
    "GeneratorFunction",
    "AsyncGeneratorFunction",
    "__proto__",
    "prototype",
    "constructor"
  ]);
  var defaultReflectProxy = null;
  function createReflectProxy(_runtime, _el) {
    if (defaultReflectProxy)
      return defaultReflectProxy;
    defaultReflectProxy = new Proxy({}, {
      has(_, key) {
        if (typeof key !== "string" || BLOCKED_GLOBAL_KEYS.has(key))
          return false;
        return key === "localStorage" || key === "sessionStorage" || key === "indexedDB" || key === "fetch" || key in globalThis;
      },
      get(_, key) {
        if (typeof key !== "string" || BLOCKED_GLOBAL_KEYS.has(key))
          return void 0;
        if (key === "localStorage")
          return reactiveLocalStorage || (typeof localStorage !== "undefined" ? localStorage : void 0);
        if (key === "sessionStorage")
          return reactiveSessionStorage || (typeof sessionStorage !== "undefined" ? sessionStorage : void 0);
        if (key === "indexedDB")
          return getIndexedDBProxy();
        if (key === "fetch")
          return typeof globalThis.fetch === "function" ? wrapGlobalFunction(globalThis.fetch, globalThis) : void 0;
        if (key in globalThis) {
          const val = globalThis[key];
          return typeof val === "function" ? wrapGlobalFunction(val, globalThis) : val;
        }
        return void 0;
      },
      set(_, key, value) {
        if (typeof key === "string" && !BLOCKED_GLOBAL_KEYS.has(key) && key in globalThis) {
          globalThis[key] = value;
          return true;
        }
        return false;
      }
    });
    return defaultReflectProxy;
  }

  // ux/src/engine/scope.ts
  var frameDataStackCache = /* @__PURE__ */ new WeakMap();
  function getDataStack(element) {
    const currentFrame = getEvalFrame();
    const cached = frameDataStackCache.get(element);
    if (cached && cached.frame === currentFrame) {
      return cached.stack;
    }
    const stack = [];
    let curr = element;
    while (curr) {
      if (curr !== element) {
        const cachedAncestor = frameDataStackCache.get(curr);
        if (cachedAncestor && cachedAncestor.frame === currentFrame) {
          stack.push(...cachedAncestor.stack);
          break;
        }
      }
      const enhanced = curr;
      if (enhanced[DATA_STACK_KEY] && enhanced[DATA_STACK_KEY].length > 0) {
        stack.push(...enhanced[DATA_STACK_KEY]);
        break;
      }
      if (enhanced[LOCAL_SCOPES_KEY] && enhanced[LOCAL_SCOPES_KEY].length > 0) {
        stack.push(...enhanced[LOCAL_SCOPES_KEY]);
      }
      if (typeof ShadowRoot !== "undefined" && curr instanceof ShadowRoot) {
        curr = curr.host;
      } else {
        const parent = curr.parentElement || curr.parentNode || curr.__scopeParent;
        if (typeof ShadowRoot !== "undefined" && parent instanceof ShadowRoot) {
          const shadow = parent;
          if (shadow[LOCAL_SCOPES_KEY] && shadow[LOCAL_SCOPES_KEY].length > 0) {
            stack.push(...shadow[LOCAL_SCOPES_KEY]);
          } else if (shadow[DATA_STACK_KEY] && shadow[DATA_STACK_KEY].length > 0) {
            stack.push(...shadow[DATA_STACK_KEY]);
          }
          curr = parent.host;
        } else if (typeof DocumentFragment !== "undefined" && parent instanceof DocumentFragment) {
          curr = parent.host || curr.__scopeParent || null;
        } else {
          curr = parent;
        }
      }
    }
    frameDataStackCache.set(element, { frame: currentFrame, stack });
    return stack;
  }
  function addScopeToNode(element, data, referenceNode) {
    const node = element;
    if (!node[LOCAL_SCOPES_KEY]) {
      node[LOCAL_SCOPES_KEY] = [];
    }
    node[LOCAL_SCOPES_KEY].unshift(data);
    if (referenceNode && !node.parentElement) {
      node.__scopeParent = referenceNode;
    }
    advanceEvalFrame();
    return () => {
      if (node[LOCAL_SCOPES_KEY]) {
        node[LOCAL_SCOPES_KEY] = node[LOCAL_SCOPES_KEY].filter((item) => item !== data);
        if (node[LOCAL_SCOPES_KEY].length === 0) {
          delete node[LOCAL_SCOPES_KEY];
        }
      }
      advanceEvalFrame();
    };
  }
  function disposeScope(target) {
    if (Array.isArray(target)) {
      for (const fn of target) {
        try {
          fn();
        } catch (err) {
          console.error("Error disposing scope:", err);
        }
      }
      target.length = 0;
      return;
    }
    if (target) {
      const node = target;
      if (node[LOCAL_SCOPES_KEY]) {
        delete node[LOCAL_SCOPES_KEY];
      }
      if (node[DATA_STACK_KEY]) {
        delete node[DATA_STACK_KEY];
      }
    }
    advanceEvalFrame();
  }
  var scopeProviderRegistry = /* @__PURE__ */ new Map();
  function registerScopeProvider(key, provider) {
    scopeProviderRegistry.set(key, provider);
  }
  function hasScopeProvider(key) {
    return scopeProviderRegistry.has(key);
  }
  function resolveScopeProvider(key, el, runtime) {
    const provider = scopeProviderRegistry.get(key);
    return provider ? provider(el, runtime) : void 0;
  }
  function parseGhostKeys(expression) {
    const ghostKeys = [];
    const typeHints = {};
    const trimmed = expression.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("({"))
      return { ghostKeys, typeHints };
    const start = trimmed.indexOf("{");
    let i = start + 1;
    const len = trimmed.length;
    while (i < len) {
      while (i < len && /\s/.test(trimmed[i]))
        i++;
      let key = "";
      if (trimmed[i] === '"' || trimmed[i] === "'") {
        const quote = trimmed[i++];
        while (i < len && trimmed[i] !== quote)
          key += trimmed[i++];
        i++;
      } else {
        while (i < len && /[\w$]/.test(trimmed[i]))
          key += trimmed[i++];
      }
      if (!key)
        break;
      while (i < len && /[\s:]/.test(trimmed[i]))
        i++;
      let value = "";
      let depth = 0;
      let inString = null;
      while (i < len) {
        const ch = trimmed[i];
        if (inString) {
          if (ch === "\\") {
            value += ch + (trimmed[i + 1] || "");
            i += 2;
            continue;
          }
          if (ch === inString)
            inString = null;
          value += ch;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          inString = ch;
          value += ch;
          i++;
          continue;
        }
        if (ch === "{" || ch === "[" || ch === "(") {
          depth++;
          value += ch;
          i++;
          continue;
        }
        if (ch === "}" || ch === "]" || ch === ")") {
          if (depth === 0)
            break;
          depth--;
          value += ch;
          i++;
          continue;
        }
        if (ch === "," && depth === 0) {
          i++;
          break;
        }
        value += ch;
        i++;
      }
      const valToken = value.trim();
      if (key) {
        ghostKeys.push(key);
        if (valToken.startsWith("true") || valToken.startsWith("false"))
          typeHints[key] = "boolean";
        else if (/^-?\d/.test(valToken))
          typeHints[key] = "number";
        else if (/^['"`]/.test(valToken))
          typeHints[key] = "string";
        else if (valToken.startsWith("[") || valToken.startsWith("{"))
          typeHints[key] = "object";
      }
    }
    return { ghostKeys, typeHints };
  }
  function createScopeProxy(stateRef, onSet, _onTrigger) {
    return new Proxy({}, {
      has(_, key) {
        const target = stateRef.value;
        if (typeof key === "string" && !target?.__v_isReactive)
          track(target, key);
        return Reflect.has(target, key);
      },
      get(_, key) {
        const target = stateRef.value;
        if (typeof key === "string" && !target?.__v_isReactive)
          track(target, key);
        return Reflect.get(target, key);
      },
      set(_, key, value) {
        const target = stateRef.value;
        const isReactiveTarget = Boolean(target?.__v_isReactive);
        const hadKey = typeof key === "string" && Reflect.has(target, key);
        const oldVal = Reflect.get(target, key);
        const res = Reflect.set(target, key, value);
        if (hadKey && Object.is(oldVal, value)) {
          return res;
        }
        if (typeof key === "string" && !isReactiveTarget) {
          trigger(target, key);
          if (!hadKey)
            trigger(target, Symbol.for("iterate"));
        }
        if (onSet)
          onSet(key, value);
        return res;
      },
      ownKeys() {
        const target = stateRef.value;
        if (!target?.__v_isReactive)
          track(target, Symbol.for("iterate"));
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(_, key) {
        const target = stateRef.value;
        return Reflect.getOwnPropertyDescriptor(target, key);
      }
    });
  }
  var elementScopeCache = /* @__PURE__ */ new WeakMap();
  var JS_BUILTIN_GLOBALS = /* @__PURE__ */ new Set([
    "Math",
    "Number",
    "String",
    "Boolean",
    "Array",
    "Object",
    "Date",
    "RegExp",
    "JSON",
    "console",
    "parseInt",
    "parseFloat",
    "isNaN",
    "isFinite",
    "undefined",
    "NaN",
    "Infinity",
    "window",
    "document",
    "globalThis",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet",
    "Promise",
    "Symbol",
    "Error",
    "TypeError",
    "RangeError"
  ]);
  function getElementScope(el, runtime, initialExtras) {
    const hasExtras = initialExtras && Object.keys(initialExtras).length > 0;
    if (!hasExtras) {
      const cached = elementScopeCache.get(el);
      if (cached)
        return cached;
    }
    const reflectProxy = createReflectProxy(runtime, typeof Element !== "undefined" && el instanceof Element ? el : void 0);
    const resolveStack = () => getDataStack(el);
    const proxy = new Proxy({}, {
      has(target, key) {
        if (key === Symbol.unscopables)
          return false;
        if (typeof key === "string")
          return true;
        return Reflect.has(target, key);
      },
      get(target, key) {
        if (key === Symbol.unscopables)
          return void 0;
        if (typeof key === "string") {
          if (JS_BUILTIN_GLOBALS.has(key)) {
            const val = globalThis[key];
            if (val !== void 0)
              return val;
          }
          if (initialExtras && key in initialExtras) {
            return initialExtras[key];
          }
          if (hasScopeProvider(key)) {
            return resolveScopeProvider(key, el, runtime);
          }
          const dataStack = resolveStack();
          for (const data of dataStack) {
            if (key in data) {
              return runtime.unref(data[key]);
            }
          }
          const globalSignals = runtime.globalSignals();
          if (key in globalSignals) {
            return runtime.unref(globalSignals[key]);
          }
          const globalActions = runtime.globalActions();
          if (key in globalActions) {
            return globalActions[key];
          }
          if (key !== "fetch" && key in runtime) {
            return runtime[key];
          }
          if (key in reflectProxy) {
            return reflectProxy[key];
          }
        }
        return Reflect.get(target, key);
      },
      set(target, key, value) {
        if (typeof key === "string") {
          if (initialExtras && key in initialExtras) {
            initialExtras[key] = value;
            return true;
          }
          const dataStack = resolveStack();
          for (const data of dataStack) {
            if (key in data) {
              data[key] = value;
              return true;
            }
          }
          const globalSignals = runtime.globalSignals();
          if (key in globalSignals) {
            globalSignals[key] = value;
            return true;
          }
          if (dataStack.length > 0) {
            dataStack[0][key] = value;
            return true;
          }
          if (key in reflectProxy) {
            reflectProxy[key] = value;
            return true;
          }
          globalSignals[key] = value;
          return true;
        }
        return Reflect.set(target, key, value);
      }
    });
    if (!hasExtras) {
      elementScopeCache.set(el, proxy);
    }
    return proxy;
  }

  // ux/src/engine/utils/styles.ts
  function minifyCSS(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{:;,>+~])\s*/g, "$1").replace(/;}/g, "}").trim();
  }
  function ensureAdoptedStylesheet(css, ref2, root) {
    if (typeof CSSStyleSheet === "undefined")
      return void 0;
    if (!ref2.sheet) {
      ref2.sheet = new CSSStyleSheet();
      ref2.sheet.replaceSync(minifyCSS(css));
    }
    const sheet = ref2.sheet;
    const targetRoot = root && "adoptedStyleSheets" in root ? root : null;
    if (targetRoot) {
      if (!targetRoot.adoptedStyleSheets.includes(sheet)) {
        targetRoot.adoptedStyleSheets = [...targetRoot.adoptedStyleSheets, sheet];
      }
    }
    if (typeof document !== "undefined" && "adoptedStyleSheets" in document) {
      if (!document.adoptedStyleSheets.includes(sheet)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
    }
    return sheet;
  }

  // ux/src/modules/attributes/build.ts
  var BUILD_STORE = "builds";
  async function writeToIDB(key, data, meta) {
    await getIndexedDBProxy()[BUILD_STORE].put({ id: key, data, meta, updatedAt: Date.now() }, key);
  }
  function minifyJS(js) {
    let out = "";
    let i = 0;
    let q = null;
    let esc = false;
    while (i < js.length) {
      const ch = js[i];
      if (esc) {
        out += ch;
        esc = false;
        i++;
        continue;
      }
      if (q) {
        out += ch;
        if (ch === "\\")
          esc = true;
        else if (ch === q)
          q = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        q = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === "/" && js[i + 1] === "/") {
        i += 2;
        while (i < js.length && js[i] !== "\n")
          i++;
        continue;
      }
      if (ch === "/" && js[i + 1] === "*") {
        const end = js.indexOf("*/", i + 2);
        i = end === -1 ? js.length : end + 2;
        continue;
      }
      out += ch;
      i++;
    }
    return out.replace(/\s+/g, " ").trim();
  }
  function collectStyles(root, shouldMinify) {
    const sheets = [];
    const managedRules = stylesheet.collectRules();
    if (managedRules)
      sheets.push(managedRules);
    document.querySelectorAll("head style").forEach((style) => {
      if (style.textContent)
        sheets.push(style.textContent);
    });
    root.querySelectorAll("style").forEach((style) => {
      if (style.textContent)
        sheets.push(style.textContent);
    });
    const combined = sheets.join("\n\n");
    return shouldMinify ? minifyCSS(combined) : combined;
  }
  function collectScripts(root, shouldMinify) {
    const scripts = [];
    root.querySelectorAll("script:not([src])").forEach((script) => {
      if (script.textContent)
        scripts.push(script.textContent);
    });
    const combined = scripts.join("\n\n");
    return shouldMinify ? minifyJS(combined) : combined;
  }
  function serializeDOM(root) {
    const clone = root.cloneNode(true);
    clone.querySelectorAll("[data-nexus-loading]").forEach((el) => el.removeAttribute("data-nexus-loading"));
    clone.querySelectorAll("[data-nexus-ready]").forEach((el) => el.removeAttribute("data-nexus-ready"));
    clone.querySelectorAll(".nexus-loading").forEach((el) => el.classList.remove("nexus-loading"));
    clone.querySelectorAll(".nexus-ready").forEach((el) => el.classList.remove("nexus-ready"));
    clone.querySelectorAll('[class=""]').forEach((el) => el.removeAttribute("class"));
    return clone.innerHTML;
  }
  function buildStandaloneDocument(htmlContent, styles, scripts, config, title) {
    const nexusSrc = config.nexusSrc || "https://cdn.nexus-ux.dev/nexus-ux.js";
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <script type="module" src="${nexusSrc}"><\/script>
${styles ? `    <style>
${styles}
    </style>` : ""}
</head>
<body data-init>
${htmlContent}
${scripts ? `<script>
${scripts}
<\/script>` : ""}
</body>
</html>`;
  }
  var buildModule = {
    name: "build",
    attribute: "build",
    handle: (el, expression, runtime) => {
      const doBuild = async () => {
        let config;
        try {
          const evaluated = runtime.evaluate(el, expression);
          if (typeof evaluated === "string") {
            config = { target: evaluated };
          } else if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else {
            throw new Error("Invalid build configuration");
          }
        } catch (e) {
          reportError(new Error(`Build: Failed to evaluate configuration: ${e}`), el);
          return { success: false, error: String(e) };
        }
        if (!config.target) {
          reportError(new Error("Build: Missing target URI"), el);
          return { success: false, error: "Missing target URI" };
        }
        const shouldMinify = config.minify ?? false;
        const includeStyles = config.includeStyles ?? true;
        const includeScripts = config.includeScripts ?? true;
        const standalone = config.standalone ?? true;
        try {
          const scopeSelector = config.scope || "html";
          const scopeRoot = scopeSelector === "html" ? document.documentElement : document.querySelector(scopeSelector) || document.documentElement;
          const htmlContent = serializeDOM(scopeRoot);
          const styles = includeStyles ? collectStyles(scopeRoot, shouldMinify) : "";
          const scripts = includeScripts ? collectScripts(scopeRoot, shouldMinify) : "";
          let output;
          if (standalone) {
            const title = document.title || "Nexus-UX Application";
            output = buildStandaloneDocument(htmlContent, styles, scripts, config, title);
          } else {
            output = htmlContent;
          }
          const targetKey = config.target.replace(/^idb:\/\//, "");
          await writeToIDB(targetKey, output, {
            builtAt: Date.now(),
            scope: config.scope || "html",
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
      runtime.setGlobalSignal("$build", doBuild);
      return () => {
        if (runtime.globalSignals().$build === doBuild) {
          runtime.setGlobalSignal("$build", void 0);
        }
      };
    }
  };
  var build_default = buildModule;

  // ux/src/modules/attributes/class.ts
  var class_exports = {};
  __export(class_exports, {
    default: () => class_default
  });
  var classModule = {
    name: "class",
    attribute: "class",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-class", runtime, el);
      if (!parsed)
        return;
      return runtime.bind(el, value, (result) => {
        if (parsed.argument) {
          if (result) {
            stylesheet.adoptClass(parsed.argument, el, runtime);
            el.classList.add(parsed.argument);
          } else {
            el.classList.remove(parsed.argument);
          }
        } else {
          runtime.reconcileClass(el, result);
        }
      });
    }
  };
  var class_default = classModule;

  // ux/src/modules/attributes/component.ts
  var component_exports = {};
  __export(component_exports, {
    BaseComponent: () => BaseComponent,
    default: () => component_default,
    hydrateChildrenCooperative: () => hydrateChildrenCooperative
  });
  init_consts();
  init_debug();
  async function hydrateChildrenCooperative(root, runtime, isCancelled) {
    const children = Array.from(root.children);
    const budgetMs = scheduler.getSliceBudgetMs();
    let sliceStart = performance.now();
    for (let i = 0; i < children.length; i++) {
      if (isCancelled())
        return false;
      const child = children[i];
      if (child instanceof HTMLElement || child instanceof SVGElement) {
        runtime.processElement(child);
      }
      if (i + 1 < children.length && performance.now() - sliceStart >= budgetMs) {
        await scheduler.yieldToMain();
        if (isCancelled())
          return false;
        sliceStart = performance.now();
      }
    }
    return !isCancelled();
  }
  var ElementBase = typeof HTMLElement !== "undefined" ? HTMLElement : class {
  };
  var BaseComponent = class extends ElementBase {
    root;
    internals;
    _templateContent;
    _styles;
    _scripts;
    _cleanupFunctions = [];
    _componentSrc = null;
    _isRendered = false;
    constructor(isShadowDOM) {
      super();
      if (isShadowDOM) {
        this.root = this.attachShadow({ mode: "open" });
      } else {
        this.root = this;
      }
      if (typeof this.attachInternals === "function") {
        try {
          this.internals = this.attachInternals();
        } catch {
        }
      }
    }
    connectedCallback() {
      this._isRendered = true;
    }
    disconnectedCallback() {
      this._cleanupFunctions.forEach((fn) => fn());
      this._cleanupFunctions = [];
    }
    registerCleanup(fn) {
      this._cleanupFunctions.push(fn);
    }
  };
  function clearComponentRoot(root) {
    disposeNodes(Array.from(root.childNodes));
  }
  function executeComponentScripts(container) {
    try {
      const scripts = Array.from(container.querySelectorAll("script"));
      for (const oldScript of scripts) {
        if (isScriptExecuted(oldScript))
          continue;
        if (oldScript.closest("[data-ignore], [data-markdown], pre, code"))
          continue;
        const newScript = createActivatedScript(oldScript);
        if (!newScript)
          continue;
        if (oldScript.closest("head") || !oldScript.parentNode) {
          document.head.appendChild(newScript);
          oldScript.remove();
        } else {
          oldScript.parentNode.replaceChild(newScript, oldScript);
        }
      }
    } catch (err) {
      console.warn("[Nexus Component] Failed to execute component scripts:", err);
    }
  }
  function extractResourceMetadata(htmlText, path, runtime) {
    const meta = {};
    if (!htmlText || typeof htmlText !== "string")
      return meta;
    try {
      const fmMatch = htmlText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      let hasFmTitle = false;
      if (fmMatch) {
        const lines = fmMatch[1].split(/\r?\n/);
        for (const l of lines) {
          const idx = l.indexOf(":");
          if (idx > 0) {
            const k = l.substring(0, idx).trim().toLowerCase();
            const v = l.substring(idx + 1).trim().replace(/^['"]|['"]$/g, "");
            meta[k] = v;
            if (k === "title")
              hasFmTitle = true;
          }
        }
      }
      if (!hasFmTitle) {
        const parser = new DOMParser();
        const parsedDoc = parser.parseFromString(htmlText, "text/html");
        const titles = Array.from(parsedDoc.querySelectorAll("title"));
        const titleEl = titles.find((t) => !t.closest("svg"));
        if (titleEl && titleEl.textContent) {
          meta.title = titleEl.textContent.trim();
        }
        parsedDoc.querySelectorAll("meta").forEach((metaEl) => {
          const key = metaEl.getAttribute("name") || metaEl.getAttribute("property");
          const content = metaEl.getAttribute("content");
          if (key && content && !meta[key]) {
            meta[key] = content.trim();
          }
        });
      }
      const globals = runtime.globalSignals ? runtime.globalSignals() : {};
      if (globals) {
        const norm = path.startsWith("/") ? path : "/" + path;
        const unnorm = path.startsWith("/") ? path.slice(1) : path;
        const curMeta = globals.meta || {};
        const nextMeta = {
          ...curMeta,
          [path]: meta,
          [norm]: meta,
          [unnorm]: meta
        };
        if (runtime.setGlobalSignal) {
          runtime.setGlobalSignal("meta", nextMeta);
        }
        const routerState = globals.router || globals.appRouter;
        if (routerState) {
          routerState.meta = nextMeta;
          if (Array.isArray(routerState.routes)) {
            const routeRecord = routerState.routes.find((r) => r.path === path || r.path === norm || r.path === unnorm);
            if (routeRecord) {
              routeRecord.meta = { ...routeRecord.meta || {}, ...meta };
            }
          }
        }
      }
    } catch (e) {
      console.error(`[Component] Failed to extract metadata for ${path}:`, e);
    }
    return meta;
  }
  function ensureCustomElementRegistered(tagName) {
    if (typeof customElements === "undefined")
      return;
    const tag = tagName.toLowerCase();
    if (tag.includes("-") && !customElements.get(tag)) {
      try {
        customElements.define(
          tag,
          class extends BaseComponent {
            constructor() {
              super();
            }
          }
        );
      } catch {
      }
    }
  }
  function createInheritedShadowScope(host, ctx) {
    return new Proxy(ctx, {
      has(target, key) {
        if (key in target)
          return true;
        return getDataStack(host).some((scope) => key in scope);
      },
      get(target, key) {
        if (key in target)
          return Reflect.get(target, key);
        const stack = getDataStack(host);
        for (const scope of stack) {
          if (key in scope)
            return scope[key];
        }
        return void 0;
      },
      set(target, key, value) {
        const stack = getDataStack(host);
        for (const scope of stack) {
          if (key in scope) {
            scope[key] = value;
            return true;
          }
        }
        return Reflect.set(target, key, value);
      },
      ownKeys(target) {
        const keys = new Set(Reflect.ownKeys(target));
        for (const scope of getDataStack(host)) {
          for (const k of Object.keys(scope))
            keys.add(k);
        }
        return Array.from(keys);
      },
      getOwnPropertyDescriptor(target, key) {
        if (key in target)
          return Reflect.getOwnPropertyDescriptor(target, key);
        for (const scope of getDataStack(host)) {
          if (key in scope) {
            return {
              configurable: true,
              enumerable: true,
              writable: true,
              value: scope[key]
            };
          }
        }
        return void 0;
      }
    });
  }
  var componentModule = {
    name: "component",
    attribute: "component",
    handle: (el, value, runtime) => {
      try {
        if (el.hasAttribute("data-route"))
          return;
        if (el.hasAttribute("data-nx-cmp-done"))
          return;
        if (el.__component_init)
          return;
        el.__component_init = true;
        ensureCustomElementRegistered(el.tagName);
        const componentState = runtime.reactive({
          isConnected: false,
          isLoading: false,
          hasError: false,
          errorMessage: "",
          templateContent: "",
          meta: {}
        });
        const ctx = componentState;
        ctx.element = el;
        el[COMPONENT_CONTEXT_KEY] = ctx;
        let tabObj = null;
        const isTabOutlet = el.tagName.toLowerCase() === "tab-content";
        if (isTabOutlet) {
          const dataStack = getDataStack(el);
          for (const scope of dataStack) {
            if (scope && typeof scope === "object" && "tab" in scope) {
              const t = scope.tab;
              if (t && typeof t === "object") {
                tabObj = t;
                if (tabObj.linkedContent !== componentState) {
                  tabObj.linkedContent = componentState;
                }
              }
              break;
            }
          }
        }
        const scopeCleanup = addScopeToNode(el, ctx);
        let __lastPath;
        let __loadSeq = 0;
        const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
          let config;
          const evaluated = runtime.evaluate(el, value);
          if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            try {
              config = JSON.parse(evaluated);
            } catch {
              config = { path: evaluated };
            }
          } else {
            return;
          }
          if (!config.path || config.path === "none" || config.path === "undefined" || config.path === "null")
            return;
          if (config.path === __lastPath)
            return;
          const previousPath = __lastPath;
          __lastPath = config.path;
          const currentSeq = ++__loadSeq;
          const load = async () => {
            componentState.isLoading = true;
            componentState.hasError = false;
            if (isTabOutlet && tabObj && typeof tabObj === "object") {
              if (tabObj.isLoading !== true) {
                tabObj.isLoading = true;
              }
              if (tabObj.linkedContent !== componentState) {
                tabObj.linkedContent = componentState;
              }
            }
            try {
              let html = "";
              let targetPath = config.path.trim();
              if (targetPath.startsWith("'") && targetPath.endsWith("'") || targetPath.startsWith('"') && targetPath.endsWith('"')) {
                targetPath = targetPath.slice(1, -1).trim();
              }
              if (targetPath.startsWith("<")) {
                html = targetPath;
              } else if (targetPath.startsWith("#")) {
                const rootNode = el.getRootNode();
                const template = (rootNode?.querySelector ? rootNode.querySelector(targetPath) : null) || document.querySelector(targetPath);
                if (!template)
                  throw new Error(`Template ${targetPath} not found`);
                html = template.innerHTML;
              } else {
                const result = await cacheEngine.fetchWithCache(targetPath, {
                  storage: "session",
                  responseType: "text",
                  onUpdate: (fresh) => {
                    if (currentSeq !== __loadSeq)
                      return;
                    if (typeof fresh === "string" && fresh !== componentState.templateContent) {
                      componentState.templateContent = fresh;
                      const extracted2 = extractResourceMetadata(fresh, targetPath, runtime);
                      componentState.meta = extracted2;
                      if (tabObj && extracted2) {
                        tabObj.meta = { ...tabObj.meta || {}, ...extracted2 };
                      }
                    }
                  }
                });
                html = typeof result === "string" ? result : String(result);
              }
              if (currentSeq !== __loadSeq)
                return;
              const rawText = html;
              const isMarkdown = targetPath.endsWith(".md") || targetPath.endsWith(".markdown");
              if (isMarkdown) {
                const fmMatch = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
                let cleanMd = rawText;
                if (fmMatch) {
                  cleanMd = rawText.slice(fmMatch[0].length).trim();
                }
                const escapedMd = cleanMd.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                html = `<div style="padding: 1.5rem; max-width: 64rem; margin-inline: auto;"><article data-markdown>${escapedMd}</article></div>`;
              } else if (rawText.includes("<!DOCTYPE") || rawText.includes("data-init") && el.tagName.toLowerCase() !== "html") {
                throw new Error(`Invalid component fragment returned for "${targetPath}": received full HTML shell.`);
              } else if (!rawText.includes("<html") && !rawText.includes("<body")) {
                html = rawText.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "").trim();
              }
              if (runtime.isDevMode) {
                /* @__PURE__ */ console.log(`[Component] Template loaded for <${el.tagName}>, length: ${html.length}`);
              }
              componentState.templateContent = html;
              const extracted = extractResourceMetadata(rawText, config.path, runtime);
              componentState.meta = extracted;
              if (tabObj && extracted && (extracted.title || extracted.icon)) {
                tabObj.meta = { ...tabObj.meta || {}, ...extracted };
              }
              const isPathChange = previousPath !== void 0 && previousPath !== targetPath;
              if (isPathChange) {
                const targetRoot = config.shadowrootmode ? el.shadowRoot : el;
                if (targetRoot)
                  clearComponentRoot(targetRoot);
              }
              const isCancelled = () => currentSeq !== __loadSeq || !el.isConnected || !el.__component_init;
              if (isCancelled())
                return;
              let root = el;
              if (config.shadowrootmode) {
                root = el.shadowRoot || el.attachShadow({ mode: config.shadowrootmode });
                const scopeExpr = el.getAttribute("data-scope");
                let shadowScope;
                if (scopeExpr && scopeExpr.trim()) {
                  const declared = runtime.evaluate(el, scopeExpr);
                  shadowScope = Object.assign(/* @__PURE__ */ Object.create(null), ctx, declared && typeof declared === "object" ? declared : {});
                } else {
                  shadowScope = createInheritedShadowScope(el, ctx);
                }
                root[DATA_STACK_KEY] = [shadowScope];
              }
              root[HYDRATING_KEY] = true;
              try {
                if (isPathChange)
                  root.innerHTML = html;
                else
                  runtime.morphDOM(root, html);
                stylesheet.adoptElementSubtree(root);
                const completed = await hydrateChildrenCooperative(root, runtime, isCancelled);
                if (!completed)
                  return;
                executeComponentScripts(root);
                if (!config.shadowrootmode)
                  el.setAttribute("data-nx-cmp-done", "true");
              } finally {
                delete root[HYDRATING_KEY];
              }
              const focusable = root.querySelector("[autofocus], [data-autofocus]");
              if (focusable instanceof HTMLElement) {
                focusable.focus();
              }
            } catch (e) {
              componentState.hasError = true;
              componentState.errorMessage = errMsg(e);
              initError("component", componentState.errorMessage, el, value);
              if (config.fallback) {
                const fb = runtime.evaluate(el, config.fallback);
                runtime.morphDOM(el, String(fb));
              }
            } finally {
              if (currentSeq === __loadSeq) {
                componentState.isLoading = false;
                if (isTabOutlet && tabObj && typeof tabObj === "object") {
                  if (tabObj.isLoading !== false) {
                    tabObj.isLoading = false;
                  }
                  if (componentState.meta?.title && (!tabObj.meta || !tabObj.meta.title)) {
                    tabObj.meta = Object.assign(tabObj.meta || {}, { title: componentState.meta.title });
                  }
                  if (componentState.meta?.icon && (!tabObj.meta || !tabObj.meta.icon)) {
                    tabObj.meta = Object.assign(tabObj.meta || {}, { icon: componentState.meta.icon });
                  }
                }
              }
            }
          };
          load();
        });
        return () => {
          __loadSeq++;
          delete el[HYDRATING_KEY];
          if (el.shadowRoot) {
            delete el.shadowRoot[HYDRATING_KEY];
            clearComponentRoot(el.shadowRoot);
          }
          effectCleanup?.();
          scopeCleanup?.();
          teardownSubtree(el, false);
          delete el.__component_init;
          if (el instanceof BaseComponent) {
            el.disconnectedCallback();
          }
        };
      } catch (e) {
        initError(
          "component",
          `Failed to init component: ${errMsg(e)}`,
          el,
          value
        );
      }
    }
  };
  var component_default = componentModule;

  // ux/src/modules/attributes/computed.ts
  var computed_exports = {};
  __export(computed_exports, {
    default: () => computed_default
  });
  var attrComputedStateMap = /* @__PURE__ */ new WeakMap();
  var computedModule = {
    name: "computed",
    attribute: "computed",
    metadata: { after: ["signal"] },
    handle: (el, value, runtime, parsedAttr) => {
      const computedCleanup = [];
      const isGlobal = el.hasAttribute("data-computed_global") || !!parsedAttr?.modifiers?.includes("global");
      const propArg = parsedAttr?.argument;
      if (!propArg && el.hasAttribute("data-computed")) {
        const { ghostKeys } = parseGhostKeys(value);
        const initialGhostState = {};
        ghostKeys.forEach((key) => initialGhostState[key] = void 0);
        const stateRef = unifiedRef(initialGhostState);
        const scopeProxy = createScopeProxy(stateRef);
        const addCleanup = addScopeToNode(el, scopeProxy);
        computedCleanup.push(() => {
          addCleanup();
          stateRef.dispose();
        });
        let activeWatchers = [];
        computedCleanup.push(() => {
          activeWatchers.forEach((stop2) => stop2());
          activeWatchers = [];
        });
        const effectCleanup = runtime.bind(el, value || "{}", (computedDefs) => {
          activeWatchers.forEach((stop2) => stop2());
          activeWatchers = [];
          if (typeof computedDefs === "object" && computedDefs !== null) {
            runtime.untrack(() => {
              Object.entries(computedDefs).forEach(([propName, getter]) => {
                if (typeof getter !== "function")
                  return;
                const computedVal = unifiedComputed(() => {
                  try {
                    return getter();
                  } catch (e) {
                    if (runtime.isDevMode)
                      runtime.warn(`[Computed Error] Failed to evaluate getter for "${propName}":`, e);
                    return null;
                  }
                }, propName);
                const stopWatch = runtime.watch(computedVal, (val) => {
                  stateRef.value[propName] = val;
                }, { immediate: true });
                activeWatchers.push(() => {
                  stopWatch();
                  computedVal.stop?.();
                });
              });
            });
          }
        });
        if (effectCleanup)
          computedCleanup.push(effectCleanup);
      }
      if (propArg) {
        let stateObj = attrComputedStateMap.get(el);
        if (!isGlobal && !stateObj) {
          const scopeId = el.id || `computed_${Math.random().toString(36).slice(2)}`;
          const attrStateRef = unifiedRef({}, `computed_${scopeId}`);
          const scopeProxy = createScopeProxy(attrStateRef);
          stateObj = attrStateRef.value;
          attrComputedStateMap.set(el, stateObj);
          const addCleanup = addScopeToNode(el, scopeProxy);
          computedCleanup.push(() => {
            addCleanup();
            attrStateRef.dispose();
          });
        }
        const expression = value;
        const computedVal = runtime.computed(() => {
          try {
            return runtime.evaluate(el, expression);
          } catch (e) {
            if (runtime.isDevMode)
              runtime.warn(`[Computed Error] Failed to evaluate expression for "${propArg}":`, e);
            return null;
          }
        });
        if (isGlobal || !stateObj) {
          const stopWatch = runtime.untrack(
            () => runtime.watch(computedVal, (val) => {
              runtime.setGlobalSignal(propArg, val);
            }, { immediate: true })
          );
          computedCleanup.push(() => {
            stopWatch();
            computedVal.stop?.();
          });
        } else {
          const targetState = stateObj;
          const stopWatch = runtime.untrack(
            () => runtime.watch(computedVal, (val) => {
              targetState[propArg] = val;
            }, { immediate: true })
          );
          computedCleanup.push(() => {
            stopWatch();
            computedVal.stop?.();
          });
        }
      }
      return () => {
        computedCleanup.forEach((c) => c());
      };
    }
  };
  var computed_default = computedModule;

  // ux/src/modules/attributes/debug.ts
  var debug_exports = {};
  __export(debug_exports, {
    default: () => debug_default
  });
  var debugModule = {
    name: "debug",
    attribute: "debug",
    handle: (el, value, runtime) => {
      const stack = getDataStack(el);
      console.group(`[Nexus Debug] Element:`, el);
      /* @__PURE__ */ console.log("Value:", value);
      /* @__PURE__ */ console.log("Data Stack:", stack);
      /* @__PURE__ */ console.log("Global Signals:", runtime.globalSignals());
      console.groupEnd();
      if (value) {
        try {
          const result = runtime.evaluate(el, value);
          /* @__PURE__ */ console.log(`[Nexus Debug] Expression "${value}" result:`, result);
        } catch (e) {
          console.error(`[Nexus Debug] Evaluation failed:`, e);
        }
      }
    }
  };
  var debug_default = debugModule;

  // ux/src/modules/attributes/drag.ts
  var drag_exports2 = {};
  __export(drag_exports2, {
    CONTAINER_SELECTOR: () => CONTAINER_SELECTOR,
    DragReorderEngine: () => DragReorderEngine,
    Draggable: () => Draggable,
    buildReorderContext: () => buildReorderContext,
    default: () => drag_default2,
    dragAttribute: () => dragAttribute,
    dragHandleAttribute: () => dragHandleAttribute,
    dragItemAttribute: () => dragItemAttribute,
    dragNoDragAttribute: () => dragNoDragAttribute,
    ensureDragStyles: () => ensureDragStyles,
    getClosestContainer: () => getClosestContainer,
    isContainerElement: () => isContainerElement
  });
  init_debug();

  // ux/src/engine/animation.ts
  async function flip(targets, changeCallback, options = {}) {
    const { duration = 300, easing = "ease-out" } = options;
    let targetArray = [];
    if (typeof targets === "string") {
      targetArray = Array.from(document.querySelectorAll(targets));
    } else if (targets instanceof Element) {
      targetArray = [targets];
    } else if (targets && (Array.isArray(targets) || typeof targets[Symbol.iterator] === "function")) {
      targetArray = Array.from(targets);
    }
    const initialRects = /* @__PURE__ */ new Map();
    targetArray.forEach((el) => {
      if (el && typeof el.getBoundingClientRect === "function") {
        initialRects.set(el, el.getBoundingClientRect());
      }
    });
    await changeCallback();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    targetArray.forEach((el) => {
      const initialRect = initialRects.get(el);
      if (!initialRect || !el || typeof el.getBoundingClientRect !== "function")
        return;
      const finalRect = el.getBoundingClientRect();
      const dx = initialRect.left - finalRect.left;
      const dy = initialRect.top - finalRect.top;
      if (dx !== 0 || dy !== 0) {
        if (typeof el.animate === "function") {
          el.animate([
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" }
          ], {
            duration,
            easing
          });
        } else {
          el.style.transition = "none";
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          el.offsetWidth;
          el.style.transition = `transform ${duration}ms ${easing}`;
          el.style.transform = "translate3d(0, 0, 0)";
          el.addEventListener(
            "transitionend",
            () => {
              el.style.transition = "";
              el.style.transform = "";
            },
            { once: true }
          );
        }
      }
    });
  }

  // ux/src/modules/attributes/drag.ts
  init_consts();

  // ux/src/modules/sprites/drag.ts
  var drag_exports = {};
  __export(drag_exports, {
    $drag: () => $drag,
    default: () => drag_default,
    dragSprite: () => dragSprite,
    dragState: () => dragState
  });
  var dragState = reactive({
    isDragging: false,
    activeItem: null,
    sourceList: "",
    targetList: "",
    fromIndex: -1,
    toIndex: -1
  });
  var $drag = {
    get isDragging() {
      return dragState.isDragging;
    },
    get activeItem() {
      return dragState.activeItem;
    },
    get sourceList() {
      return dragState.sourceList;
    },
    get targetList() {
      return dragState.targetList;
    },
    get fromIndex() {
      return dragState.fromIndex;
    },
    get toIndex() {
      return dragState.toIndex;
    },
    /** Programmatic in-place list reordering */
    move(list, fromIndex, toIndex) {
      if (!Array.isArray(list) || fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) {
        return list;
      }
      const [item] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, item);
      return list;
    },
    /** Programmatic cross-list transfer */
    transfer(fromList, toList, fromIndex, toIndex) {
      if (!Array.isArray(fromList) || !Array.isArray(toList) || fromIndex < 0 || fromIndex >= fromList.length) {
        return false;
      }
      const [item] = fromList.splice(fromIndex, 1);
      const dest = typeof toIndex === "number" && toIndex >= 0 ? toIndex : toList.length;
      toList.splice(dest, 0, item);
      return true;
    },
    /** Abort active drag */
    cancel() {
      dragState.isDragging = false;
      dragState.activeItem = null;
      dragState.sourceList = "";
      dragState.targetList = "";
      dragState.fromIndex = -1;
      dragState.toIndex = -1;
    }
  };
  var dragSprite = {
    name: "drag",
    key: "$drag",
    sprites: (_runtime) => $drag
  };
  var drag_default = dragSprite;

  // ux/src/modules/attributes/drag.ts
  var getListExpr = (c) => c.__dragListExpr || c.getAttribute("data-drag-container") || c.getAttribute("data-teleport_drop") || c.getAttribute("data-drag") || "";
  var sortOldIndices = (arr, desc = false) => (arr || []).slice().sort((a, b) => desc ? b.index - a.index : a.index - b.index);
  var cloneDragItem = (item, isClone) => isClone ? { ...item, id: `${item.id}-clone-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` } : item;
  var DRAG_CSS = `:is([data-drag-item],[data-drag]:not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container])){user-select:none;-webkit-user-select:none;touch-action:none;&:not([data-drag-handle]){cursor:grab;&:active{cursor:grabbing}}}@media (pointer:coarse){:is([data-drag-item],[data-drag]:not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container])):not([data-drag-handle]){touch-action:manipulation}}:is([data-drag-handle],.handle){cursor:grab;touch-action:none;&:active{cursor:grabbing}}[data-drag-nodrag]{cursor:default!important;touch-action:auto!important;pointer-events:auto!important}.draggable-drag,.drag-active{opacity:1!important;box-shadow:0 25px 50px -12px rgba(0,0,0,.35)!important;transform:scale(1.03)!important;cursor:grabbing!important;z-index:9999!important;pointer-events:none!important}.draggable-ghost,.drag-ghost{opacity:.4!important;pointer-events:none!important;border:2px dashed color-mix(in srgb,currentColor 25%,transparent)!important;background:color-mix(in srgb,currentColor 10%,transparent)!important}.draggable-chosen,.drag-chosen{cursor:grabbing!important;opacity:.85}.draggable-selected,[data-drag-item].selected{outline:2px solid var(--color-primary,#3b82f6)!important;outline-offset:2px!important}.draggable-swap-highlight{outline:2px dashed var(--color-warning,#f59e0b)!important;outline-offset:2px!important;transition:outline .15s!important}`;
  var dragSheetRef = { sheet: null };
  function ensureDragStyles(root) {
    ensureAdoptedStylesheet(DRAG_CSS, dragSheetRef, root);
  }
  if (typeof document !== "undefined") {
    ensureDragStyles();
  }
  var CONTAINER_SELECTOR = "[data-drag], [data-drag-container], [data-teleport_drop], [data-teleport\\:drop]";
  function isContainerElement(el) {
    if (!el)
      return false;
    if (el.hasAttribute("data-drag-item"))
      return false;
    if (el.hasAttribute("data-drag-container") || el.hasAttribute("data-teleport_drop")) {
      return true;
    }
    if (el.hasAttribute("data-drag")) {
      const val = el.getAttribute("data-drag");
      if (val && (val.includes("{") || val.includes(".") || val.trim().length > 0)) {
        return true;
      }
      return !!el.__draggable;
    }
    return false;
  }
  function getClosestContainer(el) {
    let curr = el;
    while (curr) {
      if (isContainerElement(curr))
        return curr;
      curr = curr.parentElement;
    }
    return null;
  }
  function getScrollParent(el) {
    let current = el;
    while (current) {
      const style = getComputedStyle(current);
      const overflowY = style.overflowY;
      const overflowX = style.overflowX;
      const isScrollableY = overflowY === "auto" || overflowY === "scroll";
      const isScrollableX = overflowX === "auto" || overflowX === "scroll";
      if (isScrollableY || isScrollableX) {
        return current;
      }
      current = current.parentElement;
    }
    return document.documentElement;
  }
  function getBoundItemFromElement(el, runtime) {
    if (!el)
      return null;
    if (runtime) {
      try {
        const itm = runtime.evaluate(el, "item");
        if (itm && typeof itm === "object")
          return itm;
        const tab = runtime.evaluate(el, "tab");
        if (tab && typeof tab === "object")
          return tab;
      } catch {
      }
    }
    const stack = getDataStack(el);
    for (const s of stack) {
      if (s && typeof s === "object") {
        if ("item" in s && s.item)
          return s.item;
        if ("tab" in s && s.tab)
          return s.tab;
        for (const key of Object.keys(s)) {
          if (key !== "index" && s[key] && typeof s[key] === "object") {
            return s[key];
          }
        }
      }
    }
    return null;
  }
  function matchesItemIdentity(a, b) {
    if (!a || !b)
      return false;
    if (a === b)
      return true;
    if (typeof a !== "object" || typeof b !== "object")
      return false;
    const idA = a.id ?? a.href ?? a.key ?? a.path ?? a.name;
    const idB = b.id ?? b.href ?? b.key ?? b.path ?? b.name;
    return idA !== void 0 && idB !== void 0 && idA === idB;
  }
  var Draggable = class _Draggable {
    static active = null;
    static ghost = null;
    static clone = null;
    el;
    options;
    _pointerDownBound;
    _pointerMoveBound;
    _pointerUpBound;
    dragEl = null;
    parentEl = null;
    nextEl = null;
    lastTarget = null;
    lastDirection = 0;
    _swapHighlightTarget = null;
    tapEvt = null;
    dragStarted = false;
    multiDragElements = [];
    originalIndices = /* @__PURE__ */ new Map();
    scrollParent = null;
    _lastActiveItemScope = null;
    _lastSourceItemScope = null;
    _dockedContainer = null;
    scrollParentBounds = null;
    _runtime;
    constructor(el, options, runtime) {
      this.el = el;
      this._runtime = runtime;
      this.options = {
        animation: 150,
        ghostClass: "draggable-ghost",
        dragClass: "draggable-drag",
        chosenClass: "draggable-chosen",
        selectedClass: "draggable-selected",
        swapClass: "draggable-swap-highlight",
        fallbackOnBody: true,
        swapThreshold: 1,
        invertedSwapThreshold: 1,
        invertSwap: false,
        draggable: '[data-drag-item], [data-drag]:not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container])',
        sort: true,
        ...options
      };
      this._pointerDownBound = this._onPointerDown.bind(this);
      this._pointerMoveBound = this._onPointerMove.bind(this);
      this._pointerUpBound = this._onPointerUp.bind(this);
      if (this.options.handle) {
        const handles = this.el.querySelectorAll(this.options.handle);
        for (let i = 0; i < handles.length; i++) {
          if (!handles[i].style.touchAction)
            handles[i].style.touchAction = "none";
        }
      }
      this.el.addEventListener("pointerdown", this._pointerDownBound);
    }
    destroy() {
      this.el.removeEventListener("pointerdown", this._pointerDownBound);
      this._cleanupDragListeners();
    }
    _onPointerDown(e) {
      if (e.button !== 0 || e.isPrimary === false)
        return;
      if (_Draggable.active)
        return;
      const target = e.target;
      const dragEl = target.closest(this.options.draggable);
      if (!dragEl || !this.el.contains(dragEl))
        return;
      const closestDraggableContainer = getClosestContainer(dragEl);
      if (closestDraggableContainer !== this.el) {
        return;
      }
      if (dragEl.getAttribute("draggable") === "false") {
        return;
      }
      if (target.closest("[data-drag-nodrag]")) {
        return;
      }
      const itemHasHandle = dragEl.querySelector("[data-drag-handle]");
      const onExplicitHandle = Boolean(
        this.options.handle && target.closest(this.options.handle) || itemHasHandle && target.closest("[data-drag-handle]")
      );
      if (this.options.handle) {
        if (!target.closest(this.options.handle))
          return;
      } else if (itemHasHandle) {
        if (!target.closest("[data-drag-handle]"))
          return;
      }
      if (this.options.filter) {
        if (target.closest(this.options.filter)) {
          return;
        }
      }
      const targetTag = target.tagName.toUpperCase();
      if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(targetTag)) {
        return;
      }
      if (e.pointerType !== "touch" || onExplicitHandle) {
        e.preventDefault();
      }
      e.stopPropagation();
      this.dragEl = dragEl;
      this.tapEvt = e;
      this.dragStarted = false;
      this.dragEl.classList.add(this.options.chosenClass);
      document.addEventListener("pointermove", this._pointerMoveBound);
      document.addEventListener("pointerup", this._pointerUpBound);
      document.addEventListener("pointercancel", this._pointerUpBound);
    }
    _onPointerMove(e) {
      if (!this.tapEvt || !this.dragEl)
        return;
      if (e.pointerId !== this.tapEvt.pointerId)
        return;
      const dx = e.clientX - this.tapEvt.clientX;
      const dy = e.clientY - this.tapEvt.clientY;
      if (!this.dragStarted) {
        const threshold = e.pointerType === "touch" ? 10 : 3;
        if (Math.sqrt(dx * dx + dy * dy) > threshold) {
          this._startDrag(e);
        }
        return;
      }
      if (_Draggable.ghost) {
        _Draggable.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
      this._maybeAutoScroll(e.clientX, e.clientY);
      this._onDragOver(e);
    }
    _startDrag(e) {
      this.dragStarted = true;
      _Draggable.active = this;
      this.parentEl = this.dragEl.parentElement;
      this.nextEl = this.dragEl.nextElementSibling;
      if (this.parentEl) {
        const stack = getDataStack(this.parentEl);
        this._lastSourceItemScope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
      }
      this.originalIndices.clear();
      let draggableIdx = 0;
      Array.from(this.el.children).forEach((child) => {
        if (child.matches(this.options.draggable) && child.getAttribute("draggable") !== "false" && !child[IS_TEMPLATE_KEY]) {
          child.draggableIndex = draggableIdx;
          this.originalIndices.set(child, draggableIdx);
          draggableIdx++;
        }
      });
      dragState.isDragging = true;
      dragState.activeItem = getBoundItemFromElement(this.dragEl, this._runtime);
      dragState.sourceList = this.el.__dragListExpr || "";
      dragState.targetList = this.el.__dragListExpr || "";
      const startIdx = this.originalIndices.get(this.dragEl) ?? -1;
      dragState.fromIndex = startIdx;
      dragState.toIndex = startIdx;
      if (this.options.multiDrag) {
        if (this.dragEl.classList.contains(this.options.selectedClass)) {
          this.multiDragElements = Array.from(this.el.children).filter(
            (c) => c.matches(this.options.draggable) && c.classList.contains(this.options.selectedClass)
          );
        } else {
          Array.from(this.el.children).forEach((c) => {
            const stack = getDataStack(c);
            const scope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
            if (scope && scope.item) {
              scope.item.selected = c === this.dragEl;
            }
          });
          this.multiDragElements = [this.dragEl];
        }
      }
      const pull = typeof this.options.group === "object" && this.options.group.pull === "clone";
      if (pull) {
        _Draggable.clone = this.dragEl.cloneNode(true);
        this.dragEl.parentNode.insertBefore(_Draggable.clone, this.dragEl);
      }
      const rect = this.dragEl.getBoundingClientRect();
      _Draggable.ghost = this.dragEl.cloneNode(true);
      _Draggable.ghost.style.position = "fixed";
      _Draggable.ghost.style.top = `${rect.top}px`;
      _Draggable.ghost.style.left = `${rect.left}px`;
      _Draggable.ghost.style.width = `${rect.width}px`;
      _Draggable.ghost.style.height = `${rect.height}px`;
      _Draggable.ghost.style.maskImage = "linear-gradient(to bottom right, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 100%)";
      _Draggable.ghost.style.webkitMaskImage = "linear-gradient(to bottom right, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 100%)";
      _Draggable.ghost.style.pointerEvents = "none";
      _Draggable.ghost.style.zIndex = "100000";
      _Draggable.ghost.classList.add(this.options.ghostClass);
      const originalMarker = this.dragEl[MARKER_KEY];
      if (originalMarker)
        _Draggable.ghost[MARKER_KEY] = originalMarker;
      const originalStack = getDataStack(this.dragEl);
      if (originalStack.length)
        _Draggable.ghost[DATA_STACK_KEY] = originalStack;
      document.body.appendChild(_Draggable.ghost);
      this.dragEl.classList.add(this.options.chosenClass);
      this.dragEl.classList.add(this.options.dragClass);
      if (this.options.multiDrag && this.multiDragElements.length > 0) {
        this.multiDragElements.forEach((el) => {
          if (el !== this.dragEl) {
            el.style.display = "none";
          }
        });
      }
      this.scrollParent = getScrollParent(this.el);
      this.scrollParentBounds = this.scrollParent.getBoundingClientRect();
      if (this.options.onStart) {
        this.options.onStart({
          item: this.dragEl,
          oldIndex: this.originalIndices.get(this.dragEl),
          originalEvent: e
        });
      }
    }
    _onDragOver(e) {
      if (!this.dragEl)
        return;
      if (this.parentEl && this._lastSourceItemScope && this._lastSourceItemScope.item) {
        if (this.dragEl.parentElement !== this.parentEl) {
          this._lastSourceItemScope.item.isDraggedOut = true;
        } else {
          const rect = this.parentEl.getBoundingClientRect();
          const isOutside = e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
          this._lastSourceItemScope.item.isDraggedOut = isOutside;
        }
      }
      const target = this._findTargetUnderCursor(e.clientX, e.clientY);
      if (!target || target === this.dragEl) {
        this._clearDragOverState();
        return;
      }
      if (this.dragEl.contains(target)) {
        this._clearDragOverState();
        return;
      }
      const targetParent = isContainerElement(target) ? target : getClosestContainer(target);
      if (!targetParent) {
        this._clearDragOverState();
        return;
      }
      let targetDraggable = null;
      const reorderEngine = targetParent.__draggable;
      if (reorderEngine && reorderEngine.draggable) {
        targetDraggable = reorderEngine.draggable;
      }
      const isSameContainer = targetParent === this.el;
      if (!isSameContainer) {
        if (!targetDraggable || !this._canPullPut(targetDraggable)) {
          this._clearDocked();
          this._clearDragOverState();
          return;
        }
      }
      dragState.targetList = targetParent.__dragListExpr || "";
      this._updateDragOverState(targetParent, e);
      if (isContainerElement(target)) {
        if (this.dragEl.parentElement !== target) {
          const srcBefore = this._captureRects(this.dragEl.parentElement);
          const destBefore = this._captureRects(target);
          target.appendChild(this.dragEl);
          this._animateShift(this.dragEl.parentElement, srcBefore);
          this._animateShift(target, destBefore);
        }
        this._updateDocked();
        return;
      }
      const targetRect = target.getBoundingClientRect();
      const dragRect = this.dragEl.getBoundingClientRect();
      const vertical = this._detectDirection(targetParent) === "vertical";
      const differentLevel = this.dragEl.parentNode !== targetParent;
      const differentRowCol = !this._dragElInRowColumn(dragRect, targetRect, vertical);
      const direction = this._getSwapDirection(
        e,
        targetRect,
        vertical,
        differentRowCol ? 1 : this.options.swapThreshold,
        this.options.invertedSwapThreshold,
        differentLevel || !differentRowCol && !!this.options.invertSwap
      );
      if (this.options.swap) {
        if (direction !== 0 && target !== this.dragEl) {
          this._setSwapHighlight(target);
        } else if (target === this.dragEl) {
          this._clearSwapHighlight();
        }
        this._updateDocked();
        return;
      }
      if (direction !== 0) {
        let sibling = null;
        let dragIndex = Array.from(this.dragEl.parentElement.children).indexOf(this.dragEl);
        if (dragIndex !== -1) {
          do {
            dragIndex -= direction;
            sibling = this.dragEl.parentElement.children[dragIndex];
          } while (sibling && (getComputedStyle(sibling).display === "none" || sibling === _Draggable.ghost));
        }
        if (sibling === target) {
          return;
        }
        this.lastTarget = target;
        this.lastDirection = direction;
        const srcBefore = this._captureRects(this.dragEl.parentElement);
        const destBefore = isSameContainer ? srcBefore : this._captureRects(targetParent);
        const nextSibling = target.nextElementSibling;
        const after = direction === 1;
        if (after && !nextSibling) {
          targetParent.appendChild(this.dragEl);
        } else {
          targetParent.insertBefore(this.dragEl, after ? nextSibling : target);
        }
        this._animateShift(this.dragEl.parentElement, srcBefore);
        if (!isSameContainer) {
          this._animateShift(targetParent, destBefore);
        }
        this._updateDocked();
      }
    }
    _onPointerUp(e) {
      if (this.tapEvt && e.pointerId !== this.tapEvt.pointerId)
        return;
      this._cleanupDragListeners();
      const isCancelled = e.type === "pointercancel";
      const swapTarget = this._swapHighlightTarget;
      this._clearSwapHighlight();
      if (this.dragEl) {
        this.dragEl.classList.remove(this.options.chosenClass);
        if (this.dragStarted) {
          this.dragEl.classList.remove(this.options.dragClass);
          if (this.options.multiDrag && this.multiDragElements.length > 0) {
            this.multiDragElements.forEach((el) => {
              el.style.display = "";
            });
          }
          if (this.dragEl)
            this.dragEl.style.display = "";
          if (_Draggable.clone) {
            _Draggable.clone.parentNode?.removeChild(_Draggable.clone);
            _Draggable.clone = null;
          }
          if (_Draggable.ghost) {
            _Draggable.ghost.parentNode?.removeChild(_Draggable.ghost);
            _Draggable.ghost = null;
          }
          const oldIndex = this.originalIndices.get(this.dragEl);
          if (this.options.swap) {
            if (swapTarget && swapTarget !== this.dragEl) {
              const targetIndex = this.originalIndices.get(swapTarget);
              const srcContainer = this.dragEl.parentElement;
              const destContainer = swapTarget.parentElement;
              const isSame = srcContainer === destContainer;
              const srcBefore = this._captureRects(srcContainer);
              const destBefore = isSame ? srcBefore : this._captureRects(destContainer);
              this._swapNodes(this.dragEl, swapTarget);
              this._animateShift(srcContainer, srcBefore);
              if (!isSame) {
                this._animateShift(destContainer, destBefore);
              }
              if (this.options.onEnd) {
                this.options.onEnd({
                  item: this.dragEl,
                  from: this.parentEl,
                  to: destContainer,
                  oldIndex,
                  newIndex: targetIndex,
                  originalEvent: e,
                  items: [],
                  oldIndicies: [],
                  swapItem: swapTarget
                });
              }
            } else {
              if (this.options.onEnd) {
                this.options.onEnd({
                  item: this.dragEl,
                  from: this.parentEl,
                  to: this.dragEl.parentElement,
                  oldIndex,
                  newIndex: oldIndex,
                  originalEvent: e,
                  items: [],
                  oldIndicies: []
                });
              }
            }
          } else {
            let finalIndex = 0;
            const children = Array.from(this.dragEl.parentElement.children);
            for (let i = 0; i < children.length; i++) {
              const child = children[i];
              if (child === this.dragEl)
                break;
              if (child.classList.contains(this.options.selectedClass))
                continue;
              if (child.nodeName.toUpperCase() === "TEMPLATE")
                continue;
              if (child[IS_TEMPLATE_KEY])
                continue;
              if (child.getAttribute("draggable") === "false")
                continue;
              if (child.matches(this.options.draggable)) {
                finalIndex++;
              }
            }
            if (this.options.onEnd) {
              this.options.onEnd({
                item: this.dragEl,
                from: this.parentEl,
                to: this.dragEl.parentElement,
                oldIndex,
                newIndex: finalIndex,
                originalEvent: e,
                items: [...this.multiDragElements],
                oldIndicies: this.multiDragElements.map((el) => ({
                  multiDragElement: el,
                  index: this.originalIndices.get(el) ?? -1
                }))
              });
            }
          }
          if (this.options.multiDrag) {
            this.multiDragElements = [];
          }
        } else if (!isCancelled) {
          if (this.options.multiDrag) {
            const stack = getDataStack(this.dragEl);
            const scope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
            if (scope && scope.item) {
              scope.item.selected = !scope.item.selected;
            }
          }
        }
      }
      this._clearDragOverState();
      if (this._lastSourceItemScope && this._lastSourceItemScope.item) {
        this._lastSourceItemScope.item.isDraggedOut = false;
        this._lastSourceItemScope = null;
      }
      this._clearDocked();
      dragState.isDragging = false;
      dragState.activeItem = null;
      dragState.sourceList = "";
      dragState.targetList = "";
      dragState.fromIndex = -1;
      dragState.toIndex = -1;
      _Draggable.active = null;
      this.dragEl = null;
      this.tapEvt = null;
      this.dragStarted = false;
    }
    _cleanupDragListeners() {
      document.removeEventListener("pointermove", this._pointerMoveBound);
      document.removeEventListener("pointerup", this._pointerUpBound);
      document.removeEventListener("pointercancel", this._pointerUpBound);
    }
    _clearDocked() {
      if (this._dockedContainer) {
        this._dockedContainer.removeAttribute("data-dropzone-state");
        this._dockedContainer = null;
      }
    }
    _updateDocked() {
      if (!this.dragEl)
        return;
      const container = getClosestContainer(this.dragEl);
      if (container !== this._dockedContainer) {
        if (this._dockedContainer) {
          this._dockedContainer.removeAttribute("data-dropzone-state");
        }
        if (container) {
          container.setAttribute("data-dropzone-state", "docked");
        }
        this._dockedContainer = container;
      }
    }
    _clearDragOverState() {
      if (this._lastActiveItemScope && this._lastActiveItemScope.item) {
        this._lastActiveItemScope.item.isDragOver = false;
        this._lastActiveItemScope = null;
      }
      this._clearSwapHighlight();
    }
    _setSwapHighlight(target) {
      if (this._swapHighlightTarget && this._swapHighlightTarget !== target) {
        this._swapHighlightTarget.classList.remove(this.options.swapClass);
      }
      target.classList.add(this.options.swapClass);
      this._swapHighlightTarget = target;
    }
    _clearSwapHighlight() {
      if (this._swapHighlightTarget) {
        this._swapHighlightTarget.classList.remove(this.options.swapClass);
        this._swapHighlightTarget = null;
      }
    }
    _updateDragOverState(targetParent, e) {
      const stack = getDataStack(targetParent);
      const targetItemScope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
      if (this._lastActiveItemScope !== targetItemScope) {
        this._clearDragOverState();
        this._lastActiveItemScope = targetItemScope || null;
      }
      if (targetItemScope && targetItemScope.item) {
        const rect = targetParent.getBoundingClientRect();
        const isInside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        targetItemScope.item.isDragOver = isInside;
      }
    }
    _findTargetUnderCursor(clientX, clientY) {
      const el = document.elementFromPoint(clientX, clientY);
      if (!el)
        return null;
      const container = getClosestContainer(el);
      if (!container || !container.__draggable)
        return null;
      const children = Array.from(container.children).filter(
        (c) => c.nodeName.toUpperCase() !== "TEMPLATE" && c !== this.dragEl && c !== _Draggable.ghost && c.style.display !== "none" && !c[IS_TEMPLATE_KEY] && !c.classList.contains("draggable-ghost")
      );
      if (children.length === 0)
        return container;
      let closest = null;
      let minDistance = Infinity;
      for (const child of children) {
        const rect = child.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const dx = clientX - centerX;
        const dy = clientY - centerY;
        const dist = dx * dx + dy * dy;
        if (dist < minDistance) {
          minDistance = dist;
          closest = child;
        }
      }
      return closest;
    }
    _detectDirection(container) {
      if (this.options.direction)
        return this.options.direction === "grid" ? "vertical" : this.options.direction;
      const style = getComputedStyle(container);
      if (style.display === "flex") {
        return style.flexDirection === "column" || style.flexDirection === "column-reverse" ? "vertical" : "horizontal";
      }
      if (style.display === "grid") {
        return style.gridTemplateColumns.split(" ").length <= 1 ? "vertical" : "horizontal";
      }
      const children = Array.from(container.children).filter((c) => c.nodeName.toUpperCase() !== "TEMPLATE");
      if (children.length >= 2) {
        const rect1 = children[0].getBoundingClientRect();
        const rect2 = children[1].getBoundingClientRect();
        return Math.abs(rect1.top - rect2.top) < 4 ? "horizontal" : "vertical";
      }
      return "vertical";
    }
    _dragElInRowColumn(dragRect, targetRect, vertical) {
      const dragElS1Opp = vertical ? dragRect.left : dragRect.top;
      const dragElS2Opp = vertical ? dragRect.right : dragRect.bottom;
      const dragElOppLength = vertical ? dragRect.width : dragRect.height;
      const targetS1Opp = vertical ? targetRect.left : targetRect.top;
      const targetS2Opp = vertical ? targetRect.right : targetRect.bottom;
      const targetOppLength = vertical ? targetRect.width : targetRect.height;
      const EPS = 1;
      return Math.abs(dragElS1Opp - targetS1Opp) < EPS || Math.abs(dragElS2Opp - targetS2Opp) < EPS || Math.abs(dragElS1Opp + dragElOppLength / 2 - (targetS1Opp + targetOppLength / 2)) < EPS;
    }
    _getSwapDirection(evt, targetRect, vertical, swapThreshold, invertedSwapThreshold, invertSwap) {
      const mouseOnAxis = vertical ? evt.clientY : evt.clientX;
      const targetLength = vertical ? targetRect.height : targetRect.width;
      const targetS1 = vertical ? targetRect.top : targetRect.left;
      const targetS2 = vertical ? targetRect.bottom : targetRect.right;
      if (invertSwap) {
        const margin2 = targetLength * invertedSwapThreshold / 2;
        if (mouseOnAxis < targetS1 + margin2 || mouseOnAxis > targetS2 - margin2) {
          return mouseOnAxis > targetS1 + targetLength / 2 ? 1 : -1;
        }
        return 0;
      }
      const margin = targetLength * (1 - swapThreshold) / 2;
      if (mouseOnAxis >= targetS1 + margin && mouseOnAxis <= targetS2 - margin) {
        return mouseOnAxis > targetS1 + targetLength / 2 ? 1 : -1;
      }
      return 0;
    }
    _swapNodes(n1, n2) {
      if (!n1 || !n2 || n1 === n2)
        return;
      const p1 = n1.parentNode;
      const p2 = n2.parentNode;
      if (!p1 || !p2)
        return;
      const tempMarker = document.createComment("swap-marker");
      p1.insertBefore(tempMarker, n1);
      p2.insertBefore(n1, n2);
      p1.insertBefore(n2, tempMarker);
      p1.removeChild(tempMarker);
    }
    _maybeAutoScroll(clientX, clientY) {
      if (!this.scrollParent || !this.scrollParentBounds)
        return;
      const { left, top, width, height } = this.scrollParentBounds;
      const edgeScrollThreshold = 40;
      const autoScrollSpeed = 15;
      const dl = clientX - left;
      const dr = left + width - clientX;
      const dt = clientY - top;
      const db = top + height - clientY;
      let dx = 0;
      let dy = 0;
      const canScrollLeft = this.scrollParent.scrollLeft > 0;
      const canScrollRight = this.scrollParent.scrollLeft < this.scrollParent.scrollWidth - this.scrollParent.clientWidth;
      const canScrollTop = this.scrollParent.scrollTop > 0;
      const canScrollBottom = this.scrollParent.scrollTop < this.scrollParent.scrollHeight - this.scrollParent.clientHeight;
      if (dl < edgeScrollThreshold && canScrollLeft) {
        dx = -autoScrollSpeed * (1 - dl / edgeScrollThreshold);
      } else if (dr < edgeScrollThreshold && canScrollRight) {
        dx = autoScrollSpeed * (1 - dr / edgeScrollThreshold);
      }
      if (dt < edgeScrollThreshold && canScrollTop) {
        dy = -autoScrollSpeed * (1 - dt / edgeScrollThreshold);
      } else if (db < edgeScrollThreshold && canScrollBottom) {
        dy = autoScrollSpeed * (1 - db / edgeScrollThreshold);
      }
      if (dx !== 0 || dy !== 0) {
        this.scrollParent.scrollBy({ left: dx, top: dy });
      }
    }
    _canPullPut(toDraggable) {
      const fromGroup = this.options.group;
      const toGroup = toDraggable.options.group;
      if (!fromGroup || !toGroup)
        return false;
      const fromName = typeof fromGroup === "object" ? fromGroup.name : fromGroup;
      const toName = typeof toGroup === "object" ? toGroup.name : toGroup;
      if (fromName && toName && fromName === toName) {
        const fromPull = typeof fromGroup === "object" && fromGroup.pull !== void 0 ? fromGroup.pull : true;
        const toPut = typeof toGroup === "object" && toGroup.put !== void 0 ? toGroup.put : true;
        return !!fromPull && !!toPut;
      }
      return false;
    }
    _captureRects(container) {
      const rects = /* @__PURE__ */ new Map();
      Array.from(container.children).forEach((child) => {
        if (child.nodeName.toUpperCase() !== "TEMPLATE") {
          rects.set(child, child.getBoundingClientRect());
        }
      });
      return rects;
    }
    _animateShift(container, beforeRects) {
      const animMs = this.options.animation || 150;
      Array.from(container.children).forEach((child) => {
        if (child.nodeName.toUpperCase() === "TEMPLATE" || child === this.dragEl)
          return;
        const beforeRect = beforeRects.get(child);
        if (!beforeRect)
          return;
        const afterRect = child.getBoundingClientRect();
        const dx = beforeRect.left - afterRect.left;
        const dy = beforeRect.top - afterRect.top;
        if (dx !== 0 || dy !== 0) {
          if (typeof child.animate === "function") {
            child.animate(
              [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
              { duration: animMs, easing: "ease-out" }
            );
          } else {
            child.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
            requestAnimationFrame(() => {
              child.style.transition = `transform ${animMs}ms ease-out`;
              child.style.transform = "";
            });
          }
        }
      });
    }
  };
  var DragReorderEngine = class {
    constructor(ctx, runtime) {
      this.ctx = ctx;
      this.runtime = runtime;
      if (this.ctx.container) {
        this.init();
      }
    }
    draggable = null;
    finalToIndex = -1;
    init() {
      const container = this.ctx.container;
      const rawDragVal = container.getAttribute("data-drag");
      let config = {};
      if (rawDragVal && rawDragVal.trim()) {
        try {
          const evaluated = this.runtime?.evaluate(container, rawDragVal);
          if (evaluated && typeof evaluated === "object" && !Array.isArray(evaluated)) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            config = { list: evaluated };
          }
        } catch {
          try {
            config = JSON.parse(rawDragVal);
          } catch {
            config = { list: rawDragVal.trim() };
          }
        }
      }
      const isMulti = config.multiDrag ?? config.multi ?? container.getAttribute("data-drag-multi") === "true";
      const selectedClass = config.selectedClass || container.getAttribute("data-drag-selected-class") || "draggable-selected";
      const swap = config.swap ?? (container.hasAttribute("data-drag-swap") || container.getAttribute("data-drag-swap") === "true");
      const swapClass = config.swapClass || container.getAttribute("data-drag-swap-class") || "draggable-swap-highlight";
      const groupOpt = config.group || container.getAttribute("data-drag-group");
      let group = void 0;
      if (groupOpt) {
        if (typeof groupOpt === "object") {
          group = { ...groupOpt };
        } else {
          group = { name: String(groupOpt) };
        }
        const pullAttr = container.getAttribute("data-drag-pull");
        const pull = group.pull !== void 0 ? group.pull : pullAttr !== "false" ? container.hasAttribute("data-drag-clone") || container.getAttribute("data-drag-clone") === "true" ? "clone" : true : false;
        const put = group.put !== void 0 ? group.put : container.getAttribute("data-drag-put") !== "false";
        const revertClone = group.revertClone ?? container.getAttribute("data-drag-revert-clone") === "true";
        group.pull = pull;
        group.put = put;
        group.revertClone = revertClone;
      }
      const directionOpt = config.direction || container.getAttribute("data-drag-direction");
      const direction = directionOpt === "grid" ? void 0 : directionOpt;
      const isNested = (typeof groupOpt === "string" ? groupOpt : groupOpt?.name) === "nested";
      const swapThresholdAttr = container.getAttribute("data-drag-swap-threshold");
      const swapThreshold = config.swapThreshold !== void 0 ? Number(config.swapThreshold) : swapThresholdAttr ? parseFloat(swapThresholdAttr) : isNested ? 0.65 : 1;
      const invertSwapAttr = container.getAttribute("data-drag-invert-swap");
      const invertSwap = config.invertSwap ?? (invertSwapAttr === "true" || isNested);
      this.draggable = new Draggable(container, {
        animation: config.animation ?? this.ctx.animationDuration ?? 150,
        ghostClass: config.ghostClass ?? this.ctx.ghostClass ?? "draggable-ghost",
        dragClass: config.dragClass ?? this.ctx.dragClass ?? "draggable-drag",
        ghostOpacity: config.ghostOpacity ?? this.ctx.ghostOpacity ?? 0.4,
        fallbackOnBody: config.fallbackOnBody ?? this.ctx.fallbackOnBody !== false,
        swapThreshold,
        invertSwap,
        direction,
        handle: config.handle || container.getAttribute("data-drag-handle") || void 0,
        filter: config.filter || container.getAttribute("data-drag-filter") || void 0,
        draggable: config.draggable || "[data-drag-item], [data-drag]:not([data-drag*='{']):not([data-drag*='=']):not([data-drag-container])",
        multiDrag: isMulti,
        selectedClass,
        swap,
        swapClass,
        group,
        sort: config.sort ?? this.ctx.sort !== false,
        onStart: (evt) => {
          const globalSignals = this.runtime?.globalSignals();
          if (globalSignals) {
            globalSignals["drag:start"] = {
              element: evt.item,
              originalEvent: evt.originalEvent,
              fromIndex: evt.oldIndex
            };
          }
          const fromContainer = evt.from;
          if (this.runtime && fromContainer) {
            this.updateEmptyState(fromContainer);
          }
        },
        onEnd: (evt) => {
          this.finalToIndex = evt.newIndex;
          const globalSignals = this.runtime?.globalSignals();
          if (globalSignals) {
            globalSignals["drag:end"] = {
              element: evt.item,
              originalEvent: evt.originalEvent,
              cancelled: false
            };
          }
          const fromContainer = evt.from;
          const toContainer = evt.to;
          const fromExpr = getListExpr(fromContainer);
          const toExpr = getListExpr(toContainer);
          if (!fromExpr || !this.runtime)
            return;
          const oldIndex = evt.oldIndex;
          const newIndex = evt.newIndex;
          const isMultiDrag = isMulti && evt.items && evt.items.length > 0;
          const childrenToAnimate = Array.from(toContainer.children);
          const flipFn = this.runtime.sprites?.$animate?.flip || flip;
          if (toContainer !== fromContainer && toExpr) {
            const targetList = this.runtime.evaluate(toContainer, toExpr);
            const sourceList = this.runtime.evaluate(fromContainer, fromExpr);
            if (Array.isArray(targetList) && Array.isArray(sourceList)) {
              if (swap) {
                if (typeof oldIndex === "number" && typeof newIndex === "number" && oldIndex >= 0 && newIndex >= 0) {
                  const temp = sourceList[oldIndex];
                  sourceList[oldIndex] = targetList[newIndex];
                  targetList[newIndex] = temp;
                }
                if (this.runtime) {
                  this.updateEmptyState(fromContainer);
                  this.updateEmptyState(toContainer);
                }
                return;
              }
              const isClone = group?.pull === "clone" || (toContainer.hasAttribute("data-drag-clone") || toContainer.getAttribute("data-drag-clone") === "true");
              let itemsToInsert = [];
              let indicesToRemove = [];
              if (isMultiDrag) {
                const sortedIndices = sortOldIndices(evt.oldIndicies, true);
                itemsToInsert = sortOldIndices(evt.oldIndicies).map((x) => cloneDragItem(sourceList[x.index], isClone));
                if (!isClone)
                  indicesToRemove = sortedIndices.map((x) => x.index);
              } else {
                itemsToInsert = [cloneDragItem(sourceList[oldIndex], isClone)];
                if (!isClone)
                  indicesToRemove = [oldIndex];
              }
              if (isClone) {
                if (Draggable.clone?.parentNode) {
                  Draggable.clone.parentNode.removeChild(Draggable.clone);
                  Draggable.clone = null;
                }
                const restoreEl = (el, idx) => {
                  const sib = fromContainer.children[idx];
                  if (sib)
                    fromContainer.insertBefore(el, sib);
                  else
                    fromContainer.appendChild(el);
                };
                if (isMultiDrag)
                  sortOldIndices(evt.oldIndicies).forEach((x) => restoreEl(x.multiDragElement, x.index));
                else
                  restoreEl(evt.item, oldIndex);
              } else {
                for (const item of isMultiDrag ? evt.items : [evt.item]) {
                  if (item.parentNode === fromContainer)
                    fromContainer.removeChild(item);
                }
              }
              if (isClone) {
                this.ctx.updateList((src) => {
                  targetList.splice(newIndex, 0, ...itemsToInsert);
                });
              } else {
                flipFn(childrenToAnimate, () => {
                  this.ctx.updateList((list) => {
                    for (const idx of indicesToRemove) {
                      list.splice(idx, 1);
                    }
                    targetList.splice(newIndex, 0, ...itemsToInsert);
                  });
                }, { duration: this.ctx.animationDuration ?? 150 });
              }
              if (this.runtime) {
                this.updateEmptyState(fromContainer);
                this.updateEmptyState(toContainer);
              }
            }
          } else {
            const sourceList = this.runtime.evaluate(fromContainer, fromExpr);
            if (Array.isArray(sourceList)) {
              flipFn(childrenToAnimate, () => {
                this.ctx.updateList((list) => {
                  if (swap) {
                    if (isMultiDrag) {
                      const oldInd = evt.oldIndicies || [];
                      const newInd = evt.newIndicies || [];
                      for (let i = 0; i < oldInd.length; i++) {
                        const oIdx = oldInd[i].index;
                        const nIdx = newInd[i].index;
                        if (oIdx !== -1 && nIdx !== -1) {
                          const temp = list[nIdx];
                          list[nIdx] = list[oIdx];
                          list[oIdx] = temp;
                        }
                      }
                    } else {
                      const temp = list[newIndex];
                      list[newIndex] = list[oldIndex];
                      list[oldIndex] = temp;
                    }
                  } else {
                    if (isMultiDrag) {
                      const itemsToInsert = sortOldIndices(evt.oldIndicies).map((x) => sourceList[x.index]);
                      for (const x of sortOldIndices(evt.oldIndicies, true))
                        list.splice(x.index, 1);
                      list.splice(newIndex, 0, ...itemsToInsert);
                    } else {
                      const draggedItem = getBoundItemFromElement(evt.item, this.runtime);
                      let srcIndex = -1;
                      if (draggedItem) {
                        srcIndex = list.findIndex((x) => matchesItemIdentity(x, draggedItem));
                      }
                      if (srcIndex === -1 && typeof oldIndex === "number" && oldIndex >= 0 && oldIndex < list.length) {
                        srcIndex = oldIndex;
                      }
                      let destIndex = typeof newIndex === "number" ? newIndex : -1;
                      const nextSib = evt.item.nextElementSibling;
                      if (nextSib) {
                        const nextItem = getBoundItemFromElement(nextSib, this.runtime);
                        if (nextItem) {
                          const targetIdx = list.findIndex((x) => matchesItemIdentity(x, nextItem));
                          if (targetIdx !== -1) {
                            destIndex = srcIndex < targetIdx ? targetIdx - 1 : targetIdx;
                          }
                        }
                      } else {
                        destIndex = list.length - 1;
                      }
                      if (srcIndex >= 0 && srcIndex < list.length && destIndex >= 0 && destIndex < list.length) {
                        if (srcIndex !== destIndex) {
                          const [moved] = list.splice(srcIndex, 1);
                          if (moved !== void 0) {
                            list.splice(destIndex, 0, moved);
                          }
                        }
                      }
                    }
                  }
                });
              }, { duration: this.ctx.animationDuration ?? 150 });
              if (this.runtime) {
                this.updateEmptyState(fromContainer);
              }
            }
          }
        }
      });
      this.draggable._runtime = this.runtime;
    }
    updateEmptyState(container) {
      const stack = getDataStack(container);
      if (stack.length > 0) {
        const scope = stack[0];
        const hasChildren = container.querySelector(":scope > [data-drag-item], :scope > [data-drag]:not([data-for])") != null;
        scope.dragEmpty = !hasChildren;
      }
    }
    getFinalToIndex() {
      return this.finalToIndex;
    }
  };
  function buildReorderContext(container, listExpr, runtime, options) {
    const getList = () => {
      try {
        const result = runtime.evaluate(container, listExpr);
        return Array.isArray(result) ? result : [];
      } catch {
        return [];
      }
    };
    return {
      getList,
      updateList: (mutate) => {
        const list = getList();
        mutate(list);
        try {
          if (listExpr.startsWith("#")) {
            const sigName = listExpr.slice(1);
            if (runtime.setGlobalSignal) {
              runtime.setGlobalSignal(sigName, [...list]);
            }
          } else if (listExpr.includes(".")) {
            const parts = listExpr.split(".");
            const prop = parts.pop();
            const targetObj = runtime.evaluate(container, parts.join("."));
            if (targetObj && typeof targetObj === "object") {
              targetObj[prop] = [...list];
            }
          } else {
            const stack = getDataStack(container);
            for (const s of stack) {
              if (s && typeof s === "object" && listExpr in s) {
                s[listExpr] = [...list];
                break;
              }
            }
            if (runtime.setGlobalSignal && runtime.globalSignals && listExpr in runtime.globalSignals()) {
              runtime.setGlobalSignal(listExpr, [...list]);
            }
          }
        } catch {
        }
      },
      container,
      direction: options?.direction,
      ghostClass: options?.ghostClass,
      dragClass: options?.dragClass,
      ghostOpacity: options?.ghostOpacity,
      group: options?.group,
      sort: options?.sort !== false,
      swap: options?.swap,
      swapClass: options?.swapClass,
      fallbackOnBody: options?.fallbackOnBody,
      swapThreshold: options?.swapThreshold,
      edgeScrollThreshold: options?.edgeScrollThreshold ?? 40,
      autoScrollSpeed: options?.autoScrollSpeed ?? 15,
      animationDuration: options?.animationDuration ?? 150,
      onReorder: options?.onReorder
    };
  }
  var dragItemAttribute = {
    name: "dragItem",
    attribute: "drag-item",
    handle: (element) => {
      ensureDragStyles(element.getRootNode());
    }
  };
  var dragHandleAttribute = {
    name: "dragHandle",
    attribute: "drag-handle",
    handle: (element) => {
      ensureDragStyles(element.getRootNode());
    }
  };
  var dragNoDragAttribute = {
    name: "dragNoDrag",
    attribute: "drag-nodrag",
    handle: () => {
    }
  };
  var dragAttribute = {
    name: "drag",
    attribute: "drag",
    handle: (element, value, runtime, parsedAttr) => {
      ensureDragStyles(element.getRootNode());
      const arg = parsedAttr?.argument;
      if (arg === "item" || element.hasAttribute("data-drag-item")) {
        return dragItemAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (arg === "handle" || element.hasAttribute("data-drag-handle")) {
        return dragHandleAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (arg === "nodrag" || element.hasAttribute("data-drag-nodrag")) {
        return dragNoDragAttribute.handle(element, value, runtime, parsedAttr);
      }
      const isContainer = isContainerElement(element);
      if (!isContainer && !value) {
        return dragItemAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (element.__nexusDragBound)
        return element.__nexusDragCleanup;
      element.__nexusDragBound = true;
      const container = element;
      let cleanupEffect2 = void 0;
      let listExpr = "";
      if (value && value.trim()) {
        try {
          const evaluated = runtime.evaluate(container, value);
          if (evaluated && typeof evaluated === "object" && !Array.isArray(evaluated) && evaluated.list) {
            listExpr = evaluated.list;
          } else if (typeof evaluated === "string") {
            listExpr = evaluated;
          } else {
            listExpr = value.trim();
          }
        } catch {
          listExpr = value.trim();
        }
      }
      if (!listExpr) {
        listExpr = container.getAttribute("data-drag-container") || container.getAttribute("data-teleport_drop") || "";
      }
      container.__dragListExpr = listExpr;
      const [_, stopEffect] = runtime.elementBoundEffect(container, () => {
        const swapThreshExpr = container.getAttribute("data-bind-data-drag-swap-threshold") || container.getAttribute("data-bind_data-drag-swap-threshold");
        const swapThreshVal = swapThreshExpr ? runtime.evaluate(container, swapThreshExpr) : void 0;
        const invertThreshExpr = container.getAttribute("data-bind-data-drag-invert-swap-threshold") || container.getAttribute("data-bind_data-drag-invert-swap-threshold");
        const invertThreshVal = invertThreshExpr ? runtime.evaluate(container, invertThreshExpr) : void 0;
        if (!container.__draggable) {
          try {
            const ghostOpacityAttr = container.getAttribute("data-drag-ghost-opacity");
            const ghostOpacity = ghostOpacityAttr ? parseFloat(ghostOpacityAttr) : void 0;
            const ctx = buildReorderContext(container, listExpr, runtime, {
              ghostOpacity
            });
            const engine = new DragReorderEngine(ctx, runtime);
            container.__draggable = engine;
            const enhancedContainer = container;
            if (!enhancedContainer[CLEANUP_FUNCTIONS_KEY]) {
              enhancedContainer[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
            }
            const containerCleanups = enhancedContainer[CLEANUP_FUNCTIONS_KEY];
            const cleanupFn = () => {
              if (engine.draggable) {
                engine.draggable.destroy();
              }
              delete container.__draggable;
              delete container.__dragListExpr;
            };
            if (containerCleanups instanceof Map) {
              containerCleanups.set("draggable-cleanup", cleanupFn);
            } else if (Array.isArray(containerCleanups)) {
              containerCleanups.push(cleanupFn);
            }
          } catch (err) {
            runtime.reportError(toError(err), container, "drag-init");
          }
        }
        const engineNow = container.__draggable;
        if (engineNow && engineNow.draggable) {
          if (swapThreshVal !== void 0 && swapThreshVal !== null && swapThreshVal !== "") {
            engineNow.draggable.options.swapThreshold = Number(swapThreshVal);
          }
          if (invertThreshVal !== void 0 && invertThreshVal !== null && invertThreshVal !== "") {
            engineNow.draggable.options.invertedSwapThreshold = Number(invertThreshVal);
          }
        }
      });
      cleanupEffect2 = () => {
        stopEffect();
        delete element.__nexusDragBound;
        delete element.__nexusDragCleanup;
      };
      element.__nexusDragCleanup = cleanupEffect2;
      return cleanupEffect2;
    }
  };
  var drag_default2 = dragAttribute;

  // ux/src/modules/attributes/effect.ts
  var effect_exports = {};
  __export(effect_exports, {
    default: () => effect_default
  });
  var effectModule = {
    name: "effect",
    attribute: "effect",
    handle: (el, value, runtime) => {
      let isEvaluating = false;
      return runtime.bind(el, value, () => {
        if (isEvaluating)
          return;
        isEvaluating = true;
        try {
          runtime.evaluate(el, value);
        } finally {
          isEvaluating = false;
        }
      }, { raw: true });
    }
  };
  var effect_default = effectModule;

  // ux/src/modules/attributes/flow.ts
  var flow_exports = {};
  __export(flow_exports, {
    default: () => flow_default,
    flowAttribute: () => flowAttribute,
    flowEdgeReconnectAttribute: () => flowEdgeReconnectAttribute,
    flowEdgeToolbarAttribute: () => flowEdgeToolbarAttribute,
    flowEdgesAttribute: () => flowEdgesAttribute,
    flowHandleAttribute: () => flowHandleAttribute,
    flowMinimapAttribute: () => flowMinimapAttribute,
    flowNodeAttribute: () => flowNodeAttribute,
    flowNodeToolbarAttribute: () => flowNodeToolbarAttribute,
    flowResizerAttribute: () => flowResizerAttribute,
    flowSideAttribute: () => flowSideAttribute,
    flowViewportAttribute: () => flowViewportAttribute,
    sharedViewport: () => sharedViewport,
    simpleBezier: () => simpleBezier,
    toFlowCoords: () => toFlowCoords
  });

  // ux/src/engine/utils/pointer.ts
  function trackPointerDrag(element, callbacks) {
    let isTracking = false;
    let startX = 0;
    let startY = 0;
    let currentPointerId = null;
    const onPointerMove = (e) => {
      if (!isTracking || currentPointerId !== null && e.pointerId !== currentPointerId)
        return;
      callbacks.onMove?.(e, {
        dx: e.clientX - startX,
        dy: e.clientY - startY,
        startX,
        startY
      });
    };
    const onPointerUp = (e) => {
      if (!isTracking || currentPointerId !== null && e.pointerId !== currentPointerId)
        return;
      isTracking = false;
      globalThis.removeEventListener("pointermove", onPointerMove);
      globalThis.removeEventListener("pointerup", onPointerUp);
      globalThis.removeEventListener("pointercancel", onPointerUp);
      element.removeEventListener("lostpointercapture", onPointerUp);
      if (callbacks.capture && currentPointerId !== null) {
        try {
          element.releasePointerCapture(currentPointerId);
        } catch {
        }
      }
      callbacks.onEnd?.(e, {
        dx: e.clientX - startX,
        dy: e.clientY - startY,
        startX,
        startY
      });
      currentPointerId = null;
    };
    const onPointerDown = (e) => {
      if (e.isPrimary === false || isTracking)
        return;
      if (callbacks.onStart) {
        const allowed = callbacks.onStart(e);
        if (allowed === false)
          return;
      }
      isTracking = true;
      startX = e.clientX;
      startY = e.clientY;
      currentPointerId = e.pointerId;
      if (callbacks.capture) {
        try {
          element.setPointerCapture(e.pointerId);
        } catch {
        }
      }
      globalThis.addEventListener("pointermove", onPointerMove);
      globalThis.addEventListener("pointerup", onPointerUp);
      globalThis.addEventListener("pointercancel", onPointerUp);
      element.addEventListener("lostpointercapture", onPointerUp);
    };
    element.addEventListener("pointerdown", onPointerDown);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("lostpointercapture", onPointerUp);
      globalThis.removeEventListener("pointermove", onPointerMove);
      globalThis.removeEventListener("pointerup", onPointerUp);
      globalThis.removeEventListener("pointercancel", onPointerUp);
    };
  }

  // ux/src/modules/attributes/flow.ts
  var SVG_NS = "http://www.w3.org/2000/svg";
  var MIN_ZOOM = 0.2;
  var MAX_ZOOM = 4;
  var NO_PAN = "[data-flow-node],[data-flow-handle],[data-flow-nodrag],[data-flow-resizer],[data-flow-minimap],.flow-edge,.flow-edge-interaction,.flow-edge-label-group,button,a,input,textarea,select,label";
  var sharedViewport = (el) => {
    const flow = el?.closest("[data-flow]");
    const vp = flow?.__flowViewport;
    if (vp) {
      const _t = vp.tick;
      return vp;
    }
    return { x: 0, y: 0, zoom: 1 };
  };
  var toFlowCoords = (container, clientX, clientY, vp) => {
    const r = container.getBoundingClientRect();
    const v = vp || sharedViewport(container);
    const z = v.zoom || 1;
    return { x: (clientX - r.left - (v.x || 0)) / z, y: (clientY - r.top - (v.y || 0)) / z };
  };
  var simpleBezier = (x1, y1, x2, y2) => {
    const dx = Math.abs(x1 - x2) / 2;
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };
  var FLOW_CSS = `[data-flow]{--fp:var(--color-primary,#3b82f6);--fa:var(--color-accent,#00cdb7);position:relative;overflow:hidden;user-select:none;cursor:grab;&:active{cursor:grabbing}}[data-flow-viewport],[data-flow]>.flow-viewport,[data-flow]>[data-flow="viewport"]{position:absolute;inset:0;width:100%;height:100%;transform-origin:0 0}[data-flow-edges],.flow-edges{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;z-index:10}[data-flow-node]{position:absolute;top:0;left:0;cursor:grab;user-select:none;&:active{cursor:grabbing}&.selected>*:first-child{box-shadow:0 0 0 2px var(--fp),0 20px 25px -5px rgba(0,0,0,.25)}&.selected>*{outline:2px solid var(--fp);outline-offset:2px}&:hover .flow-resizer,&.selected .flow-resizer{opacity:1}}[data-flow-handle]{position:absolute;width:.75rem;height:.75rem;border-radius:9999px;background:var(--fp,currentColor);border:2px solid var(--color-base-100,#fff);cursor:crosshair;z-index:20;box-sizing:border-box;transition:transform .15s;&:hover{transform:scale(1.25)}}:is([data-flow-handle-side="left"],[data-flow-side="left"],[data-flow-handle="target"]:not([data-flow-side]):not([data-flow-handle-side])){left:0;top:50%;transform:translate(-50%,-50%);&:hover{transform:translate(-50%,-50%) scale(1.25)}}:is([data-flow-handle-side="right"],[data-flow-side="right"],[data-flow-handle="source"]:not([data-flow-side]):not([data-flow-handle-side])){right:0;top:50%;transform:translate(50%,-50%);&:hover{transform:translate(50%,-50%) scale(1.25)}}:is([data-flow-handle-side="top"],[data-flow-side="top"]){top:0;left:50%;transform:translate(-50%,-50%);&:hover{transform:translate(-50%,-50%) scale(1.25)}}:is([data-flow-handle-side="bottom"],[data-flow-side="bottom"]){bottom:0;left:50%;transform:translate(-50%,50%);&:hover{transform:translate(-50%,50%) scale(1.25)}}.flow-edge-interaction{fill:none;stroke:transparent;stroke-width:20px;cursor:pointer;pointer-events:stroke}.flow-edge{fill:none;stroke:currentColor;stroke-width:2px;opacity:.75;cursor:pointer;pointer-events:stroke;transition:opacity .15s,stroke-width .15s,stroke .15s;&:hover,.flow-edge-interaction:hover+&{opacity:1;stroke-width:3.5px;stroke:var(--fp)}&.selected{opacity:1;stroke:var(--fa)!important;stroke-width:4px!important;filter:drop-shadow(0 0 6px var(--fa))}}.flow-edge-label-group{pointer-events:all;cursor:pointer;&.selected .flow-edge-label-bg{stroke:var(--fa)!important;stroke-width:2px!important;fill:var(--color-base-200,#334155)}}.flow-node-toolbar{position:absolute;z-index:40;pointer-events:auto;transition:opacity .15s,transform .15s}.flow-node-toolbar-top{bottom:100%;left:50%;transform:translate(-50%,-8px)}.flow-node-toolbar-bottom{top:100%;left:50%;transform:translate(-50%,8px)}.flow-edge-reconnect-handle{width:12px;height:12px;border-radius:9999px;background:var(--fa);border:2px solid var(--color-base-100,#1e293b);cursor:grab;position:absolute;transform:translate(-50%,-50%);z-index:60;box-shadow:0 0 8px var(--fa);pointer-events:auto;&:active{cursor:grabbing}}.flow-edge-animated{stroke-dasharray:6 4;animation:flow-edge-dash .8s linear infinite}@keyframes flow-edge-dash{from{stroke-dashoffset:20}to{stroke-dashoffset:0}}.flow-edge-preview{pointer-events:none;stroke-dasharray:4 4}.flow-selection-rect{position:absolute;border:1.5px dashed var(--fp);background:color-mix(in srgb,var(--fp) 12%,transparent);pointer-events:none;z-index:50;border-radius:4px}.flow-resizer{position:absolute;inset:-2px;pointer-events:none;opacity:0;transition:opacity .15s}.flow-resize-handle{position:absolute;width:8px;height:8px;background:var(--color-base-100,#fff);border:1.5px solid var(--fp);border-radius:2px;z-index:30;box-sizing:border-box;pointer-events:all;&.top-left{top:-4px;left:-4px;cursor:nwse-resize}&.top-right{top:-4px;right:-4px;cursor:nesw-resize}&.bottom-left{bottom:-4px;left:-4px;cursor:nesw-resize}&.bottom-right{bottom:-4px;right:-4px;cursor:nwse-resize}&.top{top:-4px;left:50%;transform:translateX(-50%);cursor:ns-resize}&.bottom{bottom:-4px;left:50%;transform:translateX(-50%);cursor:ns-resize}&.left{left:-4px;top:50%;transform:translateY(-50%);cursor:ew-resize}&.right{right:-4px;top:50%;transform:translateY(-50%);cursor:ew-resize}}.flow-minimap{position:absolute;bottom:1rem;right:1rem;width:160px;height:100px;background:color-mix(in srgb,var(--color-base-100,#fff) 85%,transparent);backdrop-filter:blur(8px);border:1px solid color-mix(in srgb,var(--color-base-content,#000) 15%,transparent);border-radius:.75rem;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,.1);z-index:35}.flow-minimap-svg{width:100%;height:100%}.flow-minimap-node{fill:var(--fp);opacity:.7}.flow-minimap-lens{fill:color-mix(in srgb,var(--fp) 15%,transparent);stroke:var(--fp);stroke-width:1.5px;cursor:grab;&:active{cursor:grabbing}}.flow-edge-label-bg{fill:var(--color-base-100,#1e293b);stroke:color-mix(in srgb,currentColor 15%,transparent);stroke-width:1px;rx:4px}.flow-edge-label-text{fill:currentColor;font-size:10px;font-weight:600;text-anchor:middle;dominant-baseline:central}`;
  var flowSheetRef = { sheet: null };
  var activeFlowElement = null;
  function ensureFlowStyles(root) {
    ensureAdoptedStylesheet(FLOW_CSS, flowSheetRef, root);
  }
  function createSvgEl(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs)
      for (const k in attrs)
        el.setAttribute(k, attrs[k]);
    return el;
  }
  var getNodeId = (nodeEl) => nodeEl?.id || nodeEl?.getAttribute("data-bind-id")?.replace(/^['"]|['"]$/g, "").replace(/^node-/, "") || "";
  function clearEdgeSelection(el, runtime) {
    try {
      runtime.evaluate(el, `if(typeof activeEdge!=='undefined')activeEdge=null;if(typeof edges!=='undefined'&&Array.isArray(edges)){edges.forEach(ed=>{ed.selected=false});edges=[...edges]}`);
    } catch {
    }
  }
  var flowViewportAttribute = {
    name: "flowViewport",
    attribute: "flow-viewport",
    handle: (element) => {
      ensureFlowStyles(element.getRootNode());
    }
  };
  var flowAttribute = {
    name: "flow",
    attribute: "flow",
    handle: (element, value, runtime, parsedAttr) => {
      const arg = parsedAttr?.argument;
      if (arg) {
        const sub = {
          viewport: flowViewportAttribute,
          node: flowNodeAttribute,
          handle: flowHandleAttribute,
          edges: flowEdgesAttribute,
          minimap: flowMinimapAttribute,
          resizer: flowResizerAttribute,
          side: flowSideAttribute,
          "node-toolbar": flowNodeToolbarAttribute,
          toolbar: flowNodeToolbarAttribute,
          "edge-toolbar": flowEdgeToolbarAttribute,
          "edge-dock": flowEdgeToolbarAttribute,
          reconnect: flowEdgeReconnectAttribute,
          "edge-reconnect": flowEdgeReconnectAttribute
        };
        return sub[arg]?.handle(element, value, runtime, parsedAttr);
      }
      if (!element.hasAttribute("data-flow"))
        return;
      ensureFlowStyles(element.getRootNode());
      let config = {};
      if (value && value.trim()) {
        try {
          config = runtime.evaluate(element, value);
        } catch {
          config = {};
        }
      }
      const isViewportObj = config && typeof config === "object" && !Array.isArray(config) && ("zoom" in config || "x" in config || "y" in config);
      let state;
      if (isViewportObj) {
        state = config;
      } else {
        let inScopeVp = null;
        try {
          inScopeVp = runtime.evaluate(element, "viewport");
        } catch {
        }
        if (inScopeVp && typeof inScopeVp === "object" && ("zoom" in inScopeVp || "x" in inScopeVp || "y" in inScopeVp)) {
          state = inScopeVp;
        } else {
          state = reactive({ x: 0, y: 0, zoom: 1 });
        }
      }
      if (state.zoom === void 0)
        state.zoom = 1;
      if (state.x === void 0)
        state.x = 0;
      if (state.y === void 0)
        state.y = 0;
      const content = element.querySelector("[data-flow-viewport], .flow-viewport") || element.firstElementChild || element;
      element.__flowViewport = state;
      const gridAttr = element.getAttribute("data-flow-grid");
      const gridSize = config?.grid ?? (gridAttr !== null ? parseFloat(gridAttr) || 0 : 0);
      let isPanning = false;
      let startX = 0;
      let startY = 0;
      let isSelecting = false;
      let selStartX = 0;
      let selStartY = 0;
      let selRectEl = null;
      let didMove = false;
      const canPan = (e) => {
        if (e.button === 1)
          return true;
        if (e.button === 0 && e.altKey)
          return true;
        if (e.button === 0)
          return !e.target.closest(NO_PAN);
        return false;
      };
      const stopCanvasDrag = trackPointerDrag(element, {
        capture: true,
        onStart: (e) => {
          if (!canPan(e))
            return false;
          didMove = false;
          if (e.button === 0 && e.shiftKey) {
            isSelecting = true;
            const pt = toFlowCoords(element, e.clientX, e.clientY, state);
            selStartX = pt.x;
            selStartY = pt.y;
            selRectEl = document.createElement("div");
            selRectEl.className = "flow-selection-rect";
            content.appendChild(selRectEl);
            return true;
          }
          isPanning = true;
          startX = e.clientX - state.x;
          startY = e.clientY - state.y;
          element.style.cursor = "grabbing";
          return true;
        },
        onMove: (e) => {
          if (isSelecting && selRectEl) {
            didMove = true;
            const pt = toFlowCoords(element, e.clientX, e.clientY, state);
            const minX = Math.min(selStartX, pt.x);
            const minY = Math.min(selStartY, pt.y);
            const w = Math.abs(pt.x - selStartX);
            const h = Math.abs(pt.y - selStartY);
            selRectEl.style.left = `${minX}px`;
            selRectEl.style.top = `${minY}px`;
            selRectEl.style.width = `${w}px`;
            selRectEl.style.height = `${h}px`;
            const nodes = runtime.evaluate(element, "nodes");
            if (Array.isArray(nodes)) {
              nodes.forEach((n) => {
                const p = n.position || n;
                const nx = p.x || 0;
                const ny = p.y || 0;
                const nw = n.w || n.width || 176;
                const nh = n.h || n.height || 90;
                const inside = nx < minX + w && nx + nw > minX && ny < minY + h && ny + nh > minY;
                n.selected = inside;
              });
            }
            return;
          }
          if (!isPanning)
            return;
          didMove = true;
          state.x = e.clientX - startX;
          state.y = e.clientY - startY;
        },
        onEnd: (e) => {
          if (isSelecting) {
            isSelecting = false;
            selRectEl?.remove();
            selRectEl = null;
            return;
          }
          if (!isPanning)
            return;
          isPanning = false;
          element.style.cursor = "";
          if (!didMove && !e.shiftKey) {
            const nodes = runtime.evaluate(element, "nodes");
            if (Array.isArray(nodes) && nodes.some((n) => n.selected)) {
              nodes.forEach((n) => {
                n.selected = false;
              });
            }
            clearEdgeSelection(element, runtime);
          }
        }
      });
      const onWheel = (e) => {
        e.preventDefault();
        const rect = element.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 15e-4);
        const prevZoom = state.zoom || 1;
        const nextZoom = Math.min(Math.max(prevZoom * factor, MIN_ZOOM), MAX_ZOOM);
        if (nextZoom === prevZoom)
          return;
        const fx = (px - state.x) / prevZoom;
        const fy = (py - state.y) / prevZoom;
        state.x = px - fx * nextZoom;
        state.y = py - fy * nextZoom;
        state.zoom = nextZoom;
      };
      const onActivate = () => {
        activeFlowElement = element;
      };
      element.addEventListener("pointerdown", onActivate, { passive: true });
      element.addEventListener("focusin", onActivate, { passive: true });
      const onKeyDown = (e) => {
        const active = document.activeElement;
        if (!element.isConnected)
          return;
        const isTargeted = active && element.contains(active) || element.matches(":hover") || activeFlowElement === element;
        if (!isTargeted)
          return;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
          return;
        }
        let nodes = [];
        try {
          nodes = runtime.evaluate(element, "nodes") || [];
        } catch {
          nodes = [];
        }
        if (!Array.isArray(nodes))
          return;
        if (e.key === "Delete" || e.key === "Backspace") {
          const hasSelected = nodes.some((n) => n.selected);
          let edges = [];
          try {
            edges = runtime.evaluate(element, "edges") || [];
          } catch {
          }
          const hasSelectedEdge = Array.isArray(edges) && edges.some((ed) => ed.selected);
          if (hasSelected || hasSelectedEdge) {
            e.preventDefault();
            try {
              runtime.evaluate(element, `
              edges = (typeof edges !== 'undefined' && Array.isArray(edges)) ? edges.filter(e => !e.selected && !nodes.some(n => n.selected && (String(n.id) === String(e.source) || String(n.id) === String(e.target)))) : [];
              nodes = nodes.filter(n => !n.selected);
              if (typeof activeEdge !== 'undefined') activeEdge = null;
            `);
            } catch {
              if (hasSelected) {
                const selectedIds = new Set(nodes.filter((n) => n.selected).map((n) => String(n.id)));
                const remaining = nodes.filter((n) => !selectedIds.has(String(n.id)));
                nodes.length = 0;
                nodes.push(...remaining);
              }
              if (hasSelectedEdge && Array.isArray(edges)) {
                const remainingEdges = edges.filter((ed) => !ed.selected);
                edges.length = 0;
                edges.push(...remainingEdges);
              }
            }
          }
        } else if (e.key.startsWith("Arrow")) {
          const selectedNodes = nodes.filter((n) => n.selected);
          if (selectedNodes.length > 0) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            selectedNodes.forEach((n) => {
              const p = n.position || n;
              if (e.key === "ArrowLeft")
                p.x = (p.x || 0) - step;
              if (e.key === "ArrowRight")
                p.x = (p.x || 0) + step;
              if (e.key === "ArrowUp")
                p.y = (p.y || 0) - step;
              if (e.key === "ArrowDown")
                p.y = (p.y || 0) + step;
            });
          }
        } else if (e.key === "Escape") {
          nodes.forEach((n) => {
            n.selected = false;
          });
          clearEdgeSelection(element, runtime);
        }
      };
      element.addEventListener("wheel", onWheel, { passive: false });
      window.addEventListener("keydown", onKeyDown);
      const stop2 = runtime.effect(() => {
        const zoom = state.zoom || 1;
        const x = state.x || 0;
        const y = state.y || 0;
        if (content !== element && !content.hasAttribute("data-flow-viewport")) {
          content.setAttribute("data-flow-viewport", "");
        }
        content.style.transformOrigin = "0 0";
        content.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
        if (gridSize > 0 && element.style.backgroundImage) {
          const scaled = gridSize * zoom;
          element.style.backgroundSize = `${scaled}px ${scaled}px`;
          element.style.backgroundPosition = `${x}px ${y}px`;
        }
      });
      return () => {
        runtime.stop(stop2);
        stopCanvasDrag();
        element.removeEventListener("wheel", onWheel);
        element.removeEventListener("pointerdown", onActivate);
        element.removeEventListener("focusin", onActivate);
        window.removeEventListener("keydown", onKeyDown);
        if (activeFlowElement === element)
          activeFlowElement = null;
        delete element.__flowViewport;
      };
    }
  };
  var flowNodeAttribute = {
    name: "flowNode",
    attribute: "flow-node",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const nodeState = runtime.evaluate(element, value);
      if (!nodeState || typeof nodeState !== "object")
        return;
      const readPos = (n = nodeState) => {
        const p = n.position;
        return p ? { x: p.x || 0, y: p.y || 0 } : { x: n.x || 0, y: n.y || 0 };
      };
      const writePos = (n, x, y) => {
        if (n.position) {
          n.position.x = x;
          n.position.y = y;
        } else {
          n.x = x;
          n.y = y;
        }
      };
      const resolveSnap = () => {
        const local = element.getAttribute("data-flow-snap");
        if (local !== null)
          return parseFloat(local) || 0;
        const flowEl = element.closest("[data-flow]");
        const grid = flowEl?.getAttribute("data-flow-grid");
        if (grid !== null && grid !== void 0)
          return parseFloat(grid) || 0;
        return 0;
      };
      const snapPoint = (x, y, s) => s > 0 ? { x: Math.round(x / s) * s, y: Math.round(y / s) * s } : { x, y };
      let dragGroup = [];
      const stopNodeDrag = trackPointerDrag(element, {
        capture: true,
        onStart: (e) => {
          if (e.button !== 0 || e.altKey)
            return false;
          if (e.target.closest(
            "[data-flow-handle],[data-flow-nodrag],[data-flow-resizer],button,a,input,textarea,select,label"
          ))
            return false;
          e.stopPropagation();
          const flowEl = element.closest("[data-flow]");
          let allNodes = [];
          try {
            allNodes = runtime.evaluate(flowEl || element, "nodes") || [];
          } catch {
            allNodes = [];
          }
          if (e.shiftKey) {
            nodeState.selected = !nodeState.selected;
          } else {
            if (!nodeState.selected) {
              allNodes.forEach((n) => {
                n.selected = false;
              });
              nodeState.selected = true;
            }
          }
          clearEdgeSelection(flowEl || element, runtime);
          const selectedNodes = allNodes.filter((n) => n.selected);
          const movingNodes = selectedNodes.length > 0 && nodeState.selected ? selectedNodes : [nodeState];
          const groupSet = new Set(movingNodes);
          allNodes.forEach((n) => {
            if (n.parentId && movingNodes.some((p) => String(p.id) === String(n.parentId))) {
              groupSet.add(n);
            }
          });
          dragGroup = Array.from(groupSet).map((n) => {
            const p = readPos(n);
            return { node: n, initialX: p.x, initialY: p.y };
          });
          element.style.zIndex = "1000";
        },
        onMove: (_e, delta) => {
          const flowEl = element.closest("[data-flow]");
          const vp = flowEl?.__flowViewport;
          const zoom = vp?.zoom || 1;
          const dx = delta.dx / zoom;
          const dy = delta.dy / zoom;
          const snap = resolveSnap();
          dragGroup.forEach((item) => {
            const snapped = snapPoint(item.initialX + dx, item.initialY + dy, snap);
            writePos(item.node, snapped.x, snapped.y);
          });
        },
        onEnd: () => {
          element.style.zIndex = "";
        }
      });
      const stop2 = runtime.effect(() => {
        element.style.position = "absolute";
        element.style.left = "0";
        element.style.top = "0";
        const p = readPos();
        const s = snapPoint(p.x, p.y, resolveSnap());
        element.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
        if (nodeState.width !== void 0) {
          element.style.width = typeof nodeState.width === "number" ? `${nodeState.width}px` : nodeState.width;
        }
        if (nodeState.height !== void 0) {
          element.style.height = typeof nodeState.height === "number" ? `${nodeState.height}px` : nodeState.height;
        }
        if (nodeState.selected) {
          element.classList.add("selected");
        } else {
          element.classList.remove("selected");
        }
      });
      return () => {
        runtime.stop(stop2);
        stopNodeDrag();
      };
    }
  };
  var flowHandleAttribute = {
    name: "flowHandle",
    attribute: "flow-handle",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      let kind = "source";
      const raw = value.trim();
      if (raw === "source" || raw === "target") {
        kind = raw;
      } else if (raw) {
        try {
          const resolved = runtime.evaluate(element, raw);
          if (resolved === "source" || resolved === "target")
            kind = resolved;
        } catch {
        }
      }
      element.setAttribute("data-flow-handle-type", kind);
      const sideAttr = element.getAttribute("data-flow-side");
      if (sideAttr) {
        element.setAttribute("data-flow-handle-side", sideAttr);
      }
      const viewport = () => element.closest("[data-flow]");
      const toFlow = (cx, cy) => toFlowCoords(viewport(), cx, cy);
      const anchorFlow = (el) => {
        const r = el.getBoundingClientRect();
        return toFlow(r.left + r.width / 2, r.top + r.height / 2);
      };
      const edgesArray = () => {
        const vp2 = viewport();
        if (!vp2)
          return null;
        const svg = vp2.querySelector("[data-flow-edges]");
        const expr = svg?.getAttribute("data-flow-edges-expr") || svg?.getAttribute("data-flow-edges") || "edges";
        try {
          const arr = runtime.evaluate(vp2, expr);
          return Array.isArray(arr) ? arr : null;
        } catch {
          return null;
        }
      };
      let preview = null;
      let srcId = "";
      let start = { x: 0, y: 0 };
      let vp = null;
      const stopHandleDrag = trackPointerDrag(element, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          vp = viewport();
          const svg = vp?.querySelector("[data-flow-edges]");
          if (!vp || !svg)
            return false;
          const srcNode = element.closest("[data-flow-node]");
          srcId = getNodeId(srcNode) || element.id || "";
          start = anchorFlow(element);
          preview = createSvgEl("path", {
            class: "flow-edge flow-edge-preview",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2",
            "stroke-dasharray": "4 4"
          });
          preview.style.pointerEvents = "none";
          svg.appendChild(preview);
        },
        onMove: (ev) => {
          if (!preview)
            return;
          const pt = toFlow(ev.clientX, ev.clientY);
          preview.setAttribute("d", simpleBezier(start.x, start.y, pt.x, pt.y));
        },
        onEnd: (ev) => {
          if (preview) {
            preview.remove();
            preview = null;
          }
          const target = document.elementFromPoint(ev.clientX, ev.clientY);
          const tgtId = getNodeId(target?.closest("[data-flow-node]"));
          if (tgtId && tgtId !== srcId) {
            const edges = edgesArray();
            if (edges && !edges.some((ed) => String(ed.source) === String(srcId) && String(ed.target) === String(tgtId))) {
              edges.push({ source: srcId, target: tgtId });
            }
          }
        }
      });
      return () => {
        stopHandleDrag();
      };
    }
  };
  var flowEdgesAttribute = {
    name: "flowEdges",
    attribute: "flow-edges",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const expr = value.trim() || "edges";
      element.setAttribute("data-flow-edges-expr", expr);
      const flowEl = element.closest("[data-flow]");
      const content = flowEl?.querySelector("[data-flow-viewport], .flow-viewport");
      if (content && element.parentElement !== content) {
        content.insertBefore(element, content.firstChild);
      }
      if (!element.querySelector("#flow-defs")) {
        const defs = document.createElementNS(SVG_NS, "defs");
        defs.id = "flow-defs";
        defs.innerHTML = `
        <marker id="flow-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <polyline points="0,0 10,5 0,10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </marker>
        <marker id="flow-arrow-closed" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" stroke="none" />
        </marker>
      `;
        element.insertBefore(defs, element.firstChild);
      }
      const hasCustomTemplate = element.querySelector("template, path[data-for], path[data-effect]");
      if (hasCustomTemplate)
        return;
      const stop2 = runtime.effect(() => {
        const currentFlow = element.closest("[data-flow]");
        let edgeList = [];
        let nodesList = [];
        try {
          const evaluated = runtime.evaluate(element, expr);
          if (Array.isArray(evaluated))
            edgeList = evaluated;
        } catch {
        }
        try {
          const nodesVal = runtime.evaluate(currentFlow || element, "nodes");
          if (Array.isArray(nodesVal))
            nodesList = nodesVal;
        } catch {
        }
        const nodeMap = /* @__PURE__ */ new Map();
        nodesList.forEach((n) => {
          if (n && n.id !== void 0)
            nodeMap.set(String(n.id), n);
        });
        const existingPaths = /* @__PURE__ */ new Map();
        const existingHitPaths = /* @__PURE__ */ new Map();
        const existingLabels = /* @__PURE__ */ new Map();
        element.querySelectorAll("path.flow-edge[data-edge-key]").forEach((p) => {
          existingPaths.set(p.getAttribute("data-edge-key"), p);
        });
        element.querySelectorAll("path.flow-edge-interaction[data-edge-hit-key]").forEach((p) => {
          existingHitPaths.set(p.getAttribute("data-edge-hit-key"), p);
        });
        element.querySelectorAll("g[data-edge-label-key]").forEach((g) => {
          existingLabels.set(g.getAttribute("data-edge-label-key"), g);
        });
        const activeKeys = /* @__PURE__ */ new Set();
        edgeList.forEach((edge) => {
          const srcId = String(edge.source ?? "");
          const tgtId = String(edge.target ?? "");
          if (!srcId || !tgtId)
            return;
          const key = edge.id || `${srcId}->${tgtId}`;
          activeKeys.add(key);
          let hitPathEl = existingHitPaths.get(key);
          if (!hitPathEl) {
            hitPathEl = createSvgEl("path", {
              class: "flow-edge-interaction",
              "data-edge-hit-key": key,
              "data-flow-nodrag": "",
              fill: "none",
              stroke: "transparent",
              "stroke-width": "20"
            });
            element.appendChild(hitPathEl);
          }
          let pathEl = existingPaths.get(key);
          if (!pathEl) {
            pathEl = createSvgEl("path", {
              class: "flow-edge",
              "data-edge-key": key,
              "data-flow-nodrag": "",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2"
            });
            element.appendChild(pathEl);
          }
          pathEl.classList.toggle("flow-edge-animated", !!edge.animated);
          const edgeRes = runtime.$flow?.edge?.(srcId, tgtId, {
            type: edge.type || "bezier",
            curvature: edge.curvature,
            borderRadius: edge.borderRadius,
            offset: edge.offset,
            container: currentFlow || void 0,
            nodeMap,
            nodes: nodesList,
            sourceHandle: edge.sourceHandle,
            targetHandle: edge.targetHandle
          });
          if (edgeRes) {
            edge.labelX = edgeRes.labelX;
            edge.labelY = edgeRes.labelY;
            edge.sourceX = edgeRes.sourceX;
            edge.sourceY = edgeRes.sourceY;
            edge.targetX = edgeRes.targetX;
            edge.targetY = edgeRes.targetY;
            edge.sourceSide = edgeRes.sourceSide;
            edge.targetSide = edgeRes.targetSide;
          }
          const isSelected = !!edge.selected;
          pathEl.classList.toggle("selected", isSelected);
          const handleEdgeClick = (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            if (Array.isArray(nodesList))
              nodesList.forEach((n) => {
                n.selected = false;
              });
            const edgePayload = {
              ...edge,
              labelX: edge.labelX ?? 0,
              labelY: edge.labelY ?? 0,
              sourceX: edge.sourceX ?? 0,
              sourceY: edge.sourceY ?? 0,
              targetX: edge.targetX ?? 0,
              targetY: edge.targetY ?? 0,
              selected: true
            };
            try {
              const targetEl = element.closest("[data-signal]") || currentFlow || element;
              runtime.evaluate(targetEl, `
              if (typeof activeEdge !== 'undefined') activeEdge = activeEdgePayload;
              if (typeof edges !== 'undefined' && Array.isArray(edges)) {
                edges.forEach(e => { e.selected = (e.id === activeEdgePayload.id); });
                edges = [...edges];
              }
            `, { activeEdgePayload: edgePayload });
            } catch {
            }
          };
          for (const el of [hitPathEl, pathEl]) {
            if (!el.__flowEdgeClickBound) {
              el.__flowEdgeClickBound = true;
              el.addEventListener("click", handleEdgeClick);
              el.addEventListener("pointerdown", (e) => e.stopPropagation());
            }
          }
          const d = edgeRes?.d || (typeof edgeRes === "string" ? edgeRes : "");
          if (d && hitPathEl.getAttribute("d") !== d) {
            hitPathEl.setAttribute("d", d);
          }
          if (d && pathEl.getAttribute("d") !== d) {
            pathEl.setAttribute("d", d);
          }
          if (edge.markerEnd) {
            const markerId = edge.markerEnd === "arrowclosed" ? "url(#flow-arrow-closed)" : "url(#flow-arrow)";
            if (pathEl.getAttribute("marker-end") !== markerId) {
              pathEl.setAttribute("marker-end", markerId);
            }
          } else if (pathEl.hasAttribute("marker-end")) {
            pathEl.removeAttribute("marker-end");
          }
          if (edge.label && edgeRes?.labelX !== void 0) {
            let labelG = existingLabels.get(key);
            if (!labelG) {
              labelG = createSvgEl("g", { class: "flow-edge-label-group", "data-edge-label-key": key, "data-flow-nodrag": "" });
              const labelBg = createSvgEl("rect", { class: "flow-edge-label-bg", x: "-32", y: "-10", width: "64", height: "20" });
              const labelText = createSvgEl("text", { class: "flow-edge-label-text" });
              labelText.textContent = String(edge.label);
              labelG.append(labelBg, labelText);
              element.appendChild(labelG);
            } else {
              const textEl = labelG.querySelector("text");
              if (textEl && textEl.textContent !== edge.label)
                textEl.textContent = edge.label;
            }
            labelG.classList.toggle("selected", isSelected);
            if (!labelG.__flowLabelClickBound) {
              labelG.__flowLabelClickBound = true;
              labelG.addEventListener("click", handleEdgeClick);
              labelG.addEventListener("pointerdown", (e) => e.stopPropagation());
            }
            const transformStr = `translate(${edgeRes.labelX}, ${edgeRes.labelY})`;
            if (labelG.getAttribute("transform") !== transformStr) {
              labelG.setAttribute("transform", transformStr);
            }
          }
        });
        existingHitPaths.forEach((p, k) => {
          if (!activeKeys.has(k))
            p.remove();
        });
        existingPaths.forEach((p, k) => {
          if (!activeKeys.has(k))
            p.remove();
        });
        existingLabels.forEach((g, k) => {
          if (!activeKeys.has(k))
            g.remove();
        });
      });
      return () => {
        runtime.stop(stop2);
        element.removeAttribute("data-flow-edges-expr");
      };
    }
  };
  var flowResizerAttribute = {
    name: "flowResizer",
    attribute: "flow-resizer",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const nodeEl = element.closest("[data-flow-node]");
      if (!nodeEl)
        return;
      element.classList.add("flow-resizer");
      const directions = ["nw", "ne", "se", "sw", "n", "s", "e", "w"];
      const handleClassMap = {
        nw: "top-left",
        ne: "top-right",
        se: "bottom-right",
        sw: "bottom-left",
        n: "top",
        s: "bottom",
        e: "right",
        w: "left"
      };
      directions.forEach((dir2) => {
        if (!element.querySelector(`.flow-resize-handle.${handleClassMap[dir2]}`)) {
          const h = document.createElement("div");
          h.className = `flow-resize-handle ${handleClassMap[dir2]}`;
          h.setAttribute("data-flow-nodrag", "");
          h.setAttribute("data-direction", dir2);
          element.appendChild(h);
        }
      });
      let dir = "se";
      let zoom = 1;
      let nodeState = null;
      let initialPos = { x: 0, y: 0 };
      let initialWidth = 176;
      let initialHeight = 90;
      let vp = void 0;
      const stopResizerDrag = trackPointerDrag(element, {
        onStart: (e) => {
          const handle = e.target.closest(".flow-resize-handle");
          if (!handle || e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          dir = handle.getAttribute("data-direction") || "se";
          const flowEl = element.closest("[data-flow]");
          vp = flowEl?.__flowViewport;
          zoom = vp?.zoom || 1;
          const nodeExpr = nodeEl.getAttribute("data-flow-node") || "";
          try {
            nodeState = runtime.evaluate(nodeEl, nodeExpr);
          } catch {
            nodeState = null;
          }
          if (!nodeState)
            return false;
          initialPos = nodeState.position ? { ...nodeState.position } : { x: nodeState.x || 0, y: nodeState.y || 0 };
          initialWidth = nodeState.width || nodeEl.offsetWidth || 176;
          initialHeight = nodeState.height || nodeEl.offsetHeight || 90;
        },
        onMove: (_ev, delta) => {
          if (!nodeState)
            return;
          const dx = delta.dx / zoom;
          const dy = delta.dy / zoom;
          let newW = initialWidth;
          let newH = initialHeight;
          let newX = initialPos.x;
          let newY = initialPos.y;
          if (dir.includes("e"))
            newW = Math.max(80, initialWidth + dx);
          if (dir.includes("w")) {
            const clamped = Math.max(80, initialWidth - dx);
            newX = initialPos.x + (initialWidth - clamped);
            newW = clamped;
          }
          if (dir.includes("s"))
            newH = Math.max(40, initialHeight + dy);
          if (dir.includes("n")) {
            const clamped = Math.max(40, initialHeight - dy);
            newY = initialPos.y + (initialHeight - clamped);
            newH = clamped;
          }
          nodeState.width = newW;
          nodeState.height = newH;
          if (nodeState.position) {
            nodeState.position.x = newX;
            nodeState.position.y = newY;
          } else {
            nodeState.x = newX;
            nodeState.y = newY;
          }
        }
      });
      return () => {
        stopResizerDrag();
      };
    }
  };
  var flowMinimapAttribute = {
    name: "flowMinimap",
    attribute: "flow-minimap",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      let svg;
      if (element instanceof SVGSVGElement) {
        svg = element;
      } else {
        element.classList.add("flow-minimap");
        let existing = element.querySelector("svg.flow-minimap-svg");
        if (!existing) {
          existing = document.createElementNS(SVG_NS, "svg");
          existing.setAttribute("class", "flow-minimap-svg");
          element.appendChild(existing);
        }
        svg = existing;
      }
      const flowEl = element.closest("[data-flow]");
      let minimapBounds = null;
      let currentViewScale = 1;
      let minX = 0;
      let minY = 0;
      const updatePanFromMinimap = (clientX, clientY) => {
        if (!minimapBounds || !flowEl)
          return;
        const vp = flowEl.__flowViewport;
        if (!vp)
          return;
        const px = clientX - minimapBounds.left;
        const py = clientY - minimapBounds.top;
        const flowX = minX + px * currentViewScale;
        const flowY = minY + py * currentViewScale;
        const containerW = flowEl.clientWidth || 800;
        const containerH = flowEl.clientHeight || 600;
        vp.x = containerW / 2 - flowX * (vp.zoom || 1);
        vp.y = containerH / 2 - flowY * (vp.zoom || 1);
      };
      const stopMinimapDrag = trackPointerDrag(svg, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          minimapBounds = svg.getBoundingClientRect();
          updatePanFromMinimap(e.clientX, e.clientY);
        },
        onMove: (e) => {
          updatePanFromMinimap(e.clientX, e.clientY);
        }
      });
      const stop2 = runtime.effect(() => {
        if (!flowEl)
          return;
        const vp = flowEl.__flowViewport;
        let nodesList = [];
        try {
          nodesList = runtime.evaluate(flowEl, "nodes") || [];
        } catch {
          nodesList = [];
        }
        const containerW = flowEl.clientWidth || 800;
        const containerH = flowEl.clientHeight || 600;
        const z = vp?.zoom || 1;
        const viewBB = {
          x: -(vp?.x || 0) / z,
          y: -(vp?.y || 0) / z,
          width: containerW / z,
          height: containerH / z
        };
        let bMinX = viewBB.x;
        let bMinY = viewBB.y;
        let bMaxX = viewBB.x + viewBB.width;
        let bMaxY = viewBB.y + viewBB.height;
        nodesList.forEach((n) => {
          const p = n.position || n;
          const nx = p.x || 0;
          const ny = p.y || 0;
          const nw = n.w || n.width || 176;
          const nh = n.h || n.height || 90;
          bMinX = Math.min(bMinX, nx);
          bMinY = Math.min(bMinY, ny);
          bMaxX = Math.max(bMaxX, nx + nw);
          bMaxY = Math.max(bMaxY, ny + nh);
        });
        const pad = 40;
        minX = bMinX - pad;
        minY = bMinY - pad;
        const totalW = bMaxX - bMinX + pad * 2;
        const totalH = bMaxY - bMinY + pad * 2;
        svg.setAttribute("viewBox", `${minX} ${minY} ${totalW} ${totalH}`);
        currentViewScale = totalW / (svg.clientWidth || 200);
        const existingNodeRects = /* @__PURE__ */ new Map();
        svg.querySelectorAll("rect.flow-minimap-node").forEach((r) => {
          const id = r.getAttribute("data-node-id");
          if (id)
            existingNodeRects.set(id, r);
        });
        const activeIds = /* @__PURE__ */ new Set();
        let lens = svg.querySelector("rect.flow-minimap-lens");
        nodesList.forEach((n) => {
          const id = String(n.id ?? "");
          if (!id)
            return;
          activeIds.add(id);
          const p = n.position || n;
          const nx = p.x || 0;
          const ny = p.y || 0;
          const nw = n.w || n.width || 176;
          const nh = n.h || n.height || 90;
          let rect = existingNodeRects.get(id);
          if (!rect) {
            rect = createSvgEl("rect", { class: "flow-minimap-node", "data-node-id": id });
            svg.insertBefore(rect, lens || null);
          }
          rect.setAttribute("x", String(nx));
          rect.setAttribute("y", String(ny));
          rect.setAttribute("width", String(nw));
          rect.setAttribute("height", String(nh));
        });
        existingNodeRects.forEach((r, id) => {
          if (!activeIds.has(id))
            r.remove();
        });
        if (!lens) {
          lens = createSvgEl("rect", { class: "flow-minimap-lens" });
          svg.appendChild(lens);
        }
        lens.setAttribute("x", String(viewBB.x));
        lens.setAttribute("y", String(viewBB.y));
        lens.setAttribute("width", String(viewBB.width));
        lens.setAttribute("height", String(viewBB.height));
      });
      return () => {
        runtime.stop(stop2);
        stopMinimapDrag();
      };
    }
  };
  var flowSideAttribute = {
    name: "flowSide",
    attribute: "flow-side",
    handle: (element, value, runtime) => {
      let side = value.trim();
      if (side) {
        try {
          const resolved = runtime.evaluate(element, side);
          if (typeof resolved === "string")
            side = resolved;
        } catch {
        }
      }
      if (side) {
        element.setAttribute("data-flow-handle-side", side);
      }
    }
  };
  var flowNodeToolbarAttribute = {
    name: "flowNodeToolbar",
    attribute: "flow-node-toolbar",
    handle: (element, value) => {
      ensureFlowStyles(element.getRootNode());
      const position = value ? value.trim() : "top";
      element.classList.add("flow-node-toolbar", `flow-node-toolbar-${position}`);
      element.setAttribute("data-flow-nodrag", "");
    }
  };
  var flowEdgeToolbarAttribute = {
    name: "flowEdgeToolbar",
    attribute: "flow-edge-toolbar",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      element.setAttribute("data-flow-nodrag", "");
      const stop2 = runtime.effect(() => {
        let active = null;
        try {
          active = runtime.evaluate(element, "activeEdge");
        } catch {
        }
        if (active && (active.labelX !== void 0 || active.labelY !== void 0)) {
          const lx = Number(active.labelX) || 0;
          const ly = Number(active.labelY) || 0;
          element.style.left = `${lx}px`;
          element.style.top = `${ly}px`;
          element.style.transform = "translate(-50%, -140%)";
        }
      });
      return () => {
        runtime.stop(stop2);
      };
    }
  };
  var flowEdgeReconnectAttribute = {
    name: "flowEdgeReconnect",
    attribute: "flow-edge-reconnect",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const terminal = value ? value.trim() : "target";
      element.classList.add("flow-edge-reconnect-handle");
      element.setAttribute("data-flow-nodrag", "");
      let preview = null;
      let staticPt = { x: 0, y: 0 };
      let flowEl = null;
      const stopDrag = trackPointerDrag(element, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          flowEl = element.closest("[data-flow]");
          const svg = flowEl?.querySelector("[data-flow-edges]");
          if (!flowEl || !svg)
            return false;
          let edge = null;
          try {
            edge = runtime.evaluate(element, "activeEdge");
          } catch {
            edge = null;
          }
          if (!edge)
            return false;
          staticPt = terminal === "target" ? { x: edge.sourceX || 0, y: edge.sourceY || 0 } : { x: edge.targetX || 0, y: edge.targetY || 0 };
          preview = createSvgEl("path", {
            class: "flow-edge flow-edge-preview selected",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "2.5",
            "stroke-dasharray": "4 4"
          });
          preview.style.pointerEvents = "none";
          svg.appendChild(preview);
          return true;
        },
        onMove: (ev) => {
          if (!preview || !flowEl)
            return;
          const pt = toFlowCoords(flowEl, ev.clientX, ev.clientY);
          const s = terminal === "target" ? staticPt : pt;
          const t = terminal === "target" ? pt : staticPt;
          preview.setAttribute("d", simpleBezier(s.x, s.y, t.x, t.y));
        },
        onEnd: (ev) => {
          if (preview) {
            preview.remove();
            preview = null;
          }
          const target = document.elementFromPoint(ev.clientX, ev.clientY);
          const newId = getNodeId(target?.closest("[data-flow-node]"));
          if (newId) {
            try {
              const edge = runtime.evaluate(element, "activeEdge");
              if (edge) {
                if (terminal === "target" && String(edge.source) !== String(newId)) {
                  edge.target = newId;
                } else if (terminal === "source" && String(edge.target) !== String(newId)) {
                  edge.source = newId;
                }
              }
            } catch {
            }
          }
        }
      });
      const stopPos = runtime.effect(() => {
        let active = null;
        try {
          active = runtime.evaluate(element, "activeEdge");
        } catch {
        }
        if (active) {
          const x = Number(terminal === "target" ? active.targetX : active.sourceX) || 0;
          const y = Number(terminal === "target" ? active.targetY : active.sourceY) || 0;
          element.style.left = `${x}px`;
          element.style.top = `${y}px`;
        }
      });
      return () => {
        runtime.stop(stopPos);
        stopDrag();
      };
    }
  };
  var flow_default = flowAttribute;

  // ux/src/modules/attributes/for.ts
  var for_exports = {};
  __export(for_exports, {
    default: () => for_default
  });
  init_debug();
  init_consts();
  var isFlowNode = (n) => n instanceof HTMLElement || n instanceof SVGElement;
  function copyNexusMetadata(src, dest) {
    const srcClasses = nexusClassMap.get(src);
    if (srcClasses) {
      nexusClassMap.set(dest, new Set(srcClasses));
    }
    const srcStyles = nexusStyleMap.get(src);
    if (srcStyles) {
      nexusStyleMap.set(dest, new Set(srcStyles));
    }
    const srcChildren = Array.from(src.children);
    const destChildren = Array.from(dest.children);
    for (let i = 0; i < srcChildren.length; i++) {
      if (srcChildren[i] && destChildren[i]) {
        copyNexusMetadata(srcChildren[i], destChildren[i]);
      }
    }
  }
  var forModule = {
    name: "for",
    attribute: "for",
    handle: (el, value, runtime) => {
      const templateRef = el.getAttribute("data-template");
      const targetTemplate = templateRef ? document.querySelector(templateRef) : null;
      const isTemplate = el instanceof HTMLTemplateElement || !!targetTemplate;
      const blueprint = targetTemplate ? targetTemplate.content : isTemplate ? el.content : el;
      let itemKey = "";
      let indexKey = void 0;
      let itemsExpr = "";
      const inIdx = value.indexOf(" in ");
      if (inIdx === -1) {
        initError("for", `Invalid syntax: ${value}. Expected "item in items"`, el, value);
        return;
      }
      const lhs = value.substring(0, inIdx).trim();
      itemsExpr = value.substring(inIdx + 4).trim();
      if (lhs.startsWith("(") && lhs.endsWith(")")) {
        const inner = lhs.substring(1, lhs.length - 1);
        const commaIdx = inner.indexOf(",");
        if (commaIdx !== -1) {
          itemKey = inner.substring(0, commaIdx).trim();
          indexKey = inner.substring(commaIdx + 1).trim();
        } else {
          itemKey = inner.trim();
        }
      } else {
        itemKey = lhs;
      }
      const anchor = document.createComment(` for: ${value} `);
      el.parentNode?.insertBefore(anchor, el);
      if (!isTemplate) {
        el.style.display = "none";
        el[IS_TEMPLATE_KEY] = true;
      }
      const rawKeyExpr = el.getAttribute("data-key") || el.getAttribute(":key");
      const keyExpr = rawKeyExpr ? rawKeyExpr.trim() : null;
      let fastKeyExtractor = null;
      if (keyExpr) {
        if (keyExpr === itemKey) {
          fastKeyExtractor = (item) => item;
        } else if (indexKey && keyExpr === indexKey) {
          fastKeyExtractor = (_item, index) => index;
        } else if (keyExpr.startsWith(`${itemKey}.`)) {
          const prop = keyExpr.slice(itemKey.length + 1);
          if (/^[a-zA-Z_$][\w$]*$/.test(prop)) {
            fastKeyExtractor = (item) => item != null && typeof item === "object" ? item[prop] : void 0;
          }
        }
      }
      const mountedMap = /* @__PURE__ */ new Map();
      const cleanup = runtime.bind(el, itemsExpr, (evaluated) => {
        const items = evaluated;
        if (!Array.isArray(items))
          return;
        const currentKeys = /* @__PURE__ */ new Set();
        const nextNodes = [];
        const newlyCreatedNodes = [];
        for (let index = 0; index < items.length; index++) {
          const item = items[index];
          let key;
          if (fastKeyExtractor) {
            const extracted = fastKeyExtractor(item, index);
            if (extracted !== void 0 && extracted !== null) {
              key = extracted;
            }
          } else if (keyExpr) {
            try {
              const extras = { [itemKey]: item };
              if (indexKey)
                extras[indexKey] = index;
              const evaluatedKey = runtime.evaluate(el, keyExpr, extras);
              if (evaluatedKey !== void 0 && evaluatedKey !== null) {
                key = evaluatedKey;
              }
            } catch {
            }
          }
          if (key === void 0 || key === null) {
            key = item?.id ?? (typeof item === "object" && item !== null ? index : item);
          }
          if (currentKeys.has(key)) {
            key = `${String(key)}__${index}`;
          }
          currentKeys.add(key);
          let nodes = mountedMap.get(key);
          if (!nodes) {
            const clone = isTemplate ? blueprint.cloneNode(true) : blueprint.cloneNode(true);
            if (!isTemplate) {
              copyNexusMetadata(blueprint, clone);
            } else {
              const srcChildren = Array.from(blueprint.childNodes).filter((n) => n instanceof HTMLElement);
              const destChildren = Array.from(clone.childNodes).filter((n) => n instanceof HTMLElement);
              for (let i = 0; i < srcChildren.length; i++) {
                if (srcChildren[i] && destChildren[i]) {
                  copyNexusMetadata(srcChildren[i], destChildren[i]);
                }
              }
            }
            nodes = isTemplate ? Array.from(clone.childNodes).filter(isFlowNode) : [clone];
            for (let ni = 0; ni < nodes.length; ni++) {
              const n = nodes[ni];
              if (isFlowNode(n)) {
                n._ux_key = key;
                n._nexus_key = key;
                const scope = { [itemKey]: item };
                if (indexKey)
                  scope[indexKey] = index;
                addScopeToNode(n, runtime.shallowReactive(scope), el);
                if (!isTemplate) {
                  n.style.display = "";
                  n.removeAttribute("data-for");
                  delete n[IS_TEMPLATE_KEY];
                  if (n[MARKER_KEY] || n[CLEANUP_FUNCTIONS_KEY]) {
                    const cleanClonedMarkers = (target) => {
                      delete target[MARKER_KEY];
                      delete target[CLEANUP_FUNCTIONS_KEY];
                      if (target.childNodes) {
                        target.childNodes.forEach(cleanClonedMarkers);
                      }
                    };
                    cleanClonedMarkers(n);
                  }
                }
                newlyCreatedNodes.push(n);
              }
            }
            mountedMap.set(key, nodes);
          } else {
            for (let ni = 0; ni < nodes.length; ni++) {
              const n = nodes[ni];
              if (isFlowNode(n)) {
                const enhanced = n;
                const stack = enhanced[LOCAL_SCOPES_KEY] || enhanced[DATA_STACK_KEY] || enhanced[Symbol.for("__nexus_local_scopes__")] || enhanced[Symbol.for("__data_stack__")];
                if (stack && stack.length > 0) {
                  const scope = stack[0];
                  if (scope[itemKey] !== item) {
                    scope[itemKey] = item;
                  }
                  if (indexKey && scope[indexKey] !== index) {
                    scope[indexKey] = index;
                  }
                } else {
                  const scope = { [itemKey]: item };
                  if (indexKey)
                    scope[indexKey] = index;
                  addScopeToNode(n, runtime.shallowReactive(scope), el);
                }
              }
            }
          }
          for (let ni = 0; ni < nodes.length; ni++) {
            nextNodes.push(nodes[ni]);
          }
        }
        for (const [key, nodes] of mountedMap.entries()) {
          if (!currentKeys.has(key)) {
            disposeNodes(nodes);
            mountedMap.delete(key);
          }
        }
        const isInitialMount = nextNodes.length === newlyCreatedNodes.length && newlyCreatedNodes.length > 1;
        if (isInitialMount) {
          const fragment = document.createDocumentFragment();
          for (let i = 0; i < nextNodes.length; i++) {
            fragment.appendChild(nextNodes[i]);
          }
          anchor.parentNode?.insertBefore(fragment, anchor);
        } else {
          let expectedBefore = anchor;
          for (let i = nextNodes.length - 1; i >= 0; i--) {
            const node = nextNodes[i];
            if (node.nextSibling !== expectedBefore) {
              if (typeof anchor.parentNode?.moveBefore === "function" && node.parentNode === anchor.parentNode) {
                anchor.parentNode.moveBefore(node, expectedBefore);
              } else {
                anchor.parentNode?.insertBefore(node, expectedBefore);
              }
            }
            expectedBefore = node;
          }
        }
        for (let i = 0; i < newlyCreatedNodes.length; i++) {
          runtime.processElement(newlyCreatedNodes[i], false);
        }
      });
      return () => {
        cleanup?.();
        for (const nodes of mountedMap.values())
          disposeNodes(nodes);
        mountedMap.clear();
        anchor.remove();
      };
    }
  };
  var for_default = forModule;

  // ux/src/modules/attributes/highlight.ts
  var highlight_exports = {};
  __export(highlight_exports, {
    collectHighlightRanges: () => collectHighlightRanges,
    default: () => highlight_default,
    tokenizeSearchQuery: () => tokenizeSearchQuery
  });
  function tokenizeSearchQuery(query) {
    const q = (query || "").trim();
    if (!q)
      return [];
    try {
      const IntlAny = Intl;
      if (typeof Intl !== "undefined" && IntlAny.Segmenter) {
        const seg = new IntlAny.Segmenter("en", { granularity: "word" });
        const out = [];
        for (const s of seg.segment(q)) {
          if (s.isWordLike)
            out.push(s.segment.toLowerCase());
        }
        return out;
      }
    } catch {
    }
    return q.toLowerCase().split(/\s+/).filter(Boolean);
  }
  function normalizeTokens(input, minLength) {
    if (!input)
      return [];
    const raw = Array.isArray(input) ? input : tokenizeSearchQuery(String(input));
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const t = String(raw[i] ?? "").trim().toLowerCase();
      if (t.length >= minLength)
        out.push(t);
    }
    return out;
  }
  function computeScrollTicks(container, ranges) {
    if (ranges.length === 0)
      return [];
    const scrollEl = container.closest(".overflow-y-auto") || container;
    if (!scrollEl)
      return [];
    const scrollRect = scrollEl.getBoundingClientRect();
    const scrollH = scrollEl.scrollHeight;
    if (scrollH <= 0)
      return [];
    const scrollT = scrollEl.scrollTop;
    const ticks = [];
    for (let i = 0; i < ranges.length; i++) {
      const rect = ranges[i].getBoundingClientRect();
      if (!rect || rect.width === 0 && rect.height === 0)
        continue;
      const topInScroll = rect.top - scrollRect.top + scrollT;
      const pct = Math.min(99.5, Math.max(0.5, topInScroll / scrollH * 100));
      if (!ticks.some((t) => Math.abs(t - pct) < 0.8)) {
        ticks.push(Number(pct.toFixed(1)));
      }
    }
    return ticks;
  }
  function collectHighlightRanges(container, tokens) {
    if (typeof document === "undefined" || typeof Range === "undefined" || tokens.length === 0) {
      return [];
    }
    const ranges = [];
    const showText = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 4;
    const walker = document.createTreeWalker(container, showText, null);
    let node;
    while (node = walker.nextNode()) {
      const text = node.textContent;
      if (!text || !text.trim())
        continue;
      const lowerText = text.toLowerCase();
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        let pos = 0;
        while ((pos = lowerText.indexOf(token, pos)) !== -1) {
          const range = new Range();
          range.setStart(node, pos);
          range.setEnd(node, pos + token.length);
          ranges.push(range);
          pos += token.length;
        }
      }
    }
    return ranges;
  }
  var highlightModule = {
    name: "highlight",
    attribute: "highlight",
    metadata: {
      after: ["signal", "for", "if", "component"]
    },
    handle: (el, value, runtime, parsedAttr) => {
      const defaultName = parsedAttr?.argument || "search-match";
      let timerId = null;
      let activeHighlightName = defaultName;
      let ownedHighlight = null;
      let lastCount = 0;
      let lastTicksKey = "";
      let disposed = false;
      const clearHighlight = (name) => {
        if (!ownedHighlight)
          return;
        const mine = ownedHighlight;
        ownedHighlight = null;
        try {
          const cssAny = globalThis.CSS;
          if (cssAny?.highlights?.get(name) === mine) {
            cssAny.highlights.delete(name);
          }
        } catch {
        }
      };
      const emitUpdate = (cb, count, ticks) => {
        if (!cb)
          return;
        const ticksKey = ticks.length === 0 ? "" : ticks.join(",");
        if (count === lastCount && ticksKey === lastTicksKey)
          return;
        lastCount = count;
        lastTicksKey = ticksKey;
        untrack(() => cb(count, ticks));
      };
      const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
        const evaluated = runtime.evaluate(el, value);
        let highlightName = defaultName;
        let rawTokens;
        let includeTicks = false;
        let delayMs = 60;
        let minLength = 2;
        let onUpdate;
        if (typeof evaluated === "string" || Array.isArray(evaluated)) {
          rawTokens = evaluated;
        } else if (evaluated && typeof evaluated === "object") {
          const cfg = evaluated;
          if (cfg.name)
            highlightName = cfg.name;
          rawTokens = cfg.tokens !== void 0 ? cfg.tokens : cfg.query;
          includeTicks = Boolean(cfg.ticks);
          if (typeof cfg.delay === "number" && cfg.delay >= 0)
            delayMs = cfg.delay;
          if (typeof cfg.minLength === "number" && cfg.minLength >= 1)
            minLength = cfg.minLength;
          if (typeof cfg.onUpdate === "function")
            onUpdate = cfg.onUpdate;
        }
        if (activeHighlightName !== highlightName) {
          clearHighlight(activeHighlightName);
          activeHighlightName = highlightName;
        }
        const tokens = normalizeTokens(rawTokens, minLength);
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (tokens.length === 0) {
          clearHighlight(highlightName);
          emitUpdate(onUpdate, 0, []);
          return;
        }
        const cssAny = globalThis;
        if (!cssAny.CSS?.highlights || typeof cssAny.Highlight !== "function") {
          return;
        }
        const runScan = () => {
          timerId = null;
          if (disposed || !el.isConnected)
            return;
          try {
            const ranges = collectHighlightRanges(el, tokens);
            if (ranges.length > 0) {
              const nextHighlight = new cssAny.Highlight(...ranges);
              cssAny.CSS.highlights.set(highlightName, nextHighlight);
              ownedHighlight = nextHighlight;
              const ticks = includeTicks ? computeScrollTicks(el, ranges) : [];
              emitUpdate(onUpdate, ranges.length, ticks);
              el.dispatchEvent(
                new CustomEvent("ux:highlight", {
                  bubbles: true,
                  detail: { name: highlightName, count: ranges.length, ticks }
                })
              );
            } else {
              clearHighlight(highlightName);
              emitUpdate(onUpdate, 0, []);
            }
          } catch {
          }
        };
        if (delayMs === 0) {
          runScan();
        } else {
          timerId = setTimeout(runScan, delayMs);
        }
      });
      return () => {
        disposed = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        clearHighlight(activeHighlightName);
        effectCleanup?.();
      };
    }
  };
  var highlight_default = highlightModule;

  // ux/src/modules/attributes/html.ts
  var html_exports = {};
  __export(html_exports, {
    default: () => html_default
  });
  var htmlModule = {
    name: "html",
    attribute: "html",
    handle: (el, value, runtime) => {
      let lastContent = Symbol();
      return runtime.bind(el, value, (content) => {
        if (content !== lastContent) {
          lastContent = content;
          const html = content === void 0 || content === null ? "" : String(content);
          teardownSubtree(el, false);
          el.innerHTML = html;
          Array.from(el.children).forEach((child) => {
            if (child instanceof HTMLElement || child instanceof SVGElement) {
              runtime.processElement(child, true);
            }
          });
        }
      });
    }
  };
  var html_default = htmlModule;

  // ux/src/modules/attributes/if.ts
  var if_exports = {};
  __export(if_exports, {
    default: () => if_default
  });
  init_consts();
  var ifModule = {
    name: "if",
    attribute: "if",
    handle: (el, value, runtime) => {
      const parent = el.parentNode;
      if (!parent || parent instanceof DocumentFragment)
        return;
      const anchor = document.createComment(` if: ${value} `);
      parent.insertBefore(anchor, el);
      const isTemplate = el instanceof HTMLTemplateElement;
      const blueprint = isTemplate ? el.content : el;
      if (!isTemplate) {
        el.style.display = "none";
        el[IS_TEMPLATE_KEY] = true;
      }
      let currentNodes = [];
      let isMounted = false;
      const mount = () => {
        const clone = blueprint.cloneNode(true);
        if (clone instanceof Element) {
          clone.removeAttribute("data-if");
          delete clone[IS_TEMPLATE_KEY];
          if (clone instanceof HTMLElement || clone instanceof SVGElement) {
            clone.style.removeProperty("display");
          }
          currentNodes = [clone];
        } else {
          currentNodes = Array.from(clone.childNodes);
        }
        currentNodes.forEach((n) => {
          anchor.parentNode?.insertBefore(n, anchor);
          if (n instanceof Element)
            runtime.processElement(n);
        });
      };
      const cleanup = runtime.bind(el, value, (result) => {
        const condition = Boolean(result);
        if (condition) {
          if (!isMounted) {
            mount();
            isMounted = true;
          }
        } else {
          if (isMounted) {
            disposeNodes(currentNodes);
            currentNodes = [];
            isMounted = false;
          }
        }
      });
      return () => {
        cleanup?.();
        disposeNodes(currentNodes);
        currentNodes = [];
        if (anchor.parentNode)
          anchor.remove();
      };
    }
  };
  var if_default = ifModule;

  // ux/src/modules/attributes/import.ts
  var import_exports = {};
  __export(import_exports, {
    default: () => import_default
  });
  init_debug();
  async function readFromIDB(key) {
    const storeName = key.split("/")[0] || "files";
    const result = await getIndexedDBProxy()[storeName].get(key);
    if (!result)
      return null;
    if (typeof result === "string")
      return result;
    if (result.data && typeof result.data === "string")
      return result.data;
    if (result.data instanceof ArrayBuffer)
      return new TextDecoder().decode(result.data);
    return null;
  }
  function isVFSUri(str) {
    return /^(idb|fs|https?|wss?):\/\//.test(str);
  }
  async function resolveContent(uri) {
    if (isVFSUri(uri) && uri.startsWith("idb://")) {
      return readFromIDB(uri.replace(/^idb:\/\//, ""));
    }
    try {
      const result = await cacheEngine.fetchWithCache(uri, { storage: "local", responseType: "text" });
      return typeof result === "string" ? result : String(result);
    } catch {
      return null;
    }
  }
  function parseInlineAttrs(raw) {
    const attrs = {};
    const regex = /([a-z-]+)=["']([^"']+)["']/gi;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      attrs[match[1]] = match[2];
    }
    return attrs;
  }
  function applyAttributes(el, attrs) {
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === "content" || key === "innerText" || key === "textContent" || key === "href" || key === "src")
        return;
      if (value === true)
        el.setAttribute(key, "");
      else if (value === false)
        el.removeAttribute(key);
      else
        el.setAttribute(key, String(value));
    });
  }
  function injectExternalTag(tag, urlAttr, url, attrs, el, label, timeoutMs = 0) {
    return new Promise((resolve) => {
      if (document.querySelector(`${tag}[${urlAttr}="${url}"]`)) {
        resolve();
        return;
      }
      const timer = timeoutMs ? setTimeout(resolve, timeoutMs) : 0;
      const done = () => {
        if (timer)
          clearTimeout(timer);
        resolve();
      };
      const node = document.createElement(tag);
      applyAttributes(node, attrs);
      node.onload = done;
      node.onerror = () => {
        reportError(new Error(`Nexus Import: Failed to load ${label}`), el);
        done();
      };
      node[urlAttr] = url;
      (document.head || document.documentElement).appendChild(node);
    });
  }
  async function importLink(id, payload, cleanupFns4, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let attrs;
      if (typeof item === "string") {
        const parsed = parseInlineAttrs(item);
        attrs = parsed.href ? parsed : { href: item, rel: "stylesheet" };
      } else {
        attrs = { rel: "stylesheet", ...item };
      }
      const href = attrs.href;
      if (!href)
        return;
      if (href.startsWith("idb://")) {
        const cssText = await resolveContent(href);
        if (cssText) {
          const cleanup = await stylesheet.adoptRawCSS(cssText, `import-${id}-${href}`);
          cleanupFns4.push(cleanup);
          runtime.log(`Nexus Import [${id}]: CSS adopted (idb): ${href}`);
          return;
        }
      }
      await injectExternalTag("link", "href", href, attrs, el, href, 2500);
      runtime.log(`Nexus Import [${id}]: Link tag injected: ${href}`);
    });
    await Promise.all(tasks);
  }
  async function importAdopt(id, payload, cleanupFns4, runtime, _el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let href;
      if (typeof item === "string") {
        href = item;
      } else {
        href = item.href;
      }
      if (!href)
        return;
      const cssText = await resolveContent(href);
      if (!cssText)
        return;
      const cleanup = await stylesheet.adoptRawCSS(cssText, `import-adopt-${id}-${href}`);
      cleanupFns4.push(cleanup);
      runtime.log(`Nexus Import [${id}]: CSS adopted (constructable): ${href}`);
    });
    await Promise.all(tasks);
  }
  async function importScript(id, payload, cleanupFns4, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let attrs = typeof item === "string" ? { src: item } : item;
      if (typeof item === "string" && !attrs.src) {
        attrs = parseInlineAttrs(item);
        if (!attrs.src)
          attrs = { src: item };
      }
      const src = attrs.src;
      if (!src)
        return;
      let finalSrc = src;
      if (src.startsWith("idb://")) {
        const content = await resolveContent(src);
        if (content) {
          const blob = new Blob([content], { type: attrs.type || "text/javascript" });
          const url = URL.createObjectURL(blob);
          finalSrc = url;
          cleanupFns4.push(() => URL.revokeObjectURL(url));
        }
      }
      if (src.includes("tailwindcss/browser") && !document.querySelector("style[data-nexus-tailwind-bridge]")) {
        const tokens = discoverColorTokens();
        const bridge = buildTailwindThemeBridge(tokens);
        if (bridge) {
          const bridgeStyle = document.createElement("style");
          bridgeStyle.setAttribute("type", "text/tailwindcss");
          bridgeStyle.setAttribute("data-nexus-tailwind-bridge", "");
          bridgeStyle.textContent = bridge;
          document.head.appendChild(bridgeStyle);
          cleanupFns4.push(() => bridgeStyle.remove());
          runtime.log(`Nexus Import [${id}]: Tailwind theme bridge injected (${tokens.size} color tokens discovered)`);
        }
      }
      await injectExternalTag("script", "src", finalSrc, attrs, el, `script ${src}`);
      runtime.log(`Nexus Import [${id}]: Script injected: ${src}`);
    });
    await Promise.all(tasks);
  }
  async function importESModule(id, payload, cleanupFns4, runtime, el) {
    const globalWin = globalThis;
    const targetObj = {};
    const safeImport = async (url) => {
      try {
        return await import(
          /* @vite-ignore */
          url
        );
      } catch (err) {
        reportError(new Error(`Nexus Import [${id}]: Failed to import module ${url}: ${err}`), el);
        return null;
      }
    };
    try {
      if (Array.isArray(payload)) {
        const mods = await Promise.all(payload.map(safeImport));
        mods.forEach((m) => {
          if (m)
            Object.assign(targetObj, m);
        });
      } else if (typeof payload === "object" && payload !== null) {
        await Promise.all(Object.entries(payload).map(async ([key, url]) => {
          const mod = await safeImport(url);
          if (mod)
            targetObj[key] = mod[key] !== void 0 ? mod[key] : mod.default || mod;
        }));
      } else if (typeof payload === "string") {
        const mod = await safeImport(payload);
        if (mod)
          Object.assign(targetObj, mod);
      }
      globalWin[id] = Object.assign(globalWin[id] || {}, targetObj);
      cleanupFns4.push(() => {
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(`nexus:${id.toLowerCase()}-ready`, { detail: globalWin[id] }));
        if (id.toLowerCase() === "cm" || id.toLowerCase() === "codemirror") {
          window.dispatchEvent(new CustomEvent("nexus:cm-ready", { detail: globalWin[id] }));
        }
      }
      runtime.log(`Nexus Import [${id}]: ES module(s) imported into window.${id}`);
    } catch (err) {
      reportError(new Error(`Nexus Import [${id}]: Module import error: ${err}`), el);
    }
  }
  async function importStyle(id, payload, cleanupFns4, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      const attrs = typeof item === "string" ? { content: item } : item;
      const content = attrs.content || (typeof item === "string" ? item : "");
      if (!content && !attrs.href)
        return;
      if (attrs.href) {
        await importLink(id, attrs, cleanupFns4, runtime, el);
        return;
      }
      const cssText = isVFSUri(content) ? await resolveContent(content) : content;
      if (!cssText)
        return;
      const cleanup = await stylesheet.adoptCSS(cssText, `import-style-${id}`);
      cleanupFns4.push(cleanup);
      runtime.log(`Nexus Import [${id}]: Style adopted (ZCZS)`);
    });
    await Promise.all(tasks);
  }
  async function importPattern(id, uri, el, item, cleanupFns4, runtime) {
    const content = await resolveContent(uri);
    if (!content)
      throw new Error(`Pattern not found: ${uri}`);
    const target = item.target ? el.querySelector(item.target) || el : el;
    const position = item.position || "append";
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-import-pattern", id);
    wrapper.innerHTML = content;
    switch (position) {
      case "replace":
        teardownSubtree(target, false);
        target.innerHTML = "";
        target.appendChild(wrapper);
        break;
      case "prepend":
        target.insertBefore(wrapper, target.firstChild);
        break;
      case "append":
        target.appendChild(wrapper);
        break;
      case "before":
        target.parentElement?.insertBefore(wrapper, target);
        break;
      case "after":
        target.parentElement?.insertBefore(wrapper, target.nextSibling);
        break;
    }
    cleanupFns4.push(() => wrapper.remove());
    runtime.log(`Nexus Import [${id}]: Pattern loaded from ${uri}`);
  }
  async function importComponent(id, uri, cleanupFns4, runtime) {
    const content = await resolveContent(uri);
    if (!content)
      throw new Error(`Component template not found: ${uri}`);
    const parser = new DOMParser();
    const doc = parser.parseFromString(content, "text/html");
    const templates = doc.querySelectorAll("template[data-component-name]");
    if (templates.length > 0) {
      templates.forEach((template) => {
        const name = template.getAttribute("data-component-name");
        const templateEl = document.createElement("template");
        templateEl.id = `component-${name}`;
        templateEl.innerHTML = template.innerHTML;
        document.body.appendChild(templateEl);
        cleanupFns4.push(() => templateEl.remove());
        runtime.log(`Nexus Import [${id}]: Component "${name}" registered from ${uri}`);
      });
    } else {
      const templateEl = document.createElement("template");
      templateEl.id = `component-${id}`;
      templateEl.innerHTML = content;
      document.body.appendChild(templateEl);
      cleanupFns4.push(() => templateEl.remove());
      runtime.log(`Nexus Import [${id}]: Component registered from ${uri}`);
    }
  }
  var importModule = {
    name: "import",
    attribute: "import",
    handle: (el, expression, runtime) => {
      let activeCleanup = null;
      let hasLastConfig = false;
      let lastConfig = void 0;
      const cloneSnapshot = (v) => {
        if (Array.isArray(v))
          return v.map(cloneSnapshot);
        if (v && typeof v === "object") {
          const out = {};
          for (const [k, val] of Object.entries(v))
            out[k] = cloneSnapshot(val);
          return out;
        }
        return v;
      };
      const releaseGate = () => {
        el.classList.remove("nexus-loading");
        el.classList.add("nexus-ready");
        el.removeAttribute("data-nexus-loading");
        el.setAttribute("data-nexus-ready", "");
      };
      const stopEffect = runtime.effect(() => {
        const attrExpr = el.getAttribute("data-import") || expression;
        const config = runtime.evaluate(el, attrExpr);
        if (hasLastConfig && deepEqual(config, lastConfig)) {
          releaseGate();
          return;
        }
        hasLastConfig = true;
        lastConfig = cloneSnapshot(config);
        if (activeCleanup) {
          activeCleanup();
          activeCleanup = null;
        }
        const finalize = () => {
          releaseGate();
          runtime.log(`Nexus Import: Assets synchronized.`);
          markExternalStylesSettled();
        };
        el.classList.add("nexus-loading");
        el.setAttribute("data-nexus-loading", "");
        if (!config || typeof config !== "object") {
          finalize();
          return;
        }
        const ids = Object.keys(config);
        if (ids.length === 0) {
          finalize();
          return;
        }
        const iterationCleanupFns = [];
        activeCleanup = () => iterationCleanupFns.forEach((fn) => fn());
        const runImports = async () => {
          for (const id of ids) {
            const item = config[id];
            if (!item)
              continue;
            try {
              const itemTasks = [];
              if (item.link) {
                itemTasks.push(importLink(id, item.link, iterationCleanupFns, runtime, el));
              }
              if (item.adopt) {
                itemTasks.push(importAdopt(id, item.adopt, iterationCleanupFns, runtime, el));
              }
              if (item.module) {
                itemTasks.push(importESModule(id, item.module, iterationCleanupFns, runtime, el));
              }
              if (item.script) {
                itemTasks.push(importScript(id, item.script, iterationCleanupFns, runtime, el).catch(() => {
                }));
              }
              const stylePayload = item.style || item.theme;
              if (stylePayload) {
                itemTasks.push(importStyle(id, stylePayload, iterationCleanupFns, runtime, el));
              }
              if (item.pattern)
                itemTasks.push(importPattern(id, item.pattern, el, item, iterationCleanupFns, runtime));
              if (item.component)
                itemTasks.push(importComponent(id, item.component, iterationCleanupFns, runtime));
              await Promise.all(itemTasks);
            } catch (e) {
              reportError(new Error(`Nexus Import [${id}]: Error ${e}`), el);
            }
          }
        };
        runImports().then(finalize).catch(() => finalize());
      });
      return () => {
        runtime.stop(stopEffect);
        if (activeCleanup)
          activeCleanup();
      };
    }
  };
  var import_default = importModule;

  // ux/src/modules/attributes/markdown.ts
  var markdown_exports = {};
  __export(markdown_exports, {
    default: () => markdown_default,
    ensureMarkdownStyles: () => ensureMarkdownStyles,
    parseMarkdown: () => parseMarkdown
  });
  var MARKDOWN_BASE_CSS = `[data-markdown]{--p:var(--color-primary,#3b82f6);--b12:color-mix(in srgb,currentColor 12%,transparent);--b8:color-mix(in srgb,currentColor 8%,transparent);--b6:color-mix(in srgb,currentColor 6%,transparent);line-height:1.65;color:inherit;word-break:break-word;& h1,& .nexus-h1{font-size:2rem;font-weight:800;margin:2rem 0 1rem;letter-spacing:-.025em;border-bottom:1px solid var(--b12);padding-bottom:.5rem}& h2,& .nexus-h2{font-size:1.5rem;font-weight:700;margin:1.75rem 0 .75rem;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent);padding-bottom:.375rem}& h3,& .nexus-h3{font-size:1.25rem;font-weight:700;margin:1.5rem 0 .625rem}& h4,& .nexus-h4{font-size:1.1rem;font-weight:600;margin:1.25rem 0 .5rem}& h5,& .nexus-h5{font-size:1rem;font-weight:600;margin:1rem 0 .375rem}& h6,& .nexus-h6{font-size:.875rem;font-weight:600;margin:.75rem 0 .25rem;text-transform:uppercase;letter-spacing:.05em;opacity:.7}& .nexus-heading{display:flex;align-items:center;&:hover .nexus-anchor-link{opacity:.45}}& .nexus-anchor-link{opacity:0;margin-left:.5rem;text-decoration:none;color:var(--p);font-family:ui-monospace,monospace;font-size:.875rem;transition:opacity .15s;&:hover{opacity:1!important}}& p,& .nexus-p{margin-bottom:.75rem;line-height:1.65;font-size:.875rem}& a.nexus-link,& a:not([class]){color:var(--p);text-decoration:underline;text-underline-offset:3px;font-weight:500;transition:color .15s}& code.nexus-inline-code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:.875em;padding:.15em .35em;border-radius:.25rem;background:var(--b8);border:1px solid var(--b12);color:var(--p)}& .nexus-code-block{position:relative;margin:1rem 0;border-radius:.75rem;overflow:hidden;border:1px solid var(--b12);background:color-mix(in srgb,currentColor 5%,transparent)}& .nexus-code-header{display:flex;align-items:center;justify-content:space-between;padding:.375rem 1rem;font-family:ui-monospace,monospace;font-size:.75rem;background:var(--b8);border-bottom:1px solid var(--b8);opacity:.8}& .nexus-code-lang{font-weight:600;text-transform:uppercase;letter-spacing:.05em}& .nexus-copy-btn{display:inline-flex;align-items:center;gap:.25rem;background:0 0;border:1px solid color-mix(in srgb,currentColor 15%,transparent);border-radius:.25rem;padding:.2rem .5rem;font-size:.75rem;font-family:inherit;color:inherit;cursor:pointer;transition:background .15s,border-color .15s;&:hover{background:color-mix(in srgb,currentColor 10%,transparent)}}& .nexus-code-pre{margin:0;padding:1rem;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:.875rem;line-height:1.6}& .nexus-blockquote{border-left:4px solid var(--p);background:color-mix(in srgb,var(--p) 6%,transparent);padding:.625rem 1rem;margin:1rem 0;font-style:italic;border-radius:0 .5rem .5rem 0;opacity:.95}& .nexus-alert{display:flex;align-items:flex-start;gap:.75rem;margin:1rem 0;padding:.875rem 1rem;border-radius:.75rem;border:1px solid;box-shadow:0 1px 2px rgba(0,0,0,.05)}& .nexus-alert-icon{font-size:1.5rem;flex-shrink:0;margin-top:.125rem}& .nexus-alert-body{flex:1;min-width:0;font-size:.875rem}& .nexus-alert-title{font-weight:700;margin-bottom:.125rem}& .nexus-alert-content{line-height:1.6;opacity:.9}& .nexus-alert-note{--a:var(--color-info,#0284c7);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-info-content,inherit)}& .nexus-alert-tip{--a:var(--color-success,#16a34a);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-success-content,inherit)}& .nexus-alert-important{--a:var(--color-secondary,#9333ea);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-secondary-content,inherit)}& .nexus-alert-warning{--a:var(--color-warning,#d97706);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-warning-content,inherit)}& .nexus-alert-caution{--a:var(--color-error,#dc2626);background:color-mix(in srgb,var(--a) 10%,transparent);border-color:color-mix(in srgb,var(--a) 30%,transparent);color:var(--color-error-content,inherit)}& .nexus-table-wrapper{overflow-x:auto;margin:1rem 0;border-radius:.75rem;border:1px solid var(--b12)}& .nexus-table{width:100%;border-collapse:collapse;text-align:left;font-size:.875rem;& thead tr{background:var(--b6);border-bottom:1px solid var(--b12)}& th{padding:.625rem 1rem;font-weight:600;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em}& td{padding:.5rem 1rem;border-bottom:1px solid var(--b6)}& tbody tr:hover{background:color-mix(in srgb,currentColor 4%,transparent)}}& .nexus-align-left{text-align:left}& .nexus-align-center{text-align:center}& .nexus-align-right{text-align:right}& ul.nexus-list-ul,& ol.nexus-list-ol{margin:.75rem 0;padding-left:1.5rem}& li.nexus-list-item,& li.nexus-list-item-ordered{margin-bottom:.25rem;font-size:.875rem;line-height:1.6}& ul.nexus-task-list{list-style:none;padding-left:0;margin:.75rem 0}& .nexus-task-item{display:flex;align-items:flex-start;gap:.625rem;padding:.25rem 0;font-size:.875rem}& .nexus-checkbox{margin-top:.2rem;accent-color:var(--p)}& .nexus-task-done{text-decoration:line-through;opacity:.6}& hr.nexus-divider,& .nexus-divider{border:none;border-top:1px solid var(--b12);margin:1.5rem 0}& .nexus-img{max-width:100%;height:auto;border-radius:.75rem;margin:1rem 0;border:1px solid var(--b12)}}`;
  var markdownSheetRef = { sheet: null };
  function ensureMarkdownStyles(root) {
    ensureAdoptedStylesheet(MARKDOWN_BASE_CSS, markdownSheetRef, root);
  }
  var ALERT_CONFIGS = {
    NOTE: ["nexus-alert-note", "material-symbols-light:info-outline", "Note"],
    TIP: ["nexus-alert-tip", "material-symbols-light:lightbulb-outline", "Tip"],
    IMPORTANT: ["nexus-alert-important", "material-symbols-light:priority-high", "Important"],
    WARNING: ["nexus-alert-warning", "material-symbols-light:warning-outline", "Warning"],
    CAUTION: ["nexus-alert-caution", "material-symbols-light:dangerous-outline", "Caution"]
  };
  var escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  var sanitizeMarkdownUrl = (rawUrl) => {
    const trimmed = rawUrl.trim();
    const normalized = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
    if (normalized.startsWith("javascript:") || normalized.startsWith("vbscript:") || normalized.startsWith("data:text/html")) {
      return "#";
    }
    return trimmed.replace(/"/g, "&quot;");
  };
  function slugify(text) {
    return text.toLowerCase().replace(/<[^>]*>/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  }
  function parseMarkdown(md) {
    let html = (md || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const inlineCodes = [];
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gim, (_match, rawLang, code) => {
      const id = `%%NEXUS_CODE_BLOCK_${codeBlocks.length}%%`;
      const lang = (rawLang || "text").trim();
      const escaped = escapeHtml(code);
      codeBlocks.push(
        `<div class="nexus-code-block"><div class="nexus-code-header"><span class="nexus-code-lang">${lang}</span><button type="button" class="nexus-copy-btn" data-on-click="navigator.clipboard?.writeText($el.closest('.nexus-code-block')?.querySelector('code')?.textContent || '').then(() => { const s = $el.querySelector('span'); if (s) { s.textContent = 'Copied!'; setTimeout(() => s.textContent = 'Copy', 1500); } })"><svg width="14" height="14" style="display:inline-block; vertical-align: middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg> <span>Copy</span></button></div><pre data-ignore class="nexus-code-pre"><code data-ignore class="language-${lang}">${escaped}</code></pre></div>`
      );
      return id;
    });
    html = html.replace(/`([^`]+)`/g, (_m, code) => {
      const id = `%%NEXUS_INLINE_CODE_${inlineCodes.length}%%`;
      inlineCodes.push(`<code data-ignore class="nexus-inline-code">${escapeHtml(code)}</code>`);
      return id;
    });
    html = html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/([^\n>])>/g, "$1&gt;");
    html = html.replace(/(?:^>[^\n]*(?:\n>[^\n]*)*)/gm, (block) => {
      const lines = block.split("\n").map((l) => l.replace(/^>\s?/, ""));
      const alertMatch = lines[0].trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
      if (alertMatch) {
        const type = alertMatch[1].toUpperCase();
        const content = lines.slice(1).join("\n").trim();
        const [cls, icon, title] = ALERT_CONFIGS[type] || ALERT_CONFIGS.NOTE;
        return `<div class="nexus-alert ${cls}"><iconify-icon icon="${icon}" class="nexus-alert-icon"></iconify-icon><div class="nexus-alert-body"><div class="nexus-alert-title">${title}</div><div class="nexus-alert-content">${content}</div></div></div>`;
      }
      return `<blockquote class="nexus-blockquote">${lines.join("\n").trim()}</blockquote>`;
    });
    html = html.replace(/(?:^|\n)(\|[^\n]+\|\r?\n\|[ \t\-:|]+\|\r?\n(?:\|[^\n]+\|\r?\n?)+)/g, (_fullMatch, tableBlock) => {
      const rows = tableBlock.trim().split("\n").map((r) => r.trim());
      if (rows.length < 2)
        return tableBlock;
      const parseCells = (row) => row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = parseCells(rows[0]);
      const alignments = parseCells(rows[1]).map(
        (d) => d.startsWith(":") && d.endsWith(":") ? "center" : d.endsWith(":") ? "right" : "left"
      );
      const thead = `<thead><tr>${headers.map((h, i) => `<th class="nexus-align-${alignments[i]}">${h}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows.slice(2).map((row) => `<tr>${parseCells(row).map((c, i) => `<td class="nexus-align-${alignments[i]}">${c || ""}</td>`).join("")}</tr>`).join("")}</tbody>`;
      return `

<div class="nexus-table-wrapper"><table class="nexus-table">${thead}${tbody}</table></div>

`;
    });
    html = html.replace(/^(#{1,6})\s+(.*$)/gm, (_m, hashes, title) => {
      const level = hashes.length;
      const cleanTitle = title.trim();
      const slug = slugify(cleanTitle);
      return `

<h${level} id="${slug}" class="nexus-heading nexus-h${level}"><span>${cleanTitle}</span><a href="#${slug}" class="nexus-anchor-link" aria-label="Permalink to ${cleanTitle}">#</a></h${level}>

`;
    });
    html = html.replace(/^(?:---|[*]{3}|_{3})\s*$/gm, '\n\n<hr class="nexus-divider" />\n\n');
    html = html.replace(/^\s*-\s+\[([ xX])\]\s+(.*$)/gm, (_m, check, text) => {
      const isChecked = check.toLowerCase() === "x";
      return `<li class="nexus-task-item"><input type="checkbox" ${isChecked ? "checked" : ""} disabled class="nexus-checkbox" /><span class="${isChecked ? "nexus-task-done" : ""}">${text}</span></li>`;
    });
    html = html.replace(/^\s*[-*+]\s+(.*$)/gm, '<li class="nexus-list-item">$1</li>');
    html = html.replace(/^\s*(\d+)\.\s+(.*$)/gm, '<li class="nexus-list-item-ordered">$2</li>');
    html = html.replace(/(<li class="nexus-list-item">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ul class="nexus-list-ul">
${match}</ul>

`);
    html = html.replace(/(<li class="nexus-list-item-ordered">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ol class="nexus-list-ol">
${match}</ol>

`);
    html = html.replace(/(<li class="nexus-task-item">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ul class="nexus-task-list">
${match}</ul>

`);
    html = html.replace(/~~(.*?)~~/g, '<del class="nexus-del">$1</del>');
    html = html.replace(/\*\*\*(.*?)\*\*\*/g, "<strong><em>$1</em></strong>");
    html = html.replace(/(\*\*|__)(.*?)\1/g, "<strong>$2</strong>");
    html = html.replace(/\*(.*?)\*/g, "<em>$1</em>");
    html = html.replace(/(^|\s)_(.*?)_(\s|$)/g, "$1<em>$2</em>$3");
    html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => `<img src="${sanitizeMarkdownUrl(url)}" alt="${escapeHtml(alt)}" class="nexus-img" loading="lazy" />`);
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
      const safeUrl = sanitizeMarkdownUrl(url);
      const isExt = safeUrl.startsWith("http://") || safeUrl.startsWith("https://");
      return `<a href="${safeUrl}" class="nexus-link"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
    });
    html = html.replace(/(^|[^"'])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" class="nexus-link" target="_blank" rel="noopener noreferrer">$2</a>');
    html = html.split("\n\n").map((block) => {
      const trimmed = block.trim();
      if (!trimmed)
        return "";
      if (/^<(\/?(?:div|h[1-6]|ul|ol|li|table|blockquote|pre|p|hr)|%%NEXUS_CODE_BLOCK_)/i.test(trimmed)) {
        return trimmed;
      }
      return `<p class="nexus-p">${trimmed.replace(/\n/g, "<br />")}</p>`;
    }).filter(Boolean).join("\n\n");
    html = html.replace(/%%NEXUS_INLINE_CODE_(\d+)%%/g, (_match, idx) => inlineCodes[parseInt(idx, 10)]);
    html = html.replace(/%%NEXUS_CODE_BLOCK_(\d+)%%/g, (_match, idx) => codeBlocks[parseInt(idx, 10)]);
    return html;
  }
  var markdownModule = {
    name: "markdown",
    attribute: "markdown",
    handle: (el, value, runtime) => {
      ensureMarkdownStyles(el.getRootNode());
      const cleanupState = () => {
        delete el.__nexusMarkdownDone;
        delete el.__nexusRawSource;
      };
      if (!value && el.__nexusMarkdownDone)
        return cleanupState;
      if (!value)
        el.__nexusMarkdownDone = true;
      if (!el.__nexusRawSource) {
        el.__nexusRawSource = value ? null : el.textContent || el.innerText;
      }
      const initialSource = el.__nexusRawSource;
      const render = (content) => {
        const raw = value ? content : initialSource;
        const mdText = String(raw || "").trim();
        if (!el.classList.contains("nexus-markdown-body")) {
          el.classList.add("nexus-markdown-body");
        }
        const transpiled = parseMarkdown(mdText);
        if (el.innerHTML !== transpiled) {
          el.innerHTML = transpiled;
          el.querySelectorAll(".nexus-copy-btn").forEach((btn) => {
            if (btn instanceof HTMLElement)
              runtime.processElement(btn, true);
          });
        }
      };
      if (value) {
        const effectCleanup = runtime.bind(el, value, render);
        return () => {
          cleanupState();
          if (effectCleanup)
            effectCleanup();
        };
      }
      render();
      return cleanupState;
    }
  };
  var markdown_default = markdownModule;

  // ux/src/modules/attributes/mask.ts
  var mask_exports2 = {};
  __export(mask_exports2, {
    default: () => mask_default2,
    maskModule: () => maskModule
  });

  // ux/src/modules/sprites/mask.ts
  var mask_exports = {};
  __export(mask_exports, {
    default: () => mask_default,
    format: () => format,
    mask: () => mask,
    maskSpriteModule: () => maskSpriteModule
  });
  function stripDown(template, input) {
    const regexes = {
      "9": /[0-9]/,
      "a": /[a-zA-Z]/,
      "*": /[a-zA-Z0-9]/
    };
    let inputIdx = 0;
    let result = "";
    for (let i = 0; i < template.length && inputIdx < input.length; i++) {
      const char = template[i];
      const regex = regexes[char];
      if (regex) {
        while (inputIdx < input.length) {
          if (regex.test(input[inputIdx])) {
            result += input[inputIdx];
            inputIdx++;
            break;
          }
          inputIdx++;
        }
      } else {
        if (input[inputIdx] === char) {
          inputIdx++;
        }
      }
    }
    return result;
  }
  function buildUp(template, stripped) {
    if (!stripped)
      return "";
    let strippedIdx = 0;
    let result = "";
    for (let i = 0; i < template.length && strippedIdx < stripped.length; i++) {
      const char = template[i];
      if (["9", "a", "*"].includes(char)) {
        result += stripped[strippedIdx];
        strippedIdx++;
      } else {
        result += char;
      }
    }
    return result;
  }
  function format(value, template) {
    if (!value || !template)
      return value;
    const stripped = stripDown(template, value);
    return buildUp(template, stripped);
  }
  var mask = {
    format
  };
  var maskSpriteModule = {
    name: "mask",
    key: "$mask",
    sprites: () => mask
  };
  var mask_default = maskSpriteModule;

  // ux/src/modules/attributes/mask.ts
  var maskModule = {
    name: "mask",
    handle(el, value, runtime) {
      if (!(el instanceof HTMLInputElement)) {
        runtime.warn("data-mask only supported on <input> elements.", el);
        return;
      }
      let lastValue = el.value;
      let template = runtime.evaluate(el, value) || value;
      const onInput = () => {
        if (!template) {
          template = runtime.evaluate(el, value) || value;
        }
        if (!template)
          return;
        const cursor = el.selectionStart;
        const unformatted = el.value;
        if (lastValue.length > unformatted.length) {
          lastValue = unformatted;
          return;
        }
        const formatted = format(unformatted, template);
        el.value = formatted;
        lastValue = formatted;
        if (cursor !== null) {
          const newPos = format(unformatted.slice(0, cursor), template).length;
          el.setSelectionRange(newPos, newPos);
        }
      };
      el.addEventListener("input", onInput);
      onInput();
      return () => {
        el.removeEventListener("input", onInput);
      };
    }
  };
  var mask_default2 = maskModule;

  // ux/src/modules/attributes/on.ts
  var on_exports = {};
  __export(on_exports, {
    default: () => on_default
  });
  init_debug();
  var INTERACTIVE_EVENTS = /* @__PURE__ */ new Set([
    "click",
    "dblclick",
    "input",
    "change",
    "submit",
    "keydown",
    "keyup",
    "keypress",
    "pointerdown",
    "pointerup",
    "mousedown",
    "mouseup",
    "touchstart",
    "touchend"
  ]);
  var TARGET_MODIFIERS = /* @__PURE__ */ new Set(["window", "document", "outside"]);
  var OPTION_MODIFIERS = /* @__PURE__ */ new Set(["passive", "capture"]);
  var onModule = {
    name: "on",
    attribute: "on",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-on", runtime, el);
      if (!parsed || !parsed.argument)
        return;
      const eventName = parsed.argument;
      const modifiers = parsed.modifiers;
      try {
        const isInteractive = INTERACTIVE_EVENTS.has(eventName);
        let handler = (e) => {
          const detail = e.detail;
          const extras = {
            $evt: e,
            $detail: detail,
            $newValue: e.target?.value ?? e.target?.checked ?? detail
          };
          if (isInteractive) {
            return scheduler.runWithPriority("user-blocking", () => runtime.evaluate(el, value, extras));
          }
          return runtime.evaluate(el, value, extras);
        };
        let target = el;
        const options = {};
        modifiers.forEach((mod) => {
          const dotIdx = mod.indexOf(".");
          const dashIdx = mod.indexOf("-");
          let modName = mod;
          let fullArg = "";
          if (dotIdx !== -1) {
            modName = mod.slice(0, dotIdx);
            fullArg = mod.slice(dotIdx + 1);
          } else if (dashIdx !== -1) {
            modName = mod.slice(0, dashIdx);
            fullArg = mod.slice(dashIdx + 1);
          }
          if (TARGET_MODIFIERS.has(modName)) {
            if (modName === "window")
              target = window;
            if (modName === "document" || modName === "outside")
              target = document;
            if (modName !== "outside")
              return;
          }
          if (OPTION_MODIFIERS.has(modName)) {
            if (modName === "passive")
              options.passive = true;
            if (modName === "capture")
              options.capture = true;
            return;
          }
          const modifierModule = runtime.getModifier(modName);
          if (modifierModule) {
            const wrapped = modifierModule.handle(handler, el, fullArg, runtime);
            if (typeof wrapped === "function") {
              handler = wrapped;
            }
          }
        });
        target.addEventListener(eventName, handler, options);
        if (eventName === "load" && document.readyState !== "loading" || eventName === "DOMContentLoaded" && document.readyState !== "loading") {
          if (target === window || target === document || target === el) {
            try {
              handler(new Event(eventName));
            } catch {
            }
          }
        }
        return () => target.removeEventListener(eventName, handler, options);
      } catch (e) {
        initError("on", `Failed to attach listener ${eventName}: ${errMsg(e)}`, el, value);
      }
    }
  };
  var on_default = onModule;

  // ux/src/modules/attributes/preserve.ts
  var preserve_exports = {};
  __export(preserve_exports, {
    default: () => preserve_default
  });
  init_consts();
  var preserveModule = {
    name: "preserve",
    attribute: "preserve",
    handle: (el, _value, _runtime) => {
      el.setAttribute(DATA_PRESERVE_ATTR, "true");
      return () => {
      };
    }
  };
  var preserve_default = preserveModule;

  // ux/src/modules/attributes/pwa.ts
  var pwa_exports = {};
  __export(pwa_exports, {
    default: () => pwa_default
  });
  init_debug();
  var pwaModule = {
    name: "pwa",
    attribute: "pwa",
    handle: (el, expression, runtime) => {
      let config;
      try {
        config = runtime.evaluate(el, expression);
      } catch (e) {
        reportError(new Error(`PWA: Evaluation error: ${e}`), el);
        return;
      }
      if (!config)
        return;
      const pwaState = runtime.reactive({
        isOnline: navigator.onLine,
        isInstalled: false,
        updateAvailable: false,
        deferredPrompt: null,
        _waitingWorker: null,
        install: async () => {
          if (!pwaState.deferredPrompt) {
            runtime.log("PWA: No install prompt available yet.");
            return false;
          }
          pwaState.deferredPrompt.prompt();
          const { outcome } = await pwaState.deferredPrompt.userChoice;
          if (outcome === "accepted") {
            pwaState.deferredPrompt = null;
            return true;
          }
          return false;
        },
        update: () => {
          if (pwaState._waitingWorker) {
            pwaState._waitingWorker.postMessage({ type: "SKIP_WAITING" });
            window.location.reload();
          }
        }
      });
      runtime.setGlobalSignal("$pwa", pwaState);
      const cleanupFns4 = [];
      const updateOnlineStatus = () => {
        pwaState.isOnline = navigator.onLine;
      };
      globalThis.addEventListener("online", updateOnlineStatus);
      globalThis.addEventListener("offline", updateOnlineStatus);
      cleanupFns4.push(
        () => globalThis.removeEventListener("online", updateOnlineStatus),
        () => globalThis.removeEventListener("offline", updateOnlineStatus)
      );
      if (config.sw && "serviceWorker" in navigator) {
        navigator.serviceWorker.register(config.sw).then((reg) => {
          runtime.log(`PWA: ServiceWorker registered for scope: ${reg.scope}`);
          if (reg.waiting) {
            pwaState.updateAvailable = true;
            pwaState._waitingWorker = reg.waiting;
          }
          reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            if (installingWorker) {
              installingWorker.onstatechange = () => {
                if (installingWorker.state === "installed" && navigator.serviceWorker.controller) {
                  pwaState.updateAvailable = true;
                  pwaState._waitingWorker = installingWorker;
                }
              };
            }
          };
        }).catch((err) => reportError(new Error(`PWA: ServiceWorker registration failed: ${err}`), el));
        let refreshing = false;
        const onControllerChange = () => {
          if (!refreshing) {
            refreshing = true;
            window.location.reload();
          }
        };
        navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
        cleanupFns4.push(() => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange));
      }
      const ensureHeadTag = (tag, key, keyVal, valAttr, val) => {
        let node = document.querySelector(`${tag}[${key}="${keyVal}"]`);
        if (!node) {
          node = document.createElement(tag);
          node.setAttribute(key, keyVal);
          document.head.appendChild(node);
        }
        node.setAttribute(valAttr, val);
      };
      if (config.themeColor)
        ensureHeadTag("meta", "name", "theme-color", "content", config.themeColor);
      if (config.manifest)
        ensureHeadTag("link", "rel", "manifest", "href", config.manifest);
      if (config.icon)
        ensureHeadTag("link", "rel", "apple-touch-icon", "href", config.icon);
      const onBeforeInstall = (e) => {
        e.preventDefault();
        pwaState.deferredPrompt = e;
      };
      globalThis.addEventListener("beforeinstallprompt", onBeforeInstall);
      cleanupFns4.push(() => globalThis.removeEventListener("beforeinstallprompt", onBeforeInstall));
      const onAppInstalled = () => {
        pwaState.isInstalled = true;
        pwaState.deferredPrompt = null;
      };
      globalThis.addEventListener("appinstalled", onAppInstalled);
      cleanupFns4.push(() => globalThis.removeEventListener("appinstalled", onAppInstalled));
      return () => cleanupFns4.forEach((fn) => fn());
    }
  };
  var pwa_default = pwaModule;

  // ux/src/modules/attributes/raf.ts
  var raf_exports = {};
  __export(raf_exports, {
    default: () => raf_default
  });
  init_debug();
  var rafModule = {
    name: "raf",
    attribute: "on-raf",
    handle: (el, expression, runtime) => {
      let frame;
      let lastTime = performance.now();
      const extras = { $time: 0, $delta: 0 };
      const loop = (time) => {
        const delta = time - lastTime;
        lastTime = time;
        extras.$time = time;
        extras.$delta = delta;
        try {
          runtime.evaluate(el, expression, extras);
        } catch (e) {
          reportError(new Error(`RAF error: ${e}`), el);
          return;
        }
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frame);
    }
  };
  var raf_default = rafModule;

  // ux/src/modules/attributes/route.ts
  var route_exports = {};
  __export(route_exports, {
    default: () => route_default,
    routeAttributeModule: () => routeAttributeModule
  });
  init_debug();
  var routeAttributeModule = {
    name: "route-attribute",
    attribute: "route",
    // maps to data-route
    handle: (el, routePath, runtime, parsed) => {
      try {
        if (parsed?.argument)
          return;
        const registerOrQueue = (record) => {
          const router = runtime.globalSignals()["router"];
          if (router && router.addRoute) {
            router.addRoute(record);
          } else {
            const pending = runtime._pendingDeclaredRoutes || [];
            pending.push(record);
            runtime._pendingDeclaredRoutes = pending;
          }
        };
        let jsonConfig = null;
        if (routePath && routePath.trim().startsWith("{")) {
          try {
            const evaluated = runtime.evaluate(el, routePath);
            if (evaluated && typeof evaluated === "object") {
              jsonConfig = evaluated;
            }
          } catch {
          }
        }
        if (jsonConfig && Array.isArray(jsonConfig.routes)) {
          const addedRecords = [];
          jsonConfig.routes.forEach((item) => {
            const path = item.route || item.path || "/";
            const component2 = item.path || item.component;
            const isProtected = item.protected === true || item.protected === "yes" || item.shadow === true || item.internal === true;
            const record = {
              path,
              element: el,
              name: item.name,
              component: component2,
              redirect: item.redirect,
              layout: item.layout,
              meta: item.meta || {},
              internal: isProtected,
              source: "declared"
            };
            registerOrQueue(record);
            addedRecords.push(record);
          });
          return () => {
            const router = runtime.globalSignals()["router"];
            if (router && router.removeRoute) {
              addedRecords.forEach((r) => router.removeRoute(r));
            }
          };
        }
        const name = el.getAttribute("data-route-name") || void 0;
        const redirect = el.getAttribute("data-route-redirect") || void 0;
        const layout = el.getAttribute("data-route-layout") || void 0;
        const component = el.getAttribute("data-component") || void 0;
        const metaStr = el.getAttribute("data-route-meta");
        const beforeEnterExpr = el.getAttribute("data-route-before-enter");
        const afterEnterExpr = el.getAttribute("data-route-after-enter");
        const beforeLeaveExpr = el.getAttribute("data-route-before-leave");
        const afterLeaveExpr = el.getAttribute("data-route-after-leave");
        const handlerExpr = el.getAttribute("data-route-handler");
        const shadowAttr = el.getAttribute("data-route-shadow") || el.getAttribute("data-route-protected");
        const internal = el.hasAttribute("data-route-shadow") || el.hasAttribute("data-route-protected") || shadowAttr === "" || shadowAttr === "true" || shadowAttr === "shadow" || shadowAttr === "yes";
        let meta = {};
        if (metaStr) {
          try {
            meta = runtime.evaluate(el, metaStr);
          } catch (e) {
            reportError(new Error(`Invalid data-route-meta: ${e}`), el);
          }
        }
        const readSignal = (dotted) => {
          const parts = String(dotted).split(".");
          let cur = runtime.globalSignals();
          for (const p of parts) {
            if (cur && typeof cur === "object" && p in cur) {
              cur = cur[p];
            } else {
              return void 0;
            }
          }
          return cur;
        };
        const makeHook = (expr) => expr ? (to, from) => runtime.evaluate(el, expr, {
          $to: to,
          $from: from,
          ctx: { to, from, signals: { value: readSignal } }
        }) : void 0;
        const routeRecord = {
          path: routePath,
          element: el,
          name,
          redirect,
          layout,
          component,
          meta,
          internal,
          source: "declared",
          beforeEnter: makeHook(beforeEnterExpr),
          afterEnter: makeHook(afterEnterExpr),
          beforeLeave: makeHook(beforeLeaveExpr),
          afterLeave: makeHook(afterLeaveExpr),
          handler: makeHook(handlerExpr)
        };
        registerOrQueue(routeRecord);
        return () => {
          const router = runtime.globalSignals()["router"];
          if (router && router.removeRoute) {
            router.removeRoute(routeRecord);
          }
        };
      } catch (e) {
        reportError(toError(e), el);
      }
    }
  };
  var route_default = routeAttributeModule;

  // ux/src/modules/attributes/router.ts
  var router_exports = {};
  __export(router_exports, {
    default: () => router_default,
    routerAttributeModule: () => routerAttributeModule
  });
  init_debug();
  init_consts();
  function pathToRegex(path) {
    const keys = [];
    let hasWildcard = false;
    let pattern = path.replace(/:([a-zA-Z0-9_]+)\?/g, (_, key) => {
      keys.push(key);
      return "(?:/([^/]+))?";
    }).replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
      keys.push(key);
      return "([^/]+)";
    });
    if (pattern.endsWith("*")) {
      hasWildcard = true;
      pattern = pattern.slice(0, -1) + "(.*)";
    } else {
      pattern = pattern.replace(/\*/g, ".*");
    }
    return { regex: new RegExp(`^${pattern}$`), keys, hasWildcard };
  }
  function fillPath(pattern, params) {
    let out = pattern.replace(/:([a-zA-Z0-9_]+)\??/g, (_, key) => params[key] != null ? String(params[key]) : "").replace(/\*$/, () => params.wildcard != null ? String(params.wildcard) : "");
    out = out.replace(/\/{2,}/g, "/");
    if (out.length > 1 && out.endsWith("/"))
      out = out.slice(0, -1);
    return out || "/";
  }
  function findRoute(path, routeList, matchMeta, params) {
    const exact = routeList.find((r) => !r.internal && r.path === path);
    if (exact)
      return exact;
    for (const route of routeList) {
      if (route.internal || !route.path)
        continue;
      const meta = matchMeta.get(route);
      if (!meta || !meta.keys.length && !meta.hasWildcard)
        continue;
      const m = path.match(meta.regex);
      if (m) {
        meta.keys.forEach((key, i) => {
          params[key] = m[i + 1] || "";
        });
        if (meta.hasWildcard)
          params.wildcard = m[meta.keys.length + 1] || "";
        return route;
      }
    }
    return null;
  }
  function autoDetectBasePath() {
    const baseEl = document.querySelector("base[href]");
    if (baseEl && baseEl.href) {
      try {
        const u = new URL(baseEl.href, globalThis.location.href);
        const p = u.pathname;
        return p.endsWith("/") ? p : p + "/";
      } catch {
      }
    }
    const pathname = globalThis.location.pathname;
    const lastSlash = pathname.lastIndexOf("/");
    const lastSeg = pathname.substring(lastSlash + 1);
    if (lastSeg.includes(".")) {
      return pathname.substring(0, lastSlash + 1);
    }
    return "/";
  }
  var routerAttributeModule = {
    name: "router-attribute",
    attribute: "router",
    handle: (el, initConfig, runtime) => {
      try {
        runtime.debug("Initializing data-router on", el);
        const appBase = globalThis.location.href;
        let cfg = {};
        if (initConfig && initConfig.trim()) {
          try {
            const evaluated = runtime.evaluate(el, initConfig);
            if (evaluated && typeof evaluated === "object") {
              cfg = evaluated;
            }
          } catch {
          }
        }
        const mode = cfg.mode === "static" || cfg.mode === "hybrid" ? cfg.mode : "signal";
        const defaultPath = typeof cfg.default === "string" && cfg.default ? cfg.default : null;
        const initialFile = globalThis.location.pathname.split("/").pop() || "";
        const manualBase = document.documentElement.getAttribute("data-router.base-path");
        const basePath = manualBase !== null && manualBase !== "" ? manualBase.endsWith("/") ? manualBase : manualBase + "/" : autoDetectBasePath();
        const pagesDir = typeof cfg.pagesDir === "string" && cfg.pagesDir ? cfg.pagesDir.replace(/\/+$/, "") : "_pages";
        const resolvePagesPath = (ref2, fallback) => {
          const raw = ref2 && ref2.trim() ? ref2.trim() : fallback;
          if (raw.startsWith("/") || raw.startsWith("http"))
            return raw;
          return `/${pagesDir}/${raw.replace(/^\/+/, "")}`;
        };
        const errorPage = resolvePagesPath(cfg.error, "error.html");
        const routerConfig = {
          mode,
          default: defaultPath,
          basePath,
          manifest: typeof cfg.manifest === "string" && cfg.manifest ? cfg.manifest : void 0,
          dynamic: cfg.dynamic === true,
          shadow: cfg.shadow ?? void 0,
          pagesDir,
          error: errorPage
        };
        const stripBase = (pathname) => {
          let p = pathname;
          if (basePath !== "/" && p.startsWith(basePath)) {
            p = p.substring(basePath.length - 1);
          }
          if (!p.startsWith("/"))
            p = "/" + p;
          return p;
        };
        const applyBase = (path) => {
          if (basePath === "/" || basePath === "")
            return path;
          if (path.startsWith("/"))
            return basePath + path.substring(1);
          return basePath + path;
        };
        const globToRegex = (glob) => {
          let pattern = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "::globstar::").replace(/\*/g, "[^/]*").replace(/::globstar::/g, ".*");
          return new RegExp(`^${pattern}$`);
        };
        const shadowMatch = (path) => {
          const shadows = state.config.shadow;
          if (!shadows)
            return false;
          const globs = Array.isArray(shadows) ? shadows : [shadows];
          return globs.some((g) => globToRegex(g).test(path));
        };
        let cachedManifestUrl = null;
        let cachedManifestList = null;
        const loadManifestEntries = async (manifestUrl) => {
          if (!manifestUrl)
            return [];
          const resolvedManifestUrl = applyBase(manifestUrl);
          if (cachedManifestList && cachedManifestUrl === resolvedManifestUrl) {
            return cachedManifestList;
          }
          try {
            let raw;
            if (runtime.fetch) {
              raw = await runtime.fetch.request(resolvedManifestUrl, { responseType: "text" }, el);
            } else {
              const res = await fetch(resolvedManifestUrl);
              if (!res.ok)
                return [];
              raw = await res.text();
            }
            const parsed = JSON.parse(raw);
            const list = Array.isArray(parsed) ? parsed : parsed.routes ?? [];
            cachedManifestUrl = resolvedManifestUrl;
            cachedManifestList = list;
            return list;
          } catch (e) {
            reportError(new Error(`router: failed to load manifest "${manifestUrl}": ${e}`), el);
            return [];
          }
        };
        const upsertRouteRecord = (rec, entries) => {
          if (rec.path && !rec.matcher) {
            const meta = pathToRegex(rec.path);
            Object.assign(rec, meta);
            rec.matcher = meta.regex;
          }
          if (entries)
            entries.push(rec);
          const existing = routeList.find((r) => rec.name && r.name === rec.name || rec.path && r.path === rec.path);
          const targetRec = existing || rec;
          if (!existing) {
            routeList.push(rec);
          }
          if (rec.matcher && !matchMeta.has(targetRec)) {
            matchMeta.set(targetRec, {
              regex: rec.matcher,
              keys: rec.keys || [],
              hasWildcard: rec.hasWildcard || false
            });
          }
        };
        const buildManifest = async () => {
          const entries = routeList.slice();
          const list = await loadManifestEntries(state.config.manifest);
          for (const entry of list) {
            if (!entry || typeof entry !== "object")
              continue;
            const routePath = entry.route !== void 0 ? entry.route : entry.path || "";
            const compPath = entry.path || entry.component || "";
            const id = entry.id || entry.name || "";
            const isInternal = entry.internal === true || !routePath || shadowMatch(routePath) || shadowMatch(compPath);
            upsertRouteRecord({
              path: routePath,
              element: document.documentElement,
              name: id,
              redirect: entry.redirect,
              layout: entry.layout,
              component: compPath,
              category: entry.category,
              keywords: entry.keywords,
              meta: {
                title: entry.title,
                icon: entry.icon,
                order: entry.order,
                category: entry.category,
                keywords: entry.keywords,
                ...entry.meta || {}
              },
              internal: isInternal,
              source: "manifest"
            }, entries);
          }
          state.manifest = entries.filter((r) => !r.internal).slice();
          state.routes = entries.slice();
        };
        const routeList = [];
        const matchMeta = /* @__PURE__ */ new WeakMap();
        if (Array.isArray(cfg.routes)) {
          for (const r of cfg.routes) {
            if (r && (r.route || r.path)) {
              upsertRouteRecord({
                path: r.route || r.path || "/",
                element: el,
                name: r.id || r.name,
                redirect: r.redirect,
                layout: r.layout,
                component: r.path || r.component,
                meta: r.meta,
                source: "declared"
              });
            }
          }
        }
        const initialRoutes = routeList.map((r) => ({
          id: r.name || r.path,
          name: r.name,
          route: r.path,
          path: r.component || r.path,
          meta: r.meta || {},
          layout: r.layout
        }));
        let state;
        const resolveStaticComponent = (path) => {
          const clean = path.replace(/^\/+/, "");
          if (clean.startsWith("_internal/") || clean.startsWith("_pages/")) {
            const withExt2 = clean.endsWith(".html") || clean.endsWith(".md") ? clean : clean + ".html";
            return applyBase("/" + withExt2);
          }
          const dir = (routerConfig.pagesDir || pagesDir || "_pages").replace(/^\/+|\/+$/g, "");
          const defaultIndex = routerConfig.index || cfg.index || "home.html";
          if (path === "/" || path === "") {
            return applyBase(`/${dir}/${defaultIndex}`);
          }
          const allRoutes = state && state.routes ? state.routes : routeList;
          const matchedRec = allRoutes.find((r) => r.path === path || r.path === "/" + clean);
          if (matchedRec?.component) {
            return applyBase(matchedRec.component);
          }
          if (state && state.pages) {
            const matchedPage = state.pages.find((p) => p.href === path || p.href === "/" + clean);
            if (matchedPage?.path) {
              return applyBase(matchedPage.path);
            }
          }
          if (clean.startsWith("docs/")) {
            const withExt2 = clean.endsWith(".md") ? clean : clean + ".md";
            return applyBase(`/${dir}/${withExt2}`);
          }
          const withExt = clean.endsWith(".html") || clean.endsWith(".md") ? clean : clean + ".html";
          return applyBase(`/${dir}/${withExt}`);
        };
        const buildInfo = (route, path, params, query, hash) => ({
          path,
          params,
          query,
          hash,
          name: route?.name,
          meta: route?.meta,
          component: route?.component,
          layout: route?.layout
        });
        const initialPath = stripBase(globalThis.location.pathname) || "/";
        const initialMatched = routeList.find((r) => r.path === initialPath);
        const hasPendingManifest = Boolean(routerConfig.manifest || cfg.manifest);
        const initialSource = initialMatched?.component || (hasPendingManifest && initialPath !== "/" ? "" : resolveStaticComponent(initialPath));
        const syncTabState = (tabId, source, route, meta) => {
          const curPageTab = state.pageTabs?.find((t) => t && t.id === tabId);
          if (curPageTab) {
            if (source && curPageTab.source !== source) {
              curPageTab.source = source;
              curPageTab.isLoading = true;
              if (curPageTab.linkedContent)
                curPageTab.linkedContent.isLoading = true;
            }
            if (route && curPageTab.route !== route)
              curPageTab.route = route;
            if (meta && Object.keys(meta).length > 0) {
              curPageTab.meta = { ...curPageTab.meta || {}, ...meta };
            }
            state.pageTabs = [...state.pageTabs];
          }
          if (meta && (meta.title !== void 0 || meta.icon !== void 0)) {
            state.tabMeta[tabId] = {
              ...state.tabMeta[tabId] || {},
              ...meta.title !== void 0 ? { title: meta.title } : {},
              ...meta.icon !== void 0 ? { icon: meta.icon } : {}
            };
          }
          const g = runtime.globalSignals ? runtime.globalSignals() : null;
          if (g && Array.isArray(g.tabs)) {
            const tab = g.tabs.find((t) => t && t.id === tabId);
            if (tab) {
              if (source && tab.source !== source)
                tab.source = source;
              if (route && tab.route !== route)
                tab.route = route;
              if (meta && Object.keys(meta).length > 0) {
                tab.meta = { ...tab.meta || {}, ...meta };
              }
            }
          }
        };
        const formatRouteTitle = (path, fallback) => {
          if (!path || path === "/")
            return "Home";
          return path.replace(/^\/+/, "").replace(/\.html$/, "").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || (fallback || "Home");
        };
        const findPageDeep = (pages, predicate) => {
          for (const p of pages) {
            if (predicate(p))
              return p;
            if (p.children) {
              const ch = findPageDeep(p.children, predicate);
              if (ch)
                return ch;
            }
          }
          return null;
        };
        state = runtime.reactive({
          path: initialPath,
          params: {},
          query: {},
          hash: globalThis.location.hash,
          loading: false,
          error: null,
          errorCode: null,
          basePath,
          mode,
          route: initialSource,
          layout: initialMatched?.layout ?? null,
          outlet: initialSource,
          meta: initialMatched?.meta || {},
          name: initialMatched?.name ?? null,
          previous: null,
          scrollPosition: { x: 0, y: 0 },
          currentRoute: initialMatched || null,
          routes: initialRoutes,
          pages: [],
          async discoverPages() {
            const pDir = (state.config.pagesDir || pagesDir || "_pages").replace(/^\/+|\/+$/g, "");
            const manifestUrl = state.config.manifest || `/${pDir}/manifest.json`;
            const rawList = await loadManifestEntries(manifestUrl);
            const discovered = [];
            const compareByOrderAndTitle = (a, b) => {
              const aOrder = a.meta?.order;
              const bOrder = b.meta?.order;
              if (aOrder !== void 0 && bOrder !== void 0)
                return aOrder - bOrder;
              if (aOrder !== void 0)
                return -1;
              if (bOrder !== void 0)
                return 1;
              return (a.title || a.href).localeCompare(b.title || b.href);
            };
            const ensureStateRoute = (path, component, name, meta) => {
              if (path && !state.routes.find((r) => r.path === path)) {
                const rec = { path, component, name, meta };
                state.routes.push(rec);
                upsertRouteRecord(rec);
              }
            };
            if (rawList.length > 0) {
              for (const item of rawList) {
                const isObj = typeof item === "object" && item !== null;
                if (isObj && (item.internal === true || item.id === "admin" || item.id === "error")) {
                  continue;
                }
                const isSubmenu = isObj && (item.isSubmenu || item.path === "" || item.route === "");
                const fname = isObj ? item.path?.split("/").pop() || item.id || "" : item;
                const cleanName = isObj ? item.id || item.name || fname.replace(/\.(html|htm|md|markdown)$/i, "") : fname.replace(/\.(html|htm|md|markdown)$/i, "");
                const parent = isObj ? item.parent !== void 0 ? item.parent : item.meta?.parent !== void 0 ? item.meta.parent : cleanName === "home" ? null : "/" : cleanName === "home" ? null : "/";
                const defaultRoute = parent && parent !== "/" ? `${parent.replace(/\/+$/, "")}/${cleanName}` : cleanName === "home" ? "/" : `/${cleanName}`;
                const href = isSubmenu ? "" : isObj ? item.route !== void 0 ? item.route : defaultRoute : defaultRoute;
                const compPath = isSubmenu ? "" : isObj ? item.path || `/${pDir}/${fname}` : `/${pDir}/${fname}`;
                const title = isObj ? item.title || item.meta?.title || "" : "";
                const icon = isObj ? item.icon || item.meta?.icon || "" : "";
                const order = isObj ? item.order !== void 0 ? item.order : item.meta?.order : void 0;
                const category = isObj ? item.category !== void 0 ? item.category : item.meta?.category : void 0;
                const finalTitle = title || formatRouteTitle(href, cleanName);
                const finalIcon = icon || (parent ? void 0 : "material-symbols-light:article-outline");
                const children = [];
                if (isObj && Array.isArray(item.children)) {
                  for (const ch of item.children) {
                    const chObj = typeof ch === "object" && ch !== null;
                    const chName = chObj ? ch.id || ch.name || ch.title || "" : ch;
                    const chHref = chObj ? ch.route || `/${chName}` : `/${chName}`;
                    const chPath = chObj ? ch.path || `/${pDir}/${chName}.html` : `/${pDir}/${chName}.html`;
                    const chTitle = chObj ? ch.title || chName : chName;
                    const chParent = chObj ? ch.parent || href : href;
                    const chMeta = { title: chTitle, parent: chParent };
                    children.push({
                      id: chName,
                      href: chHref,
                      title: chTitle,
                      tabTitle: chTitle,
                      path: chPath,
                      parent: chParent,
                      meta: chMeta
                    });
                    ensureStateRoute(chHref, chPath, chName, chMeta);
                  }
                }
                const itemMeta = { title: finalTitle, icon: finalIcon, order, parent, category: category || void 0, isSubmenu, hidden: isObj && item.hidden === true };
                if (!(isObj && item.hidden === true)) {
                  discovered.push({
                    id: item.id || cleanName,
                    href,
                    title: finalTitle,
                    icon: finalIcon || "",
                    tabTitle: finalTitle,
                    tabIcon: finalIcon || "",
                    path: compPath,
                    parent,
                    category: category || void 0,
                    children: children.length > 0 ? children : void 0,
                    meta: itemMeta
                  });
                }
                ensureStateRoute(href, compPath, cleanName, itemMeta);
              }
              const rootPages = [];
              const attachChild = (nodes, item, targetParentRoute) => {
                const cleanTargetId = targetParentRoute.replace(/^\/+/, "");
                for (const node of nodes) {
                  const nodeId = node.id;
                  if (node.href && node.href === targetParentRoute || nodeId === targetParentRoute || nodeId === cleanTargetId) {
                    node.children = node.children || [];
                    if (!node.children.some((c) => c.href && item.href && c.href === item.href || c.id === item.id)) {
                      node.children.push(item);
                      node.children.sort(compareByOrderAndTitle);
                    }
                    return true;
                  }
                  if (node.children && attachChild(node.children, item, targetParentRoute)) {
                    return true;
                  }
                }
                return false;
              };
              for (const p of discovered) {
                if (!p.parent || p.parent === "/" || p.parent === "") {
                  rootPages.push(p);
                }
              }
              let unattached = discovered.filter((p) => p.parent && p.parent !== "/" && p.parent !== "");
              let maxPasses = 10;
              while (unattached.length > 0 && maxPasses-- > 0) {
                const remaining = [];
                for (const p of unattached) {
                  const parentRoute = p.parent.startsWith("/") ? p.parent : "/" + p.parent;
                  if (!attachChild(rootPages, p, parentRoute) && !attachChild(discovered, p, parentRoute)) {
                    remaining.push(p);
                  }
                }
                if (remaining.length === unattached.length) {
                  rootPages.push(...remaining);
                  break;
                }
                unattached = remaining;
              }
              rootPages.sort(compareByOrderAndTitle);
              discovered.length = 0;
              discovered.push(...rootPages);
            } else {
              const publicRoutes = routeList.filter((r) => {
                const p = r.path || "";
                const comp = r.component || "";
                if (p.startsWith("/_internal") || comp.startsWith("/_internal") || comp.startsWith("_internal/"))
                  return false;
                if (r.name === "error" || r.name === "admin" || r.protected)
                  return false;
                return true;
              });
              for (const r of publicRoutes) {
                const href = r.path || "/";
                const compPath = r.component || (href === "/" ? `/${pDir}/home.html` : `/${pDir}/${href.replace(/^\/+/, "")}.html`);
                const finalTitle = r.meta?.title || r.name || formatRouteTitle(href);
                const finalIcon = r.meta?.icon || "material-symbols-light:article-outline";
                discovered.push({
                  href,
                  title: finalTitle,
                  icon: finalIcon,
                  tabTitle: finalTitle,
                  tabIcon: finalIcon,
                  path: compPath,
                  parent: href === "/" ? null : "/",
                  meta: { title: finalTitle, icon: finalIcon, parent: href === "/" ? null : "/" }
                });
              }
            }
            state.pages = discovered;
            state.lineage = state.getLineage(state.route || state.path);
            const activeTab = state.pageTabs.find((t) => t.id === state.activePageTabId);
            if (activeTab && activeTab.route) {
              const resolvedPage = findPageDeep(state.pages, (p) => p.href === activeTab.route);
              if (resolvedPage && resolvedPage.path && activeTab.source !== resolvedPage.path) {
                activeTab.source = resolvedPage.path;
                if (resolvedPage.title && !activeTab.title)
                  activeTab.title = resolvedPage.title;
                if (resolvedPage.icon && !activeTab.icon)
                  activeTab.icon = resolvedPage.icon;
                state.pageTabs = [...state.pageTabs];
              }
            }
          },
          lineage: [],
          getLineage(targetHref) {
            const raw = targetHref || state.path || state.route || "/";
            const stripped = raw.startsWith("/_pages/") ? raw.slice(8).replace(/\.html$/, "") : raw;
            const currentHref = stripped === "home" || stripped === "/home" || stripped === "" ? "/" : stripped.startsWith("/") ? stripped : `/${stripped}`;
            const chain = [];
            const visited = /* @__PURE__ */ new Set();
            let curr = currentHref;
            while (curr && !visited.has(curr)) {
              visited.add(curr);
              let found = findPageDeep(state.pages, (p) => p.href === curr || p.path === curr);
              if (!found) {
                found = state.routes.find((r) => r.path === curr);
              }
              if (!found && curr === state.route) {
                found = state.activePageTab;
              }
              const title = found?.tabTitle || found?.title || found?.meta?.title || formatRouteTitle(curr);
              const icon = found?.tabIcon || found?.icon || found?.meta?.icon || (curr === "/" ? "material-symbols-light:home-outline" : void 0);
              const parent = found?.parent !== void 0 ? found.parent : found?.meta?.parent !== void 0 ? found.meta.parent : curr === "/" ? null : "/";
              chain.unshift({ title, href: curr, icon });
              if (!parent || curr === "/" || parent === curr) {
                break;
              }
              curr = parent;
            }
            if (chain.length > 0 && chain[0].href !== "/") {
              const homePage = state.pages.find((p) => p.href === "/");
              chain.unshift({
                title: homePage?.title || "Home",
                href: "/",
                icon: homePage?.icon || "material-symbols-light:home-outline"
              });
            }
            return chain.length > 0 ? chain : [{ title: "Home", href: "/", icon: "material-symbols-light:home-outline" }];
          },
          setPageMeta(meta) {
            if (state.activePageTab) {
              state.activePageTab.meta = { ...state.activePageTab.meta, ...meta };
              if (meta.title)
                state.activePageTab.tabTitle = meta.title;
              if (meta.icon)
                state.activePageTab.tabIcon = meta.icon;
            }
            state.lineage = state.getLineage(state.path);
          },
          // Declarative strategy snapshot + resolved manifest.
          config: routerConfig,
          manifest: [],
          // --- First-Class Page Tab Workspaces ---
          pageTabs: [
            {
              id: "tab-0",
              source: initialSource,
              route: initialPath,
              meta: initialMatched?.meta || {},
              isLoading: true
            }
          ],
          activePageTabId: "tab-0",
          pinnedPageTabs: [],
          tabSeq: 0,
          get activePageTab() {
            return this.pageTabs?.find((t) => t && t.id === this.activePageTabId) || null;
          },
          createPageTab(source, route) {
            if (!source && !route)
              return;
            const rawSource = (source || "").trim();
            const rawRoute = (route !== void 0 ? route : "").trim();
            const candidatePath = rawRoute || (!rawSource.endsWith(".html") && !rawSource.endsWith(".md") && !rawSource.startsWith("_components/") ? rawSource : "");
            const matched = candidatePath ? routeList.find((r) => r.path === candidatePath || r.path === stripBase(candidatePath)) || null : rawSource ? routeList.find((r) => r.path === rawSource || r.component === rawSource || r.path === stripBase(rawSource)) || null : null;
            let resolvedSource = rawSource, resolvedRoute = rawRoute, resolvedMeta = {};
            if (matched) {
              resolvedSource = matched.component || resolvedSource || resolveStaticComponent(matched.path);
              resolvedRoute = matched.path;
              resolvedMeta = matched.meta || {};
            } else if (rawSource.startsWith("_components/")) {
              resolvedMeta = rawRoute ? routeList.find((r) => r.path === rawRoute)?.meta || {} : { title: "New Tab" };
            } else {
              resolvedSource = rawSource || state.config.newPageTab || "_components/tab-new.html";
              resolvedRoute = rawRoute || (resolvedSource.startsWith("_components/") ? "" : resolvedSource);
            }
            const id = "tab-" + ++state.tabSeq;
            state.tabPaths[id] = resolvedSource.startsWith("_components/") ? "custom-component" : resolvedRoute || resolvedSource;
            if (resolvedMeta.title || resolvedMeta.icon)
              state.tabMeta[id] = { title: resolvedMeta.title, icon: resolvedMeta.icon };
            state.pageTabs = [...state.pageTabs, { id, source: resolvedSource, route: resolvedRoute, meta: resolvedMeta, isLoading: true }];
            state.activePageTabId = id;
            state.setActiveTab(id);
          },
          switchPageTab(id) {
            state.activePageTabId = id;
            state.setActiveTab(id);
            const tab = state.pageTabs.find((t) => t.id === id);
            if (tab && tab.route && typeof globalThis.history !== "undefined") {
              globalThis.history.replaceState({ pageTabId: id, tabId: id }, "", tab.route);
            }
          },
          closePageTab(id) {
            const wasActive = state.activePageTabId === id;
            state.pageTabs = state.pageTabs.filter((t) => t.id !== id);
            state.pinnedPageTabs = state.pinnedPageTabs.filter((p) => p !== id);
            if (wasActive && state.pageTabs.length > 0) {
              state.switchPageTab(state.pageTabs[0].id);
            }
          },
          duplicatePageTab(id) {
            const srcTab = state.pageTabs.find((t) => t.id === id);
            if (!srcTab)
              return;
            const newId = "tab-" + ++state.tabSeq;
            const { source, route = "" } = srcTab;
            state.tabPaths[newId] = source.startsWith("_components/") ? "custom-component" : state.tabPaths[id] || route;
            state.pageTabs = [...state.pageTabs, { id: newId, source, route, meta: { ...srcTab.meta || {} }, isLoading: true }];
            state.activePageTabId = newId;
            state.setActiveTab(newId);
          },
          pinPageTab(id) {
            if (state.pinnedPageTabs.includes(id)) {
              state.pinnedPageTabs = state.pinnedPageTabs.filter((p) => p !== id);
            } else {
              state.pinnedPageTabs = [...state.pinnedPageTabs, id];
            }
          },
          // Per-tab history bookkeeping (native history is the single store).
          activeTabId: null,
          tabPaths: {},
          tabMeta: {},
          navigate(url, opts) {
            if (url.startsWith("http") || url.startsWith("//")) {
              globalThis.location.href = url;
              return;
            }
            const target = applyBase(url);
            const tabId = opts?.tabId || state.activePageTabId || getActiveTabId() || state.activeTabId || null;
            const cleanPath = stripBase(target);
            const cleanPathname = (cleanPath.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
            const matched = findRoute(cleanPathname, routeList, matchMeta, {}) || routeList.find((r) => r.path === cleanPathname || r.path === cleanPath || r.path === url) || state.routes?.find((r) => r.path === cleanPathname || r.path === cleanPath);
            const isShadow = matched?.internal || shadowMatch(cleanPathname);
            if (tabId) {
              state.tabPaths[tabId] = cleanPathname;
              const resolvedSource = matched?.component || resolveStaticComponent(cleanPathname);
              syncTabState(tabId, resolvedSource, cleanPathname, {
                ...matched?.meta || {},
                ...opts?.title !== void 0 ? { title: opts.title } : {},
                ...opts?.icon !== void 0 ? { icon: opts.icon } : {}
              });
            }
            if (isShadow) {
              updateRoute(target);
              return;
            }
            if ("navigation" in globalThis) {
              globalThis.navigation.navigate(target, {
                history: opts?.replace ? "replace" : "push",
                state: { tabId, scrollY: globalThis.scrollY, title: opts?.title, icon: opts?.icon }
              });
            } else {
              const histState = { tabId, scrollY: globalThis.scrollY, title: opts?.title, icon: opts?.icon };
              if (opts?.replace)
                globalThis.history.replaceState(histState, "", target);
              else
                globalThis.history.pushState(histState, "", target);
              updateRoute(target);
            }
          },
          // Back/forward for a tab. Drives the native history; the popstate /
          // navigation handler resolves which tab the destination belongs to and
          // switches the active tab if it lands on another tab's entry.
          back(_opts) {
            if ("navigation" in globalThis)
              globalThis.navigation.back();
            else
              globalThis.history.back();
          },
          forward(_opts) {
            if ("navigation" in globalThis)
              globalThis.navigation.forward();
            else
              globalThis.history.forward();
          },
          canBack(_tabId) {
            if ("navigation" in globalThis) {
              const nav = globalThis.navigation;
              return nav && typeof nav.canGoBack === "function" ? nav.canGoBack : true;
            }
            return globalThis.history.length > 1;
          },
          canForward(_tabId) {
            if ("navigation" in globalThis) {
              const nav = globalThis.navigation;
              return nav && typeof nav.canGoForward === "function" ? nav.canGoForward : true;
            }
            return globalThis.history.length > 1;
          },
          navigateByName(name, params = {}, query, opts) {
            const route = routeList.find((r) => r.name === name);
            if (!route) {
              reportError(new Error(`navigateByName: no route named "${name}"`), el);
              return;
            }
            let target = fillPath(route.path, params);
            if (query && Object.keys(query).length) {
              target += "?" + state.buildQuery(query);
            }
            state.navigate(target, opts);
          },
          isActive(path, exact = false) {
            const current = state.path;
            if (exact)
              return current === path;
            if (path === "/")
              return current === "/";
            return current === path || current.startsWith(path + "/");
          },
          buildQuery(obj) {
            const usp = new URLSearchParams();
            for (const [k, v] of Object.entries(obj)) {
              if (v != null)
                usp.append(k, String(v));
            }
            return usp.toString();
          },
          addRoute(route) {
            runtime.debug("addRoute called with path:", route.path);
            upsertRouteRecord(route);
            state.routes = routeList.slice();
            queueMicrotask(() => {
              buildManifest();
              updateRoute(globalThis.location.href);
            });
          },
          removeRoute(route) {
            const idx = routeList.indexOf(route);
            if (idx > -1)
              routeList.splice(idx, 1);
            matchMeta.delete(route);
            state.routes = routeList.slice();
            queueMicrotask(() => buildManifest());
          },
          // Intuitive navigate: resolve an ID/name via the manifest or route registry.
          go(target, opts) {
            if (!target)
              return;
            const named = routeList.find((r) => r.name === target || r.path === target) || (Array.isArray(state.routes) ? state.routes.find((r) => r.name === target || r.id === target || r.path === target) : null);
            if (!named) {
              reportError(new Error(`router.go: no route with id "${target}"`), el);
              return;
            }
            if (named.internal || !named.path || named.path === "") {
              const _activeId = opts?.tabId ?? getActiveTabId() ?? state.activePageTabId ?? state.activeTabId ?? null;
              if (_activeId) {
                const comp = named.component || named.path;
                const title = named.meta?.title || named.name;
                const icon = named.meta?.icon;
                syncTabState(_activeId, comp, null, {
                  ...title ? { title } : {},
                  ...icon ? { icon } : {}
                });
              }
              return;
            }
            state.navigate(named.path || named.route, opts);
          },
          // Match a path (default: current) and return the RouteInfo the router
          // would use — without navigating. Useful for guards/preview UI.
          match(path) {
            const p = path ? stripBase(path) : state.path;
            const params = {};
            const matched = findRoute(p, routeList, matchMeta, params);
            if (matched) {
              return buildInfo(matched, p, params, state.query, state.hash);
            }
            if (mode === "static" || mode === "hybrid") {
              return buildInfo(null, p, {}, state.query, state.hash);
            }
            return null;
          },
          // Render the active tab's stored path through the outlet. Tab switching
          // uses a direct synchronous state commit — it skips ALL lifecycle hooks
          // (beforeLeave, beforeEnter, handler, afterEnter) to avoid cascading
          // re-renders and clobbering.
          renderActiveTab() {
            const id = getActiveTabId();
            if (!id)
              return;
            let path = state.tabPaths[id];
            if (!path) {
              path = stripBase(globalThis.location.pathname) || "/";
              state.tabPaths[id] = path;
            }
            if (path === "custom-component") {
              state.route = null;
              state.layout = null;
              publishOutlet(null);
              const url = globalThis.location.pathname + globalThis.location.search + globalThis.location.hash;
              suppressNavIntercept = true;
              globalThis.history.replaceState({ tabId: id, scrollY: globalThis.scrollY }, "", url);
              suppressNavIntercept = false;
              return;
            }
            const fakeUrl = new URL(applyBase(path), globalThis.location.origin);
            const switchPath = path;
            const query = {};
            fakeUrl.searchParams.forEach((val, key) => query[key] = val);
            const params = {};
            let matched = findRoute(switchPath, routeList, matchMeta, params);
            let staticComponent = null;
            if (!matched && (mode === "static" || mode === "hybrid")) {
              staticComponent = resolveStaticComponent(switchPath);
            }
            state.path = switchPath;
            state.hash = fakeUrl.hash;
            state.query = query;
            state.params = params;
            state.currentRoute = matched;
            state.meta = matched?.meta ?? {};
            state.name = matched?.name ?? null;
            state.route = matched?.component ?? staticComponent ?? null;
            state.layout = matched?.layout ?? null;
            publishOutlet(state.layout ?? state.route);
            state.error = null;
            commitVisibility(matched);
            if (!matched?.internal && !shadowMatch(switchPath)) {
              const target = applyBase(switchPath);
              const meta = state.tabMeta[id] || {};
              suppressNavIntercept = true;
              globalThis.history.replaceState(
                { tabId: id, scrollY: globalThis.scrollY, title: meta.title, icon: meta.icon },
                "",
                target
              );
              suppressNavIntercept = false;
            }
          },
          // Switch the active tab (also updates the layout's global signal so the
          // tab bar + panels react).
          setActiveTab(id) {
            setActiveTabId(id);
            state.renderActiveTab();
          },
          // Surface a server/HTTP error and render the generic `error` page.
          // A numeric/string code (500/502/503/504…) is published to
          // `#router.errorCode` so a single error page can present the right
          // message. Omit or pass null to clear the error and resume routing.
          setError(code) {
            if (code === void 0 || code === null || code === "") {
              state.error = null;
              state.errorCode = null;
              return;
            }
            state.errorCode = String(code);
            const onErr = globalThis.location.pathname === applyBase("/error");
            if (!onErr) {
              state.navigate("/error", { replace: true });
            }
          },
          // Map an href / name / component URL to its component file URL and
          // fire a (de-duplicated, sticky-cached) fetch so the panel swap is
          // instant on arrival. Driven by the predictive engine for hover-intent
          // pre-warming, and at boot for the known route surface.
          prewarm(ref2) {
            if (!ref2)
              return;
            let url = null;
            if (ref2.startsWith("_") || ref2.startsWith("/_")) {
              url = applyBase(ref2.replace(/^\/+/, ""));
            } else {
              const named = routeList.find((r) => r.name === ref2);
              if (named?.component) {
                url = applyBase(named.component.replace(/^\/+/, ""));
              } else {
                try {
                  const resolved = resolveStaticComponent(stripBase(ref2));
                  const maps = routeList.some(
                    (r) => r.component && r.component.endsWith(resolved.replace(/^\/+/, ""))
                  );
                  if (maps)
                    url = resolved;
                } catch {
                }
              }
            }
            if (!url)
              return;
            try {
              runtime.fetch.request(url, { responseType: "text" }, el);
            } catch {
            }
          }
        });
        const routerSignalName = cfg.signal || "router";
        runtime.setGlobalSignal(routerSignalName, state);
        const pendingRoutes = runtime._pendingDeclaredRoutes;
        if (pendingRoutes && pendingRoutes.length > 0) {
          pendingRoutes.forEach((rec) => state.addRoute(rec));
          runtime._pendingDeclaredRoutes = [];
        }
        const globals = runtime.globalSignals();
        const getActiveTabId = () => typeof globals.activePageTabId === "string" && globals.activePageTabId || typeof globals.activeTabId === "string" && globals.activeTabId || null;
        const setActiveTabId = (id) => {
          runtime.setGlobalSignal("activePageTabId", id);
          runtime.setGlobalSignal("activeTabId", id);
        };
        let tabSwitching = false;
        const stopTabWatch = runtime.watch(
          () => globals.activePageTabId || globals.activeTabId,
          () => {
            if (tabSwitching)
              return;
            try {
              state.renderActiveTab();
            } catch (_e) {
            }
          }
        );
        let suppressNavIntercept = false;
        let previousInfo = null;
        let navToken = 0;
        const runHook = async (hook, to, from) => {
          if (!hook)
            return {};
          try {
            const result = await Promise.resolve(hook(to, from));
            if (result === false)
              return { abort: true };
            if (typeof result === "string")
              return { redirect: result };
            return {};
          } catch (e) {
            state.error = { type: "hook_error", error: e };
            reportError(toError(e), el);
            return { abort: true };
          }
        };
        const shownDisplay = /* @__PURE__ */ new WeakMap();
        const commitVisibility = (matched) => {
          routeList.forEach((r) => {
            if (!r.element || r.element === document.documentElement || r.element === document.body) {
              return;
            }
            if (!shownDisplay.has(r.element)) {
              const inline = r.element.style.display;
              shownDisplay.set(r.element, inline === "none" ? "" : inline);
            }
            const showable = r === matched && !r.component;
            runtime.reconcileStyle(r.element, { display: showable ? shownDisplay.get(r.element) || "" : "none" });
          });
        };
        const restoreScroll = (hash) => {
          const savedScrollY = globalThis.history.state?.scrollY;
          if (savedScrollY !== void 0 && savedScrollY !== null) {
            globalThis.scrollTo(0, savedScrollY);
          } else if (hash) {
            const targetEl = document.getElementById(hash.substring(1));
            if (targetEl)
              targetEl.scrollIntoView();
            else
              globalThis.scrollTo(0, 0);
          } else {
            globalThis.scrollTo(0, 0);
          }
          state.scrollPosition = { x: globalThis.scrollX, y: globalThis.scrollY };
        };
        const publishOutlet = (url) => {
          state.outlet = url;
        };
        const updateRoute = async (fullPath) => {
          const token = ++navToken;
          const url = new URL(fullPath, globalThis.location.origin);
          let path = stripBase(url.pathname);
          if (url.hash && url.hash.startsWith("#/")) {
            path = url.hash.substring(1);
          } else if (!url.hash && initialFile && initialFile !== "404.html" && // Only collapse when the served document is an actual HTML file
          // (e.g. /router.html). A clean route like /profile must NOT be
          // collapsed to "/", or deep links lose their path.
          /\.html?$/i.test(initialFile) && path === "/" + initialFile) {
            path = "/";
          }
          if (defaultPath && path === "/" && defaultPath !== "/") {
            state.navigate(defaultPath, { replace: true });
            return;
          }
          const query = {};
          url.searchParams.forEach((val, key) => query[key] = val);
          const params = {};
          let matched = findRoute(path, routeList, matchMeta, params);
          if (matched) {
            runtime.debug(`Matched route: ${matched.path} via path ${path}`);
          }
          const errorPage2 = state.config.error ?? resolvePagesPath(void 0, "error.html");
          const cleanErrorPath = "/error";
          let staticComponent = null;
          if (!matched && (mode === "static" || mode === "hybrid")) {
            staticComponent = resolveStaticComponent(path);
            if (staticComponent) {
              matched = {
                path,
                component: staticComponent,
                name: path.replace(/^\/+/, "").replace(/[-_]/g, " "),
                meta: {},
                source: "dynamic"
              };
            }
          }
          if (matched && matched.internal && path !== "/") {
            const isDirectAddressBarNav = !suppressNavIntercept && typeof globalThis.location !== "undefined" && stripBase(globalThis.location.pathname) === matched.path;
            if (isDirectAddressBarNav) {
              state.errorCode = "404";
              staticComponent = errorPage2;
              if (typeof globalThis.history !== "undefined") {
                try {
                  globalThis.history.replaceState(null, "", applyBase(cleanErrorPath));
                } catch {
                }
              }
            }
          }
          if (matched && matched.redirect) {
            state.navigate(matched.redirect, { replace: true });
            return;
          }
          if (!matched) {
            matched = routeList.find((r) => r.path === cleanErrorPath) || {
              path: cleanErrorPath,
              name: "error",
              component: errorPage2,
              meta: { title: "Error", icon: "material-symbols-light:error-outline" },
              source: "declared"
            };
            state.errorCode = "404";
            path = cleanErrorPath;
            if (typeof globalThis.history !== "undefined") {
              try {
                globalThis.history.replaceState(null, "", applyBase(cleanErrorPath));
              } catch {
              }
            }
          }
          const toInfo = buildInfo(matched, path, params, query, url.hash);
          const fromRoute = state.currentRoute;
          const fromInfo = previousInfo;
          const prevPath = state.path;
          if (path !== cleanErrorPath && url.pathname !== applyBase(cleanErrorPath)) {
            state.error = null;
            state.errorCode = null;
          }
          state.loading = true;
          const runGuard = async (hook) => {
            if (!hook)
              return true;
            const r = await runHook(hook, toInfo, fromInfo);
            if (token !== navToken || r.abort) {
              state.loading = false;
              return false;
            }
            if (r.redirect) {
              state.loading = false;
              state.navigate(r.redirect, { replace: true });
              return false;
            }
            return true;
          };
          if (!await runGuard(fromRoute?.beforeLeave))
            return;
          if (matched && (!await runGuard(matched.beforeEnter) || !await runGuard(matched.handler)))
            return;
          if (token !== navToken) {
            state.loading = false;
            return;
          }
          const outgoingPrevious = fromRoute ? { path: prevPath, meta: fromRoute.meta } : previousInfo ? { path: previousInfo.path, meta: previousInfo.meta } : null;
          state.path = path;
          state.hash = url.hash;
          state.query = query;
          state.params = params;
          state.currentRoute = matched;
          state.meta = matched?.meta ?? {};
          state.name = matched?.name ?? null;
          state.previous = outgoingPrevious;
          state.route = matched?.component ?? null;
          state.layout = matched?.layout ?? null;
          state.lineage = state.getLineage(path);
          publishOutlet(state.layout ?? state.route);
          const _at = state.activePageTabId || getActiveTabId();
          if (_at) {
            const isCustomComp = state.tabPaths[_at] === "custom-component";
            if (!isCustomComp) {
              state.tabPaths[_at] = path;
              const resolvedSource = matched?.component ?? null;
              if (resolvedSource) {
                syncTabState(_at, resolvedSource, path, matched?.meta);
              }
            }
          }
          if (matched || staticComponent) {
            commitVisibility(matched);
            state.error = null;
            state.errorCode = null;
            state.loading = false;
            restoreScroll(url.hash);
            if (path && path !== "/index.html" && path !== errorPage2 && !path.startsWith("/_internal/")) {
              const recent = globals.recent || [];
              const curTab = state.pageTabs.find((t) => t.id === _at);
              const routeTitle = curTab?.meta?.title || curTab?.linkedContent?.meta?.title || matched?.meta?.title || path.replace(/^\//, "").replace(/-/g, " ");
              const routeIcon = curTab?.meta?.icon || curTab?.linkedContent?.meta?.icon || matched?.meta?.icon || "material-symbols-light:article-outline";
              const entry = { path, title: routeTitle, icon: routeIcon };
              const next = [entry, ...recent.filter((r) => r.path !== path && r.path !== "/index.html")].slice(0, 5);
              runtime.setGlobalSignal("recent", next);
            }
            if (matched) {
              queueMicrotask(async () => {
                await runHook(matched.afterEnter, toInfo, fromInfo);
                if (fromRoute && fromRoute !== matched) {
                  await runHook(fromRoute.afterLeave, toInfo, fromInfo);
                }
              });
            }
            previousInfo = toInfo;
          } else {
            state.loading = false;
            const onErrorPage = path === cleanErrorPath || url.pathname === applyBase(cleanErrorPath);
            if (onErrorPage) {
              staticComponent = errorPage2;
              commitVisibility(null);
              state.route = staticComponent;
              publishOutlet(staticComponent);
            }
          }
        };
        const syncTabFromHistoryState = (st) => {
          const tab = st && (typeof st.pageTabId === "string" ? st.pageTabId : typeof st.tabId === "string" ? st.tabId : null);
          if (tab && tab !== state.activePageTabId)
            state.switchPageTab(tab);
          if (tab && st && (st.title !== void 0 || st.icon !== void 0)) {
            syncTabState(tab, null, null, { title: st.title, icon: st.icon });
          }
        };
        const onNavigate = (e) => {
          if (suppressNavIntercept)
            return;
          if (!e.canIntercept || e.hashChange || e.downloadRequest !== null)
            return;
          const url = new URL(e.destination.url);
          if (url.origin !== globalThis.location.origin)
            return;
          syncTabFromHistoryState(e.destination?.state);
          e.intercept({
            async handler() {
              await updateRoute(url.href);
            }
          });
        };
        if ("navigation" in globalThis) {
          globalThis.navigation.addEventListener("navigate", onNavigate);
        }
        const onPopState = (event) => {
          const st = event?.detail && event.detail.state !== void 0 ? event.detail.state : event && event.state;
          syncTabFromHistoryState(st);
          updateRoute(globalThis.location.href);
        };
        const popStateEvent = `${CUSTOM_EVENT_PREFIX}popstate`;
        document.addEventListener(popStateEvent, onPopState);
        queueMicrotask(async () => {
          await buildManifest();
          await state.discoverPages();
          updateRoute(globalThis.location.href);
        });
        const stopRecentEffect = runtime.effect(() => {
          const activeTab = state.activePageTab;
          if (!activeTab || !activeTab.route || activeTab.route.startsWith("/_internal"))
            return;
          const meta = activeTab.meta || activeTab.linkedContent?.meta;
          const title = meta?.title;
          const icon = meta?.icon;
          if (title || icon) {
            runtime.untrack(() => {
              const globals2 = runtime.globalSignals ? runtime.globalSignals() : {};
              const recent = globals2.recent || [];
              const idx = recent.findIndex((r) => r.path === activeTab.route);
              if (idx >= 0 && (recent[idx].title !== title || recent[idx].icon !== icon)) {
                const updated = [...recent];
                updated[idx] = {
                  ...updated[idx],
                  title: title || updated[idx].title,
                  icon: icon || updated[idx].icon || "material-symbols-light:article-outline"
                };
                runtime.setGlobalSignal("recent", updated);
              }
            });
          }
        });
        const stopTitleEffect = runtime.effect(() => {
          const activeTab = state.activePageTab;
          if (!activeTab || typeof document === "undefined")
            return;
          const meta = activeTab.meta || activeTab.linkedContent?.meta;
          const title = meta?.title || (activeTab.source?.includes("tab-new.html") ? "New Tab" : "") || (activeTab.route && activeTab.route !== "/" ? activeTab.route.replace(/^\//, "").replace(/-/g, " ") : "") || "Nexus-UX";
          if (title && document.title !== title) {
            document.title = title;
          }
        });
        return () => {
          stopTabWatch?.();
          runtime.stop(stopRecentEffect);
          runtime.stop(stopTitleEffect);
          if ("navigation" in globalThis) {
            globalThis.navigation.removeEventListener("navigate", onNavigate);
          }
          document.removeEventListener(popStateEvent, onPopState);
        };
      } catch (e) {
        reportError(toError(e), el);
      }
    }
  };
  var router_default = routerAttributeModule;

  // ux/src/modules/attributes/scrollbar.ts
  var scrollbar_exports = {};
  __export(scrollbar_exports, {
    OverlayScrollbarInstance: () => OverlayScrollbarInstance,
    attachOverlayScrollbar: () => attachOverlayScrollbar,
    buildScrollbarCSS: () => buildScrollbarCSS,
    default: () => scrollbar_default,
    ensureOverlayInstance: () => ensureOverlayInstance,
    ensureScrollbarStyles: () => ensureScrollbarStyles,
    isScrollContainer: () => isScrollContainer,
    scanScrollContainers: () => scanScrollContainers,
    syncAllOverlayScrollbars: () => syncAllOverlayScrollbars,
    triggerContainerMotion: () => triggerContainerMotion
  });
  init_consts();
  var globalConfig = {
    mode: "overlay",
    autohide: 800,
    thin: true,
    width: "0.625rem",
    height: "0.625rem",
    fade: "0.4s",
    fadeIn: "0.2s",
    fadeOut: "0.4s"
  };
  function buildScrollbarCSS(config) {
    const cfg = { ...globalConfig, ...config };
    const width = typeof cfg.width === "number" ? `${cfg.width * 0.25}rem` : cfg.width || "0.625rem";
    const height = typeof cfg.height === "number" ? `${cfg.height * 0.25}rem` : cfg.height || width;
    const fadeOut = typeof cfg.fadeOut === "number" ? `${cfg.fadeOut}ms` : cfg.fadeOut || cfg.fade || "0.4s";
    const fadeIn = typeof cfg.fadeIn === "number" ? `${cfg.fadeIn}ms` : cfg.fadeIn || "0.2s";
    const S = ':is([style*="overflow"],[data-scrollbar],.overflow-y-auto,.overflow-x-auto,.overflow-auto,.scrollbar-none,.scrollbar-overlay-active)';
    return `${S}{scrollbar-width:none!important}${S}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}${S}::-webkit-scrollbar-thumb{display:none!important;background:0 0!important}:root,:host,[data-scrollbar_global]{--scrollbar-width:${width};--scrollbar-height:${height};--scrollbar-thumb:color-mix(in srgb,currentColor 30%,transparent);--scrollbar-thumb-hover:color-mix(in srgb,currentColor 50%,transparent);--scrollbar-thumb-active:color-mix(in srgb,currentColor 70%,transparent);--scrollbar-track:transparent;--scrollbar-thumb-radius:9999px;--scrollbar-fade-in:${fadeIn};--scrollbar-fade-out:${fadeOut}}.scrollbar-track-v,.scrollbar-track-h{display:none;position:absolute;inset-block-end:0;inset-inline-end:0;overflow:visible;pointer-events:auto;z-index:50}.scrollbar-track-v{inset-block-start:0;width:var(--scrollbar-width,.625rem)}.scrollbar-track-h{inset-inline-start:0;height:var(--scrollbar-height,.625rem)}.scrollbar-thumb-v,.scrollbar-thumb-h{position:absolute;inset-block-start:0;inset-inline-start:0;background:var(--scrollbar-thumb);border-radius:var(--scrollbar-thumb-radius,9999px);opacity:0;pointer-events:auto;touch-action:none;cursor:grab;will-change:transform,opacity;transition:opacity var(--scrollbar-fade-out,.4s) cubic-bezier(.4,0,.2,1),background-color .2s ease-out}@media (pointer:coarse){.scrollbar-track-v,.scrollbar-track-h,.scrollbar-thumb-v,.scrollbar-thumb-h{pointer-events:none!important}}.scrollbar-thumb-v{width:100%;min-height:1.5rem}.scrollbar-thumb-h{height:100%;min-width:1.5rem}:is(.scrollbar-track-v,.scrollbar-track-h)[style*="display:none"]{display:none!important;pointer-events:none!important}:is(.is-scrolling,.scrollbar-overlay-active.scrollbar-no-autohide)>:is(.scrollbar-track-v,.scrollbar-track-h)>:is(.scrollbar-thumb-v,.scrollbar-thumb-h),:is(.is-scrolling,:not([style*="display:none"]):hover):is(.scrollbar-track-v,.scrollbar-track-h)>:is(.scrollbar-thumb-v,.scrollbar-thumb-h),:is(.scrollbar-thumb-v,.scrollbar-thumb-h).is-dragging{opacity:1!important;transition:opacity var(--scrollbar-fade-in,.2s) ease-out,background-color .2s ease-out!important}:is(.scrollbar-thumb-v,.scrollbar-thumb-h):hover{background:var(--scrollbar-thumb-hover)!important}:is(.scrollbar-thumb-v,.scrollbar-thumb-h).is-dragging{cursor:grabbing!important;background:var(--scrollbar-thumb-active)!important}`;
  }
  var scrollbarSheetRef = { sheet: null };
  function ensureScrollbarStyles(root, config) {
    const css = buildScrollbarCSS(config || globalConfig);
    if (scrollbarSheetRef.sheet && config) {
      scrollbarSheetRef.sheet.replaceSync(css);
    }
    ensureAdoptedStylesheet(css, scrollbarSheetRef, root);
  }
  var activeInstances = /* @__PURE__ */ new Set();
  var elementTimers = /* @__PURE__ */ new WeakMap();
  var getInst = (el) => el.__scrollbarInstance;
  var OverlayScrollbarInstance = class {
    el;
    host;
    trackV = null;
    thumbV = null;
    trackH = null;
    thumbH = null;
    rafId = null;
    scrollHandler = null;
    cleanups = [];
    constructor(el) {
      this.el = el;
      this.host = el.parentElement || document.body;
      activeInstances.add(this);
      this.init();
    }
    init() {
      if (this.host !== document.body && window.getComputedStyle(this.host).position === "static") {
        this.host.style.position = "relative";
      }
      this.el.classList.add("scrollbar-overlay-active");
      if (globalConfig.autohide === false) {
        this.el.classList.add("scrollbar-no-autohide");
      }
      this.el.__scrollbarInstance = this;
      this.trackV = document.createElement("div");
      this.trackV.className = "scrollbar-track-v";
      this.thumbV = document.createElement("div");
      this.thumbV.className = "scrollbar-thumb-v";
      this.trackV.appendChild(this.thumbV);
      this.host.appendChild(this.trackV);
      this.trackH = document.createElement("div");
      this.trackH.className = "scrollbar-track-h";
      this.thumbH = document.createElement("div");
      this.thumbH.className = "scrollbar-thumb-h";
      this.trackH.appendChild(this.thumbH);
      this.host.appendChild(this.trackH);
      this.bindEvents();
      this.update();
    }
    setScrolling(active) {
      if (active) {
        this.trackV?.classList.add("is-scrolling");
        this.trackH?.classList.add("is-scrolling");
      } else {
        this.trackV?.classList.remove("is-scrolling");
        this.trackH?.classList.remove("is-scrolling");
      }
    }
    hide() {
      if (this.trackV)
        this.trackV.style.display = "none";
      if (this.trackH)
        this.trackH.style.display = "none";
    }
    show() {
      this.update();
    }
    scheduleUpdate() {
      if (this.rafId !== null)
        return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.update();
      });
    }
    update() {
      if (!this.el.isConnected) {
        this.destroy();
        return;
      }
      const { clientHeight, scrollHeight, clientWidth, scrollWidth, scrollTop, scrollLeft } = this.el;
      if (this.el.getAttribute("data-scrollbar") === "none" || this.el.classList.contains("scrollbar-none") || clientHeight === 0 || this.el.style.display === "none") {
        this.hide();
        return;
      }
      const s = window.getComputedStyle(this.el);
      const isRTL = s.direction === "rtl";
      const updateAxis = (isV, track2, thumb) => {
        const ov = isV ? s.overflowY : s.overflowX;
        const client = isV ? clientHeight : clientWidth;
        const scroll = isV ? scrollHeight : scrollWidth;
        if ((ov === "auto" || ov === "scroll") && scroll - client > 1 && client > 0 && track2 && thumb) {
          if (track2.style.display !== "block")
            track2.style.display = "block";
          if (this.host !== this.el) {
            if (isV) {
              track2.style.top = `${this.el.offsetTop}px`;
              track2.style.height = `${this.el.clientHeight}px`;
              track2.style.bottom = "auto";
              if (isRTL) {
                track2.style.left = `${this.el.offsetLeft}px`;
                track2.style.right = "auto";
              } else {
                track2.style.right = `${Math.max(0, this.host.clientWidth - (this.el.offsetLeft + this.el.clientWidth))}px`;
                track2.style.left = "auto";
              }
            } else {
              track2.style.left = `${this.el.offsetLeft}px`;
              track2.style.width = `${this.el.clientWidth}px`;
              track2.style.right = "auto";
              track2.style.bottom = `${Math.max(0, this.host.clientHeight - (this.el.offsetTop + this.el.clientHeight))}px`;
              track2.style.top = "auto";
            }
          }
          const thumbSize = Math.max(24, client / scroll * client);
          const maxScroll = scroll - client;
          const pos = maxScroll > 0 ? (isV ? scrollTop : Math.abs(scrollLeft)) / maxScroll * (client - thumbSize) : 0;
          if (isV) {
            thumb.style.height = `${thumbSize}px`;
            thumb.style.transform = `translateY(${pos}px)`;
          } else {
            thumb.style.width = `${thumbSize}px`;
            thumb.style.transform = `translateX(${isRTL ? -pos : pos}px)`;
          }
        } else if (track2 && track2.style.display !== "none") {
          track2.style.display = "none";
        }
      };
      updateAxis(true, this.trackV, this.thumbV);
      updateAxis(false, this.trackH, this.thumbH);
    }
    bindEvents() {
      this.scrollHandler = () => {
        this.update();
        triggerContainerMotion(this.el);
      };
      this.el.addEventListener("scroll", this.scrollHandler, { passive: true });
      const bindAxis = (track2, thumb, isV) => {
        if (thumb) {
          let startScroll = 0;
          this.cleanups.push(
            trackPointerDrag(thumb, {
              capture: true,
              onStart: (e) => {
                if (e.button !== 0)
                  return false;
                e.stopPropagation();
                e.preventDefault();
                thumb.classList.add("is-dragging");
                startScroll = isV ? this.el.scrollTop : this.el.scrollLeft;
              },
              onMove: (_e, delta) => {
                const client = isV ? this.el.clientHeight : this.el.clientWidth;
                const scroll = isV ? this.el.scrollHeight : this.el.scrollWidth;
                const maxThumb = client - Math.max(24, client / scroll * client);
                if (maxThumb <= 0)
                  return;
                const isRTL = !isV && window.getComputedStyle(this.el).direction === "rtl";
                const d = isV ? delta.dy : isRTL ? -delta.dx : delta.dx;
                const next = startScroll + d / maxThumb * (scroll - client);
                if (isV)
                  this.el.scrollTop = next;
                else
                  this.el.scrollLeft = next;
              },
              onEnd: () => thumb.classList.remove("is-dragging")
            })
          );
        }
        if (track2) {
          track2.addEventListener("pointerdown", (e) => {
            if (e.target === thumb)
              return;
            e.stopPropagation();
            e.preventDefault();
            const rect = track2.getBoundingClientRect();
            const isRTL = !isV && window.getComputedStyle(this.el).direction === "rtl";
            const clickPos = isV ? e.clientY - rect.top : isRTL ? rect.right - e.clientX : e.clientX - rect.left;
            const client = isV ? this.el.clientHeight : this.el.clientWidth;
            const scroll = isV ? this.el.scrollHeight : this.el.scrollWidth;
            const thumbSize = Math.max(24, client / scroll * client);
            const maxThumb = client - thumbSize;
            const maxScroll = scroll - client;
            if (maxThumb > 0) {
              const target = Math.max(0, Math.min(maxScroll, (clickPos - thumbSize / 2) / maxThumb * maxScroll));
              if (isV)
                this.el.scrollTop = target;
              else
                this.el.scrollLeft = isRTL ? -target : target;
            }
          });
        }
      };
      bindAxis(this.trackV, this.thumbV, true);
      bindAxis(this.trackH, this.thumbH, false);
    }
    destroy() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.scrollHandler) {
        this.el.removeEventListener("scroll", this.scrollHandler);
        this.scrollHandler = null;
      }
      this.cleanups.forEach((fn) => fn());
      this.cleanups = [];
      if (this.trackV) {
        this.trackV.remove();
        this.trackV = null;
      }
      if (this.trackH) {
        this.trackH.remove();
        this.trackH = null;
      }
      this.el.classList.remove("scrollbar-overlay-active", "scrollbar-no-autohide");
      activeInstances.delete(this);
      delete this.el.__scrollbarInstance;
    }
  };
  function ensureOverlayInstance(el) {
    let inst = getInst(el);
    if (!inst) {
      inst = new OverlayScrollbarInstance(el);
      const enhanced = el;
      if (!enhanced[CLEANUP_FUNCTIONS_KEY])
        enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
      enhanced[CLEANUP_FUNCTIONS_KEY].set("__overlayScrollbar__", () => {
        inst?.destroy();
      });
    }
    return inst;
  }
  function syncAllOverlayScrollbars() {
    activeInstances.forEach((inst) => inst.scheduleUpdate());
  }
  function isScrollContainer(el) {
    if (!el || !(el instanceof HTMLElement) || !el.isConnected)
      return false;
    if (el.hasAttribute("data-scrollbar_ignore") || el.getAttribute("data-scrollbar") === "none" || el.classList.contains("scrollbar-none")) {
      return false;
    }
    if (el === document.documentElement || el === document.body) {
      const s2 = window.getComputedStyle(el);
      if (s2.overflow === "hidden" || s2.overflowX === "hidden" && s2.overflowY === "hidden") {
        return false;
      }
    }
    const s = window.getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden")
      return false;
    if (el.hasAttribute("data-scrollbar") && el.getAttribute("data-scrollbar") !== "native" && el.getAttribute("data-scrollbar") !== "none")
      return true;
    const hasScrollY = (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight - el.clientHeight > 1;
    const hasScrollX = (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth - el.clientWidth > 1;
    return hasScrollY || hasScrollX;
  }
  function attachOverlayScrollbar(el, triggerMotion = true) {
    if (!el || !(el instanceof HTMLElement) || !isScrollContainer(el))
      return null;
    const inst = ensureOverlayInstance(el);
    inst.scheduleUpdate();
    if (triggerMotion) {
      triggerContainerMotion(el);
    }
    return inst;
  }
  function triggerContainerMotion(target) {
    const autohideMs = typeof globalConfig.autohide === "number" ? globalConfig.autohide : 800;
    if (globalConfig.autohide === false || autohideMs <= 0)
      return;
    target.classList.add("is-scrolling");
    getInst(target)?.setScrolling(true);
    const existingTimer = elementTimers.get(target);
    if (existingTimer !== void 0)
      clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      target.classList.remove("is-scrolling");
      getInst(target)?.setScrolling(false);
      elementTimers.delete(target);
    }, autohideMs);
    elementTimers.set(target, timer);
  }
  var scanFrameId = null;
  function scanScrollContainers() {
    scanFrameId = null;
    if (typeof document === "undefined")
      return;
    const candidates = document.querySelectorAll(
      '[data-scrollbar], .overflow-y-auto, .overflow-x-auto, .overflow-auto, [role="tabpanel"], .cm-scroller, .sidebar-content'
    );
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!(el instanceof HTMLElement))
        continue;
      if (getInst(el))
        continue;
      if (el.hidden || el.style.display === "none")
        continue;
      if (isScrollContainer(el)) {
        attachOverlayScrollbar(el, false);
      }
    }
  }
  function scheduleScanScrollContainers() {
    if (scanFrameId !== null || typeof requestAnimationFrame === "undefined")
      return;
    scanFrameId = requestAnimationFrame(scanScrollContainers);
  }
  var globalListenerCleanups = [];
  var globalListenerRefCount = 0;
  function setupGlobalListeners() {
    globalListenerRefCount++;
    if (globalListenerCleanups.length === 0 && typeof document !== "undefined") {
      const onResize = () => syncAllOverlayScrollbars();
      const onGlobalScroll = (e) => {
        const target = e.target;
        if (target instanceof HTMLElement && isScrollContainer(target)) {
          attachOverlayScrollbar(target, true);
        }
      };
      const onPointerOver = (e) => {
        let target = e.target;
        let depth = 0;
        while (target && depth < 5 && target !== document.body && target !== document.documentElement) {
          if (isScrollContainer(target)) {
            const inst = getInst(target);
            if (!inst)
              attachOverlayScrollbar(target, false);
            else
              inst.scheduleUpdate();
            break;
          }
          target = target.parentElement;
          depth++;
        }
      };
      const onMutated = () => scheduleScanScrollContainers();
      const onNav = () => setTimeout(scheduleScanScrollContainers, 50);
      window.addEventListener("resize", onResize, { passive: true });
      document.addEventListener("scroll", onGlobalScroll, { capture: true, passive: true });
      document.addEventListener("pointerover", onPointerOver, { capture: true, passive: true });
      document.addEventListener("ux:dom-mutated", onMutated, { passive: true });
      window.addEventListener("hashchange", onNav, { passive: true });
      window.addEventListener("popstate", onNav, { passive: true });
      const bootTimer = setTimeout(scheduleScanScrollContainers, 300);
      globalListenerCleanups = [
        () => window.removeEventListener("resize", onResize),
        () => document.removeEventListener("scroll", onGlobalScroll, { capture: true }),
        () => document.removeEventListener("pointerover", onPointerOver, { capture: true }),
        () => document.removeEventListener("ux:dom-mutated", onMutated),
        () => window.removeEventListener("hashchange", onNav),
        () => window.removeEventListener("popstate", onNav),
        () => clearTimeout(bootTimer),
        () => {
          if (scanFrameId !== null) {
            cancelAnimationFrame(scanFrameId);
            scanFrameId = null;
          }
        }
      ];
      scheduleScanScrollContainers();
    }
    let released = false;
    return () => {
      if (released)
        return;
      released = true;
      globalListenerRefCount = Math.max(0, globalListenerRefCount - 1);
      if (globalListenerRefCount === 0) {
        globalListenerCleanups.forEach((fn) => fn());
        globalListenerCleanups = [];
      }
    };
  }
  var scrollbarModule = {
    name: "scrollbar",
    attribute: "scrollbar",
    handle: (el, value, runtime, parsedAttr) => {
      const isIgnore = el.hasAttribute("data-scrollbar_ignore") || parsedAttr?.modifiers && parsedAttr.modifiers.includes("ignore");
      if (isIgnore) {
        el.setAttribute("data-scrollbar_ignore", "true");
        getInst(el)?.destroy();
        return;
      }
      ensureScrollbarStyles(el.getRootNode(), globalConfig);
      const releaseGlobalListeners = setupGlobalListeners();
      const isGlobal = el.hasAttribute("data-scrollbar_global") || parsedAttr?.modifiers && parsedAttr.modifiers.includes("global") || el.tagName.toLowerCase() === "html";
      let config = {};
      if (value && value.trim()) {
        const trimmed = value.trim();
        try {
          const expr = trimmed.startsWith("{") && trimmed.endsWith("}") ? `(${trimmed})` : trimmed;
          const evaluated = runtime.evaluate(el, expr);
          if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            if (evaluated === "overlay" || evaluated === "native" || evaluated === "none") {
              config = { mode: evaluated };
            }
          }
        } catch {
          if (trimmed === "overlay" || trimmed === "none")
            config = { mode: trimmed };
        }
      }
      if (isGlobal) {
        globalConfig = { ...globalConfig, ...config };
        el.setAttribute("data-scrollbar_global", "true");
        ensureScrollbarStyles(el.getRootNode(), globalConfig);
        syncAllOverlayScrollbars();
        return () => releaseGlobalListeners();
      }
      const merged = { ...globalConfig, ...config };
      if (merged.mode === "none") {
        el.classList.add("scrollbar-none");
        return () => releaseGlobalListeners();
      }
      if (merged.mode === "overlay") {
        const overlayInst = ensureOverlayInstance(el);
        overlayInst.scheduleUpdate();
        requestAnimationFrame(() => overlayInst.update());
        const initTimer = setTimeout(() => overlayInst.update(), 100);
        return () => {
          clearTimeout(initTimer);
          overlayInst.destroy();
          releaseGlobalListeners();
        };
      }
      return () => releaseGlobalListeners();
    }
  };
  var scrollbar_default = scrollbarModule;

  // ux/src/modules/attributes/show.ts
  var show_exports = {};
  __export(show_exports, {
    default: () => show_default
  });
  var showModule = {
    name: "show",
    attribute: "show",
    handle: (el, value, runtime) => {
      const originalDisplay = el.style.display === "none" ? "" : el.style.display;
      return runtime.bind(el, value, (result) => {
        if (typeof HTMLDialogElement !== "undefined" && el instanceof HTMLDialogElement) {
          if (result) {
            if (!el.open && typeof el.showModal === "function") {
              try {
                el.showModal();
              } catch {
                el.setAttribute("open", "");
              }
            }
          } else if (el.open && typeof el.close === "function") {
            el.close();
          }
          return;
        }
        if (result) {
          if (originalDisplay) {
            el.style.display = originalDisplay;
          } else {
            el.style.removeProperty("display");
          }
        } else {
          el.style.display = "none";
        }
      });
    }
  };
  var show_default = showModule;

  // ux/src/modules/attributes/signal.ts
  var signal_exports = {};
  __export(signal_exports, {
    default: () => signal_default
  });
  init_debug();
  var signalModule = {
    name: "signal",
    attribute: "signal",
    metadata: {
      after: ["ingest"],
      before: ["class", "bind", "component", "router", "on", "show", "style"]
    },
    handle: (el, value, runtime, parsedAttr) => {
      runtime.log(`[Nexus Signal] Handling signal on <${el.tagName}> with value:`, value.substring(0, 50) + "...");
      let expression = value;
      if (!expression && el.tagName === "SCRIPT") {
        expression = el.textContent || "";
      }
      if (!expression.trim())
        return;
      const parsed = parsedAttr || runtime.parseAttribute("data-signal", runtime, el);
      const isSrcModule = parsed?.argument === "src" || parsed?.modifiers.includes("src");
      const isGlobal = parsed?.argument === "global" || parsed?.modifiers.includes("global") || el.hasAttribute("data-init") || el.hasAttribute("data-ux-init");
      const mergeGlobal = (nextState, stateRef2) => {
        const globals = runtime.globalSignals();
        for (const key of Object.keys(nextState)) {
          const v = nextState[key];
          if (!(key in globals) || globals[key] === void 0 && v !== void 0)
            globals[key] = v;
        }
        stateRef2.value = globals;
      };
      const scopeId = el.id || `el_${Math.random().toString(36).slice(2)}`;
      const { ghostKeys, typeHints } = isSrcModule ? { ghostKeys: [], typeHints: void 0 } : parseGhostKeys(expression);
      const initialGhostState = {};
      ghostKeys.forEach((key) => {
        initialGhostState[key] = void 0;
      });
      const stateRef = isGlobal ? runtime.ref(runtime.globalSignals()) : unifiedRef(initialGhostState, scopeId, typeHints);
      const scopeProxy = createScopeProxy(
        stateRef,
        (key, val) => {
          if (isGlobal)
            runtime.globalSignals()[key] = val;
        },
        () => runtime.triggerRef(stateRef)
      );
      if (isSrcModule) {
        const rawPath = expression.trim().replace(/^['"]|['"]$/g, "");
        if (!rawPath)
          return;
        const addCleanup2 = !isGlobal ? addScopeToNode(el, scopeProxy) : void 0;
        const resolvedUrl = typeof window !== "undefined" ? new URL(rawPath, window.location.href).href : rawPath;
        import(resolvedUrl).then((mod) => {
          const exported = mod?.default ?? mod;
          const nextState = typeof exported === "function" ? exported(scopeProxy, runtime, el) : exported;
          if (nextState && typeof nextState === "object") {
            if (isGlobal)
              mergeGlobal(nextState, stateRef);
            else
              Object.assign(stateRef.value, nextState);
            runtime.triggerRef(stateRef);
          }
        }).catch((err) => runtime.reportError(toError(err), el, `data-signal-src="${rawPath}"`));
        return () => {
          addCleanup2?.();
        };
      }
      let addCleanup;
      try {
        const newState = runtime.evaluate(el, expression);
        if (typeof newState === "object" && newState !== null) {
          if (isGlobal)
            mergeGlobal(newState, stateRef);
          else
            stateRef.value = newState;
        }
      } catch (e) {
        const err = toError(e);
        const trimmed = expression.trim();
        if (trimmed.startsWith("{") && !trimmed.endsWith("}")) {
          const tag = el.id ? `<${el.tagName.toLowerCase()}#${el.id}>` : `<${el.tagName.toLowerCase()}>`;
          console.error(
            `[Nexus Signal] Possible unescaped double-quote (") truncated data-signal on ${tag}. Use single quotes ('...'), \\x22, or move complex state/actions into an external module with data-signal-src="/path/to/state.js".`
          );
        }
        runtime.reportError(err, el, expression);
        return;
      }
      if (!isGlobal) {
        addCleanup = addScopeToNode(el, scopeProxy);
      }
      return () => {
        if (addCleanup)
          addCleanup();
      };
    }
  };
  var signal_default = signalModule;

  // ux/src/modules/attributes/style.ts
  var style_exports = {};
  __export(style_exports, {
    default: () => style_default
  });
  var styleModule = {
    name: "style",
    attribute: "style",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-style", runtime, el);
      if (!parsed || parsed.argument)
        return;
      return runtime.bind(el, value, (result) => runtime.reconcileStyle(el, result));
    }
  };
  var style_default = styleModule;

  // ux/src/modules/attributes/switcher.ts
  var switcher_exports = {};
  __export(switcher_exports, {
    default: () => switcher_default
  });
  init_debug();
  var switcherModule = {
    name: "switcher",
    attribute: "switcher",
    metadata: {
      after: ["for", "signal"]
    },
    handle: (el, expression, runtime, parsedAttr) => {
      if (parsedAttr?.argument)
        return;
      runtime.log(`Nexus Switcher [${expression}]: Initializing on`, el);
      const optionsAttr = el.getAttribute("data-switcher-options");
      if (!optionsAttr) {
        initError("switcher", "Missing data-switcher-options attribute", el, expression);
        return;
      }
      const helpers = {
        $switch: () => {
          const items = runtime.evaluate(el, optionsAttr);
          const current = runtime.evaluate(el, expression);
          if (!Array.isArray(items)) {
            runtime.warn(`Nexus Switcher [${expression}]: Options "${optionsAttr}" is not an array`, items);
            return;
          }
          const idx = items.findIndex((item) => (item.id || item) === current);
          const nextIdx = (idx + 1) % items.length;
          const nextItem = items[nextIdx];
          const nextValue = nextItem.id || nextItem;
          runtime.log(`Nexus Switcher [${expression}]: Cycling ${current} -> ${nextValue}`);
          try {
            runtime.evaluate(el, `${expression} = $next`, { $next: nextValue });
          } catch (e) {
            console.error("UX Switcher: Failed to update signal", expression, e);
          }
        },
        $isActive: (id) => {
          const current = runtime.evaluate(el, expression);
          const isActive = current === id;
          return isActive;
        },
        get $activeItem() {
          const items = runtime.evaluate(el, optionsAttr);
          const current = runtime.evaluate(el, expression);
          if (!Array.isArray(items))
            return null;
          return items.find((item) => (item.id || item) === current) || null;
        }
      };
      runtime.log(`UX Switcher [${expression}]: Injecting helpers on`, el);
      const removeScope = addScopeToNode(el, helpers);
      const unbind = runtime.bind(el, expression, (currentVal) => {
        const items = runtime.evaluate(el, optionsAttr);
        runtime.log(`UX Switcher [${expression}]: Active state changed to:`, currentVal, "options:", items);
        Array.from(el.children).forEach((child) => {
          if (child instanceof HTMLElement) {
            child.classList.add("switcher-transitioning");
            const onEnd = () => {
              child.classList.remove("switcher-transitioning");
              child.removeEventListener("transitionend", onEnd);
              clearTimeout(fallback);
            };
            child.addEventListener("transitionend", onEnd, { once: true });
            const fallback = setTimeout(onEnd, 1e3);
          }
        });
      });
      return () => {
        if (typeof unbind === "function")
          unbind();
        removeScope();
      };
    }
  };
  var switcher_default = switcherModule;

  // ux/src/modules/attributes/teleport.ts
  var teleport_exports = {};
  __export(teleport_exports, {
    default: () => teleport_default,
    teleportAttribute: () => teleportAttribute
  });
  init_consts();
  init_debug();
  var teleportAttribute = {
    name: "teleport",
    attribute: "teleport",
    handle: (element, value, runtime, parsed) => {
      const modifiers = parsed?.modifiers ?? [];
      if (parsed?.argument === "mode" && !modifiers.length)
        return;
      if (modifiers.includes("drop") || parsed?.argument === "drop") {
        const mode = element.getAttribute("data-teleport-mode") || "move";
        const onDragOver = (e) => {
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = mode === "clone" ? "copy" : "move";
          }
        };
        const onDrop = (e) => {
          try {
            e.preventDefault();
            e.stopPropagation();
            const dragState2 = globalThis._dragState;
            if (!dragState2) {
              console.warn("[teleport] No drag state \u2014 was the source dragged?");
              return;
            }
            const { fromIndex, sourceContainer, element: draggedEl, sourceList, reorderEngine } = dragState2;
            if (!Array.isArray(sourceList)) {
              console.warn("[teleport] sourceList is not an array - check expression evaluation");
              return;
            }
            const targetList = runtime.evaluate(element, value);
            if (!Array.isArray(targetList)) {
              console.warn("[teleport] targetList expression did not evaluate to an array");
              return;
            }
            const isSameList = sourceList === targetList;
            let toIndex;
            if (reorderEngine && isSameList) {
              toIndex = reorderEngine.getFinalToIndex();
              if (toIndex === -1) {
                console.warn("[teleport] Reorder engine active but no final index available");
                return;
              }
            } else {
              const dropTarget = e.target.closest("[data-drag]");
              const draggableChildren = [];
              for (let i = 0; i < element.children.length; i++) {
                const child = element.children[i];
                if (child.hasAttribute("data-drag") && child.getAttribute("draggable") === "true" && getComputedStyle(child).display !== "none" && !child[IS_TEMPLATE_KEY] && child.closest("[data-teleport_drop], [data-teleport\\:drop]") === element) {
                  draggableChildren.push(child);
                }
              }
              if (dropTarget && draggableChildren.includes(dropTarget)) {
                toIndex = draggableChildren.indexOf(dropTarget);
                const rect = dropTarget.getBoundingClientRect();
                const cursorY = e.clientY - rect.top;
                if (cursorY > rect.height / 2) {
                  toIndex += 1;
                }
              } else {
                toIndex = draggableChildren.length;
              }
            }
            const doMutate = () => {
              try {
                if (reorderEngine && isSameList) {
                  return;
                }
                if (mode === "clone") {
                  const item = sourceList[fromIndex];
                  if (item !== void 0) {
                    targetList.splice(toIndex, 0, { ...item });
                  }
                } else if (mode === "swap") {
                  if (sourceList !== targetList)
                    return;
                  if (fromIndex === toIndex)
                    return;
                  const tmp = sourceList[fromIndex];
                  sourceList[fromIndex] = targetList[toIndex];
                  targetList[toIndex] = tmp;
                } else {
                  if (sourceList === targetList) {
                    if (fromIndex === toIndex)
                      return;
                    const [item] = sourceList.splice(fromIndex, 1);
                    const insertIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
                    sourceList.splice(insertIndex, 0, item);
                  } else {
                    const [item] = sourceList.splice(fromIndex, 1);
                    if (item !== void 0) {
                      targetList.splice(toIndex, 0, item);
                    }
                  }
                }
              } catch (err) {
                runtime.reportError(toError(err), element, "teleport-mutate");
              }
            };
            if ("startViewTransition" in document && doMutate) {
              document.startViewTransition(doMutate);
            } else {
              doMutate();
            }
            runtime.globalSignals()["drag:drop"] = {
              sourceList,
              targetList,
              fromIndex,
              toIndex,
              mode,
              item: targetList[toIndex]
            };
          } catch (err) {
            runtime.reportError(toError(err), element, "teleport-drop");
          }
        };
        element.addEventListener("dragover", onDragOver);
        element.addEventListener("drop", onDrop);
        return () => {
          element.removeEventListener("dragover", onDragOver);
          element.removeEventListener("drop", onDrop);
        };
      }
      if (element.tagName.toLowerCase() !== "template") {
        runtime.warn?.("[Teleport] DOM teleportation should be used on <template> tags.", element);
      }
      let clone = null;
      if (element instanceof HTMLTemplateElement || element.tagName.toLowerCase() === "template") {
        const templateEl = element;
        let targetChild = null;
        if (templateEl.content) {
          targetChild = templateEl.content.firstElementChild || templateEl.content.children && templateEl.content.children[0];
          if (!targetChild && templateEl.content.childNodes) {
            for (let i = 0; i < templateEl.content.childNodes.length; i++) {
              const node = templateEl.content.childNodes[i];
              if (node instanceof HTMLElement || node.nodeType === 1) {
                targetChild = node;
                break;
              }
            }
          }
        }
        if (!targetChild) {
          targetChild = templateEl.firstElementChild || templateEl.children && templateEl.children[0];
        }
        if (!targetChild && templateEl.innerHTML && templateEl.innerHTML.trim()) {
          const temp = document.createElement("div");
          temp.innerHTML = templateEl.innerHTML.trim();
          targetChild = temp.firstElementChild;
        }
        if (targetChild instanceof HTMLElement) {
          clone = targetChild.cloneNode(true);
        }
      } else {
        clone = element.cloneNode(true);
        clone.removeAttribute("data-teleport");
      }
      if (!clone)
        return;
      const stack = element[DATA_STACK_KEY] || getDataStack(element);
      if (stack && stack.length) {
        clone[DATA_STACK_KEY] = stack;
      }
      let isInitialized = false;
      const resolveTargetSelector = () => {
        try {
          const evaluated = runtime.evaluate(element, value);
          if (typeof evaluated === "string" && evaluated.trim()) {
            return evaluated.trim();
          }
        } catch {
        }
        const raw = value.trim();
        if (raw && typeof document !== "undefined") {
          try {
            if (document.querySelector(raw))
              return raw;
          } catch {
          }
        }
        return "body";
      };
      const updateTarget = () => {
        const targetSelector = resolveTargetSelector();
        if (!targetSelector)
          return;
        const target = document.querySelector(targetSelector);
        if (!target) {
          runtime.warn?.(`[Teleport] Target "${targetSelector}" not found.`);
          return;
        }
        if (clone.parentNode !== target) {
          const wasOpen = typeof clone.matches === "function" && clone.matches(":popover-open");
          if (modifiers.includes("prepend")) {
            target.insertBefore(clone, target.firstChild);
          } else {
            target.appendChild(clone);
          }
          if (wasOpen && typeof clone.showPopover === "function") {
            try {
              clone.showPopover();
            } catch {
            }
          }
        }
        if (!isInitialized) {
          isInitialized = true;
          runtime.processElement?.(clone);
        }
      };
      const cleanup = runtime.bind(element, value, () => updateTarget(), { raw: true });
      return () => {
        cleanup?.();
        teardownSubtree(clone, true);
        if (clone.parentNode) {
          clone.parentNode.removeChild(clone);
        }
      };
    }
  };
  var teleport_default = teleportAttribute;

  // ux/src/modules/attributes/theme.ts
  var theme_exports = {};
  __export(theme_exports, {
    default: () => theme_default
  });
  var ALL_DAISYUI_THEMES = [
    "light",
    "dark",
    "cupcake",
    "bumblebee",
    "emerald",
    "corporate",
    "synthwave",
    "retro",
    "cyberpunk",
    "valentine",
    "halloween",
    "garden",
    "forest",
    "aqua",
    "lofi",
    "pastel",
    "fantasy",
    "wireframe",
    "black",
    "luxury",
    "dracula",
    "cmyk",
    "autumn",
    "business",
    "acid",
    "lemonade",
    "night",
    "coffee",
    "winter",
    "dim",
    "nord",
    "sunset"
  ];
  var themeModule = {
    name: "theme",
    attribute: "theme",
    metadata: {
      before: ["signal", "switcher", "class", "style", "attr", "on", "text", "html"]
    },
    handle: (el, expression, runtime) => {
      if (el.hasAttribute("data-bind-data-theme") || el.hasAttribute(":data-theme")) {
        return;
      }
      const trimmed = (expression || "").trim();
      const isRoot = el === document.documentElement || el.tagName === "HTML";
      const hasObjectConfig = trimmed.startsWith("{");
      if (!isRoot && !hasObjectConfig) {
        return;
      }
      let rawConfig = {};
      if (trimmed) {
        try {
          rawConfig = runtime.evaluate(el, expression);
        } catch (_) {
          rawConfig = { default: trimmed };
        }
      }
      if (!rawConfig || typeof rawConfig !== "object") {
        if (!isRoot)
          return;
        rawConfig = { default: "auto" };
      }
      let initialModeState = 2;
      if (rawConfig.default === "light" || rawConfig.default === 0)
        initialModeState = 0;
      else if (rawConfig.default === "dark" || rawConfig.default === 1)
        initialModeState = 1;
      let savedLight = rawConfig.light?.theme || "light";
      let savedDark = rawConfig.dark?.theme || "dark";
      if (isRoot && reactiveLocalStorage) {
        try {
          const savedState = reactiveLocalStorage.getItem("ux_theme_state");
          if (savedState !== null)
            initialModeState = Number(savedState);
          const l = reactiveLocalStorage.getItem("ux_theme_light");
          if (l)
            savedLight = String(l);
          const d = reactiveLocalStorage.getItem("ux_theme_dark");
          if (d)
            savedDark = String(d);
        } catch (_) {
        }
      }
      const modeState = runtime.ref(initialModeState);
      const lightSelected = runtime.ref(savedLight);
      const darkSelected = runtime.ref(savedDark);
      const systemDark = runtime.ref(false);
      let mq = null;
      let listener = null;
      if (typeof window !== "undefined" && window.matchMedia) {
        mq = window.matchMedia("(prefers-color-scheme: dark)");
        systemDark.value = mq.matches;
        listener = (e) => {
          systemDark.value = e.matches;
        };
        mq.addEventListener("change", listener);
      }
      const currentTheme = runtime.computed(() => {
        const s = modeState.value;
        if (s === 2) {
          return systemDark.value ? darkSelected.value : lightSelected.value;
        }
        return s === 1 ? darkSelected.value : lightSelected.value;
      });
      const activeModeName = runtime.computed(() => {
        const s = modeState.value;
        if (s === 0)
          return "light";
        if (s === 1)
          return "dark";
        return "system";
      });
      const themeIcon = runtime.computed(() => {
        const s = modeState.value;
        if (s === 0)
          return "material-symbols-light:light-mode-outline";
        if (s === 1)
          return "material-symbols-light:dark-mode-outline";
        return "material-symbols-light:light-mode-auto-outline";
      });
      const themeTypesComputed = runtime.computed(() => [
        { type: "light", title: "Light", selected: lightSelected.value },
        { type: "dark", title: "Dark", selected: darkSelected.value },
        { type: "system", title: "System", selected: "system" }
      ]);
      const helpers = {
        $theme: {
          get state() {
            return modeState.value;
          },
          set state(v) {
            modeState.value = v;
          },
          get current() {
            return currentTheme.value;
          },
          get mode() {
            return activeModeName.value;
          },
          get isSystem() {
            return modeState.value === 2;
          },
          get themes() {
            return ALL_DAISYUI_THEMES;
          },
          get types() {
            return themeTypesComputed.value;
          }
        },
        get $activeTheme() {
          return currentTheme.value;
        },
        get $activeMode() {
          return activeModeName.value;
        },
        get $themeIcon() {
          return themeIcon.value;
        },
        $switchTheme: () => {
          modeState.value = (modeState.value + 1) % 3;
          if (isRoot && reactiveLocalStorage) {
            try {
              reactiveLocalStorage.setItem("ux_theme_state", String(modeState.value));
            } catch (_) {
            }
          }
        },
        $setTheme: (t) => {
          const isDark = modeState.value === 1 || modeState.value === 2 && systemDark.value;
          if (isDark) {
            darkSelected.value = t;
            if (isRoot && reactiveLocalStorage) {
              try {
                reactiveLocalStorage.setItem("ux_theme_dark", t);
              } catch (_) {
              }
            }
          } else {
            lightSelected.value = t;
            if (isRoot && reactiveLocalStorage) {
              try {
                reactiveLocalStorage.setItem("ux_theme_light", t);
              } catch (_) {
              }
            }
          }
        }
      };
      const cleanupScope = addScopeToNode(el, helpers);
      const cleanupEffect2 = runtime.bind(el, "", () => {
        const themeToApply = currentTheme.value;
        const isDark = activeModeName.value === "dark" || activeModeName.value === "system" && systemDark.value;
        if (themeToApply) {
          el.setAttribute("data-theme", themeToApply);
        }
        if (isDark) {
          el.classList.add("dark");
          el.classList.remove("light");
        } else {
          el.classList.add("light");
          el.classList.remove("dark");
        }
      }, { raw: true });
      return () => {
        if (mq && listener)
          mq.removeEventListener("change", listener);
        if (cleanupEffect2)
          cleanupEffect2();
        cleanupScope();
      };
    }
  };
  var theme_default = themeModule;

  // ux/src/modules/sprites/animate.ts
  var animate_exports = {};
  __export(animate_exports, {
    animate: () => animate,
    animateSpriteModule: () => animateSpriteModule,
    default: () => animate_default,
    flip: () => flip
  });
  function animate(el, keyframesOrState, optionsOrConfig = {}, callback) {
    if (typeof globalThis.window === "undefined") {
      if (callback)
        callback();
      return;
    }
    if (Array.isArray(keyframesOrState)) {
      const anim = el.animate(keyframesOrState, optionsOrConfig);
      if (callback)
        anim.onfinish = callback;
      return anim;
    }
    return $animate_legacy(el, keyframesOrState, optionsOrConfig, callback);
  }
  animate.flip = flip;
  animate.out = (el, config, cb) => animate(el, "leave", config, cb);
  function $animate_legacy(el, state, config = {}, callback) {
    const base = state === "enter" ? config.enter : config.leave;
    const start = state === "enter" ? config.enterStart : config.leaveStart;
    const end = state === "enter" ? config.enterEnd : config.leaveEnd;
    applyClasses(el, base || "");
    applyClasses(el, start || "");
    void el.offsetHeight;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        removeClasses(el, start || "");
        applyClasses(el, end || "");
        const duration = getEffectDurations(el);
        let finished = false;
        const cleanup = () => {
          if (finished)
            return;
          finished = true;
          removeClasses(el, base || "");
          removeClasses(el, end || "");
          if (callback)
            callback();
        };
        if (duration > 0) {
          el.addEventListener("transitionend", (e) => {
            if (e.target === el)
              cleanup();
          }, { once: true });
          setTimeout(cleanup, duration + 50);
        } else {
          cleanup();
        }
      });
    });
  }
  var getEffectDurations = (el) => {
    const styles = globalThis.window.getComputedStyle(el);
    const parse = (str) => str.split(",").map((s) => parseFloat(s) * 1e3 || 0);
    const trans = parse(styles.transitionDuration);
    const delay = parse(styles.transitionDelay);
    const anim = parse(styles.animationDuration);
    let max = 0;
    trans.forEach((d, i) => max = Math.max(max, d + (delay[i] || 0)));
    return Math.max(max, ...anim, 0);
  };
  var applyClasses = (el, s) => s.split(" ").filter(Boolean).forEach((c) => el.classList.add(c));
  var removeClasses = (el, s) => s.split(" ").filter(Boolean).forEach((c) => el.classList.remove(c));
  var animateSpriteModule = {
    name: "animate",
    key: "$animate",
    sprites: () => animate
  };
  var animate_default = animateSpriteModule;

  // ux/src/modules/sprites/bgFetch.ts
  var bgFetch_exports = {};
  __export(bgFetch_exports, {
    bgFetchSpriteModule: () => bgFetchSpriteModule,
    createBgFetchApi: () => createBgFetchApi,
    default: () => bgFetch_default
  });

  // ux/src/engine/utils/pwa.ts
  init_debug();
  function hasServiceWorker() {
    return typeof navigator !== "undefined" && "serviceWorker" in navigator;
  }
  function createPwaAsyncOp(runtime, initial = {}) {
    return runtime.reactive({
      status: initial.status ?? "pending",
      error: initial.error ?? null,
      ...initial.data !== void 0 ? { data: initial.data } : {}
    });
  }
  function runPwaOp(runtime, fn, options = {}) {
    const initialStatus = options.initialStatus ?? "pending";
    const successStatus = options.successStatus ?? (initialStatus === "loading" ? "ready" : "done");
    const op = runtime.reactive({
      status: initialStatus,
      error: null,
      ...options.initialData !== void 0 ? { data: options.initialData } : {}
    });
    if (!hasServiceWorker()) {
      op.error = options.missingServiceWorkerMsg ?? "Service Worker not available";
      op.status = "error";
      return op;
    }
    (async () => {
      try {
        const result = await fn();
        if (result !== void 0) {
          op.data = result;
        }
        op.status = successStatus;
      } catch (e) {
        op.error = errMsg(e);
        op.status = "error";
      }
    })();
    return op;
  }
  function runPwaRegistrationOp(runtime, requiredFeature, fn, options = {}) {
    return runPwaOp(
      runtime,
      async () => {
        const reg = await navigator.serviceWorker.ready;
        if (requiredFeature && !(requiredFeature in reg)) {
          const label = options.featureLabel || `${requiredFeature} API`;
          throw new Error(`${label} not supported`);
        }
        return await fn(reg);
      },
      options
    );
  }

  // ux/src/modules/sprites/bgFetch.ts
  function createBgFetchApi(runtime) {
    return {
      /**
       * Start a background fetch.
       * Returns reactive { data: BackgroundFetchRegistration | null, status, error }.
       */
      fetch(id, requests, options) {
        let opRef;
        opRef = runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            const bgFetch = await reg.backgroundFetch.fetch(id, requests, options || {});
            bgFetch.addEventListener("progress", () => {
              opRef.data = { ...bgFetch, downloaded: bgFetch.downloaded, downloadTotal: bgFetch.downloadTotal };
            });
            return bgFetch;
          },
          { featureLabel: "Background Fetch API" }
        );
        return opRef;
      },
      /**
       * Get an existing background fetch registration.
       */
      get(id) {
        return runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            return await reg.backgroundFetch.get(id);
          },
          { initialStatus: "loading", featureLabel: "Background Fetch API" }
        );
      },
      /**
       * Abort a background fetch.
       */
      abort(id) {
        return runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            const bgFetch = await reg.backgroundFetch.get(id);
            if (bgFetch) {
              await bgFetch.abort();
            } else {
              throw new Error(`No background fetch with id '${id}'`);
            }
          },
          { featureLabel: "Background Fetch API" }
        );
      }
    };
  }
  var bgFetchSpriteModule = {
    name: "bgFetch",
    key: "$bgFetch",
    sprites: (runtime) => createBgFetchApi(runtime)
  };
  var bgFetch_default = bgFetchSpriteModule;

  // ux/src/modules/sprites/bgSync.ts
  var bgSync_exports = {};
  __export(bgSync_exports, {
    bgSyncSpriteModule: () => bgSyncSpriteModule,
    createBgSyncApi: () => createBgSyncApi,
    default: () => bgSync_default
  });
  function createBgSyncApi(runtime) {
    return {
      /**
       * Register a one-time background sync.
       * Returns reactive { status, error }.
       */
      register(tag) {
        return runPwaRegistrationOp(
          runtime,
          "sync",
          async (reg) => {
            await reg.sync.register(tag);
          },
          { featureLabel: "Background Sync API" }
        );
      },
      /**
       * Get all registered sync tags.
       * Returns reactive { data: string[], status, error }.
       */
      get tags() {
        return runPwaRegistrationOp(
          runtime,
          "sync",
          async (reg) => {
            return await reg.sync.getTags();
          },
          { initialStatus: "loading", initialData: [], featureLabel: "Background Sync API" }
        );
      }
    };
  }
  var bgSyncSpriteModule = {
    name: "bgSync",
    key: "$bgSync",
    sprites: (runtime) => createBgSyncApi(runtime)
  };
  var bgSync_default = bgSyncSpriteModule;

  // ux/src/modules/sprites/flow.ts
  var flow_exports2 = {};
  __export(flow_exports2, {
    default: () => flow_default2,
    flowModule: () => flowModule
  });
  init_consts();
  var flowModule = {
    name: "flow",
    key: "$flow",
    sprites: (context) => {
      const calculateControlOffset = (distance, curvature) => distance >= 0 ? 0.5 * distance : curvature * 25 * Math.sqrt(-distance);
      const controlWithCurvature = (side, x1, y1, x2, y2, c) => {
        switch (side) {
          case "left":
            return [x1 - calculateControlOffset(x1 - x2, c), y1];
          case "right":
            return [x1 + calculateControlOffset(x2 - x1, c), y1];
          case "top":
            return [x1, y1 - calculateControlOffset(y1 - y2, c)];
          case "bottom":
            return [x1, y1 + calculateControlOffset(y2 - y1, c)];
        }
      };
      const handleDirections = {
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
        top: { x: 0, y: -1 },
        bottom: { x: 0, y: 1 }
      };
      const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
      const getBend = (a, b, c, size) => {
        const bendSize = Math.min(dist(a, b) / 2, dist(b, c) / 2, size);
        const { x, y } = b;
        if (bendSize <= 0 || a.x === x && x === c.x || a.y === y && y === c.y) {
          return `L ${x} ${y}`;
        }
        if (a.y === y) {
          const xDir2 = a.x < c.x ? -1 : 1;
          const yDir2 = a.y < c.y ? 1 : -1;
          return `L ${x + bendSize * xDir2},${y} Q ${x},${y} ${x},${y + bendSize * yDir2}`;
        }
        const xDir = a.x < c.x ? 1 : -1;
        const yDir = a.y < c.y ? -1 : 1;
        return `L ${x},${y + bendSize * yDir} Q ${x},${y} ${x + bendSize * xDir},${y}`;
      };
      const smoothStepPath = (sx, sy, sSide, tx, ty, tSide, borderRadius = 5, offset = 20, stepPosition = 0.5) => {
        const source = { x: sx, y: sy };
        const target = { x: tx, y: ty };
        const sourceDir = handleDirections[sSide];
        const targetDir = handleDirections[tSide];
        const sourceGapped = { x: source.x + sourceDir.x * offset, y: source.y + sourceDir.y * offset };
        const targetGapped = { x: target.x + targetDir.x * offset, y: target.y + targetDir.y * offset };
        const dir = sSide === "left" || sSide === "right" ? sourceGapped.x < targetGapped.x ? { x: 1, y: 0 } : { x: -1, y: 0 } : sourceGapped.y < targetGapped.y ? { x: 0, y: 1 } : { x: 0, y: -1 };
        const dirAccessor = dir.x !== 0 ? "x" : "y";
        const currDir = dir[dirAccessor];
        let points = [];
        let centerX = (sx + tx) / 2;
        let centerY = (sy + ty) / 2;
        if (sourceDir[dirAccessor] * targetDir[dirAccessor] === -1) {
          centerX = dirAccessor === "x" ? sourceGapped.x + (targetGapped.x - sourceGapped.x) * stepPosition : (sourceGapped.x + targetGapped.x) / 2;
          centerY = dirAccessor === "y" ? sourceGapped.y + (targetGapped.y - sourceGapped.y) * stepPosition : (sourceGapped.y + targetGapped.y) / 2;
          const isVert = sourceDir[dirAccessor] === currDir === (dirAccessor === "x");
          points = isVert ? [{ x: centerX, y: sourceGapped.y }, { x: centerX, y: targetGapped.y }] : [{ x: sourceGapped.x, y: centerY }, { x: targetGapped.x, y: centerY }];
        } else {
          const useTargetSource = (dirAccessor === "x" ? sourceDir.x : sourceDir.y) === currDir;
          points = useTargetSource ? [{ x: targetGapped.x, y: sourceGapped.y }] : [{ x: sourceGapped.x, y: targetGapped.y }];
        }
        const pathPoints = [source, sourceGapped, ...points, targetGapped, target];
        const deduped = [];
        for (let i = 0; i < pathPoints.length; i++) {
          const p = pathPoints[i];
          const prev = deduped[deduped.length - 1];
          if (!prev || prev.x !== p.x || prev.y !== p.y)
            deduped.push(p);
        }
        let path = `M ${deduped[0].x} ${deduped[0].y}`;
        for (let i = 1; i < deduped.length - 1; i++) {
          path += " " + getBend(deduped[i - 1], deduped[i], deduped[i + 1], borderRadius);
        }
        path += ` L ${deduped[deduped.length - 1].x} ${deduped[deduped.length - 1].y}`;
        return { path, labelX: centerX, labelY: centerY };
      };
      const bezierPath = (sx, sy, ssIde, tx, ty, tSide, curvature = 0.25) => {
        const [scx, scy] = controlWithCurvature(ssIde, sx, sy, tx, ty, curvature);
        const [tcx, tcy] = controlWithCurvature(tSide, tx, ty, sx, sy, curvature);
        const path = `M${sx},${sy} C${scx},${scy} ${tcx},${tcy} ${tx},${ty}`;
        const labelX = sx * 0.125 + scx * 0.375 + tcx * 0.375 + tx * 0.125;
        const labelY = sy * 0.125 + scy * 0.375 + tcy * 0.375 + ty * 0.125;
        return { path, labelX, labelY };
      };
      const straightPath = (x1, y1, x2, y2) => `M ${x1} ${y1} L ${x2} ${y2}`;
      const computeEdgePath = (type, sx, sy, sSide, tx, ty, tSide, opts = {}) => {
        if (type === "straight")
          return { path: straightPath(sx, sy, tx, ty), labelX: (sx + tx) / 2, labelY: (sy + ty) / 2 };
        if (type === "step")
          return smoothStepPath(sx, sy, sSide, tx, ty, tSide, 0, opts.offset ?? 20, opts.stepPosition ?? 0.5);
        if (type === "smoothstep")
          return smoothStepPath(sx, sy, sSide, tx, ty, tSide, opts.borderRadius ?? 5, opts.offset ?? 20, opts.stepPosition ?? 0.5);
        return bezierPath(sx, sy, sSide, tx, ty, tSide, opts.curvature ?? 0.25);
      };
      const flowContainer = (el) => el?.closest("[data-flow]") || null;
      const anchorFlow = (el, container, vp) => {
        const r = el.getBoundingClientRect();
        return toFlowCoords(container, r.left + r.width / 2, r.top + r.height / 2, vp);
      };
      const getVp = (target) => {
        const container = target instanceof Element ? flowContainer(target) || document.querySelector("[data-flow]") : document.querySelector("[data-flow]");
        return { container, vp: container?.__flowViewport || null };
      };
      const inferSide = (handle, node) => {
        const declared = (handle.getAttribute("data-flow-side") || "").toLowerCase();
        if (declared === "left" || declared === "right" || declared === "top" || declared === "bottom") {
          return declared;
        }
        const h = handle.getBoundingClientRect();
        const n = node.getBoundingClientRect();
        const relX = (h.left + h.width / 2 - n.left) / (n.width || 1);
        const relY = (h.top + h.height / 2 - n.top) / (n.height || 1);
        const dl = relX, dr = 1 - relX, dt = relY, db = 1 - relY;
        const min = Math.min(dl, dr, dt, db);
        return min === dl ? "left" : min === dr ? "right" : min === dt ? "top" : "bottom";
      };
      const findNode = (id, container) => {
        if (!id)
          return null;
        let el = document.getElementById(id) || document.getElementById(`node-${id}`);
        if (el)
          return el;
        if (id.startsWith("node-")) {
          el = document.getElementById(id.slice(5));
          if (el)
            return el;
        }
        return (container || document).querySelector(`[data-id="${id}"], [data-node-id="${id}"]`);
      };
      const findHandle = (node, role) => {
        const real = (sel) => Array.from(node.querySelectorAll(sel)).find((el) => !el[IS_TEMPLATE_KEY] && !el.hasAttribute("data-for")) || null;
        return real(`[data-flow-handle="${role}"]`) || real(`[data-flow-handle-type="${role}"]`) || real("[data-flow-handle]");
      };
      const resolveNodeEndpoint = (node, handleId, defaultType, defaultSide) => {
        const p = node.position || node;
        const pos = { x: Number(p.x) || 0, y: Number(p.y) || 0 };
        const w = Number(node.width || node.w) || 192;
        const h = Number(node.height || node.h) || 90;
        let handle = null;
        let side = defaultSide;
        if (Array.isArray(node.handles) && node.handles.length > 0) {
          handle = handleId ? node.handles.find((item) => item.id === handleId) : node.handles.find((item) => item.type === defaultType) || node.handles[0];
          if (handle?.side)
            side = handle.side;
        }
        const sameSide = (node.handles || []).filter((item) => (item.side || (item.type === "source" ? "right" : "left")) === side);
        const idx = Math.max(0, sameSide.indexOf(handle));
        const count = Math.max(1, sameSide.length);
        const fraction = count === 1 ? 0.5 : (idx + 1) / (count + 1);
        let pt;
        if (side === "left")
          pt = { x: pos.x, y: pos.y + h * fraction };
        else if (side === "right")
          pt = { x: pos.x + w, y: pos.y + h * fraction };
        else if (side === "top")
          pt = { x: pos.x + w * fraction, y: pos.y };
        else
          pt = { x: pos.x + w * fraction, y: pos.y + h };
        return { pt, side };
      };
      const $flow = {
        /** Screen coordinates -> flow-space (public, xyflow pointToRendererPoint). */
        screenToFlow: (container, x, y, state) => toFlowCoords(container, x, y, state),
        /** Bounding box of a node collection in flow-space (supports parentId sub-flows). */
        getBounds: (nodes) => {
          if (!nodes || nodes.length === 0)
            return { x: 0, y: 0, w: 0, h: 0 };
          const nodeMap = /* @__PURE__ */ new Map();
          nodes.forEach((n) => {
            if (n.id)
              nodeMap.set(String(n.id), n);
          });
          const getAbsolutePos = (n) => {
            const p = n.position || n;
            let x = p.x || 0;
            let y = p.y || 0;
            if (n.parentId && nodeMap.has(String(n.parentId))) {
              const parentPos = getAbsolutePos(nodeMap.get(String(n.parentId)));
              x += parentPos.x;
              y += parentPos.y;
            }
            return { x, y };
          };
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          nodes.forEach((n) => {
            const abs = getAbsolutePos(n);
            const w = n.w || n.width || 160, h = n.h || n.height || 90;
            minX = Math.min(minX, abs.x);
            minY = Math.min(minY, abs.y);
            maxX = Math.max(maxX, abs.x + w);
            maxY = Math.max(maxY, abs.y + h);
          });
          return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        },
        /** Center + zoom the viewport to fit all nodes (mutates viewport state). */
        fitView: (container, state, nodes, padding = 40) => {
          const bounds = $flow.getBounds(nodes);
          if (bounds.w <= 0 || bounds.h <= 0)
            return;
          const rect = container.getBoundingClientRect();
          const zoom = Math.min(
            (rect.width - padding * 2) / bounds.w,
            (rect.height - padding * 2) / bounds.h,
            1.5
          );
          state.x = (rect.width - bounds.w * zoom) / 2 - bounds.x * zoom;
          state.y = (rect.height - bounds.h * zoom) / 2 - bounds.y * zoom;
          state.zoom = zoom;
        },
        /** Zoom in on canvas viewport */
        zoomIn: (target, delta = 0.2) => {
          const { vp } = getVp(target);
          if (vp)
            vp.zoom = Math.min(4, (vp.zoom || 1) + delta);
        },
        /** Zoom out on canvas viewport */
        zoomOut: (target, delta = 0.2) => {
          const { vp } = getVp(target);
          if (vp)
            vp.zoom = Math.max(0.2, (vp.zoom || 1) - delta);
        },
        /** Reset canvas viewport position and zoom */
        reset: (target) => {
          const { vp } = getVp(target);
          if (vp) {
            vp.x = 0;
            vp.y = 0;
            vp.zoom = 1;
          }
        },
        /** Fit canvas view to current nodes */
        fit: (target, nodes, padding = 40) => {
          const { container, vp } = getVp(target);
          if (!container || !vp)
            return;
          let list = nodes;
          if (!list || list.length === 0) {
            try {
              list = context.evaluate(container, "nodes");
            } catch {
            }
          }
          if (list && list.length > 0)
            $flow.fitView(container, vp, list, padding);
        },
        /** Return SVG marker URL reference for arrowhead ends */
        marker: (type = "arrow") => `url(#flow-${type === "arrowclosed" ? "arrow-closed" : "arrow"})`,
        /**
         * Edge path string between two nodes computed in flow-space.
         * Fast-path: computes endpoints directly from reactive node proxies in memory
         * (Zero-Copy ZCZS, zero DOM reflows). Fallback: reads DOM node geometry.
         */
        edge: (sourceId, targetId, options = {}) => {
          let nodeA = null;
          let nodeB = null;
          if (options.nodeMap) {
            if (options.nodeMap instanceof Map) {
              nodeA = options.nodeMap.get(String(sourceId));
              nodeB = options.nodeMap.get(String(targetId));
            } else {
              nodeA = options.nodeMap[String(sourceId)];
              nodeB = options.nodeMap[String(targetId)];
            }
          } else if (Array.isArray(options.nodes)) {
            nodeA = options.nodes.find((n) => String(n.id) === String(sourceId));
            nodeB = options.nodes.find((n) => String(n.id) === String(targetId));
          }
          let s = null;
          let t = null;
          let sSide = "right";
          let tSide = "left";
          if (nodeA && nodeB) {
            const epA = resolveNodeEndpoint(nodeA, options.sourceHandle, "source", "right");
            const epB = resolveNodeEndpoint(nodeB, options.targetHandle, "target", "left");
            s = epA.pt;
            sSide = epA.side;
            t = epB.pt;
            tSide = epB.side;
          }
          if (!s || !t) {
            const a = findNode(sourceId, options.container);
            const b = findNode(targetId, options.container);
            if (!a || !b)
              return "";
            const container = options.container || flowContainer(a) || flowContainer(b);
            if (!container)
              return "";
            const vp = sharedViewport(a);
            const srcHandle = findHandle(a, "source");
            const tgtHandle = findHandle(b, "target");
            s = anchorFlow(srcHandle || a, container, vp);
            t = anchorFlow(tgtHandle || b, container, vp);
            sSide = srcHandle ? inferSide(srcHandle, a) : "right";
            tSide = tgtHandle ? inferSide(tgtHandle, b) : "left";
          }
          const res = computeEdgePath(options.type || "bezier", s.x, s.y, sSide, t.x, t.y, tSide, options);
          return {
            d: res.path,
            labelX: res.labelX,
            labelY: res.labelY,
            sourceX: s.x,
            sourceY: s.y,
            targetX: t.x,
            targetY: t.y,
            sourceSide: sSide,
            targetSide: tSide,
            toString() {
              return this.d;
            },
            valueOf() {
              return this.d;
            }
          };
        },
        /**
         * Reactive edge attached to two live DOM elements. Returns a reactive
         * `{ d, labelX, labelY }` computed on demand.
         */
        connect: (elA, elB, options = {}) => {
          const pathData = reactive({ d: "", labelX: 0, labelY: 0 });
          const update = () => {
            if (!elA || !elB || typeof elA.getBoundingClientRect !== "function")
              return;
            const container = flowContainer(elA) || flowContainer(elB);
            if (!container)
              return;
            const vp = sharedViewport(elA);
            const s = anchorFlow(elA, container, vp);
            const t = anchorFlow(elB, container, vp);
            const sSide = inferSide(elA, elA.parentElement || elA);
            const tSide = inferSide(elB, elB.parentElement || elB);
            const res = computeEdgePath(options.type || "bezier", s.x, s.y, sSide, t.x, t.y, tSide, options);
            pathData.d = res.path;
            pathData.labelX = res.labelX;
            pathData.labelY = res.labelY;
          };
          update();
          return pathData;
        }
      };
      context.$flow = $flow;
      return $flow;
    }
  };
  var flow_default2 = flowModule;

  // ux/src/modules/sprites/gql.ts
  var gql_exports = {};
  __export(gql_exports, {
    configureGqlClient: () => configureGqlClient,
    default: () => gql_default,
    gqlSprite: () => gqlSprite,
    gqlSpriteModule: () => gqlSpriteModule
  });
  init_debug();
  var defaultEndpoint = "/graphql";
  function configureGqlClient(config) {
    if (config.endpoint)
      defaultEndpoint = config.endpoint;
  }
  async function executeGraphQL(endpoint, query, variables, operationName) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query,
        variables: variables || {},
        operationName
      })
    });
    if (!response.ok) {
      throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
    }
    const result = await response.json();
    if (result.errors) {
      return result;
    }
    return result;
  }
  function gqlSprite(runtime) {
    const endpoint = runtime.config?.gqlEndpoint || defaultEndpoint;
    return async (query, variables, options) => {
      const actualEndpoint = options?.endpoint || endpoint;
      const operationName = options?.operationName;
      const result = runtime.reactive({
        data: null,
        errors: null,
        loading: true,
        status: "loading"
      });
      try {
        const numericFields = [];
        const fieldMatch = query.match(/\{[\s\S]*?\}\s*$/m);
        if (fieldMatch) {
          const queryBody = fieldMatch[0];
          const topLevelFields = queryBody.match(/(?:query|mutation)\s*(?:\([^)]*\))?\s*\{([^{}]+)\{/);
          if (topLevelFields) {
            const fields = topLevelFields[1].split(",").map((f) => f.trim().split(" ")[0]);
            fields.forEach((f) => {
              if (/_id|_count|_amount|_price|_qty|num|age|year$/i.test(f)) {
                numericFields.push(f);
                heap.allocateNumeric(f);
              }
            });
          }
        }
        const response = await executeGraphQL(actualEndpoint, query, variables, operationName);
        if (response.data && typeof response.data === "object" && numericFields.length > 0) {
          const dataObj = response.data;
          Object.entries(dataObj).forEach(([key, value]) => {
            if (value && typeof value === "object" && !Array.isArray(value)) {
              const nested = value;
              Object.entries(nested).forEach(([field, fieldValue]) => {
                if (typeof fieldValue === "number" && numericFields.includes(field)) {
                  heap.setNumeric(`${field}_0`, fieldValue);
                }
              });
            }
          });
        }
        result.data = response.data;
        result.errors = response.errors || null;
        result.status = response.errors ? "error" : "success";
      } catch (err) {
        result.errors = [{
          message: errMsg(err)
        }];
        result.status = "error";
      } finally {
        result.loading = false;
      }
      return result;
    };
  }
  var gqlSpriteModule = {
    name: "gql",
    key: "$gql",
    sprites: (runtime) => gqlSprite(runtime)
  };
  var gql_default = gqlSpriteModule;

  // ux/src/modules/sprites/mcp.ts
  var mcp_exports2 = {};
  __export(mcp_exports2, {
    default: () => mcp_default,
    mcpModule: () => mcpModule
  });
  var mcpModule = {
    name: "mcp",
    key: "$mcp",
    sprites: (context) => {
      const getClient = () => context.mcp;
      class StreamBuffer {
        buffer = "";
        lastFlush = 0;
        signal;
        constructor(targetSignal) {
          this.signal = targetSignal;
        }
        append(chunk) {
          this.buffer += chunk;
          const now = performance.now();
          if (now - this.lastFlush > 16) {
            this.flush();
          }
        }
        flush() {
          this.signal.value = this.buffer;
          this.lastFlush = performance.now();
        }
      }
      return {
        get connected() {
          return Boolean(getClient()?.isConnected);
        },
        /**
         * AI Sampling: $mcp.ask(prompt)
         */
        ask: (prompt) => {
          const client = getClient();
          if (!client)
            return "Error: No MCP Server configured.";
          const output = reactive({ value: "" });
          const buffer = new StreamBuffer(output);
          const unsubscribe = client.onNotification("notifications/sampling/delta", (params) => {
            if (params?.delta?.text) {
              buffer.append(params.delta.text);
            }
          });
          client.sendRequest("sampling/createMessage", {
            messages: [{ role: "user", content: { type: "text", text: prompt } }]
          }).then((res) => {
            if (res?.content?.text) {
              buffer.append(res.content.text);
              buffer.flush();
            }
          }).catch(() => {
            buffer.flush();
          }).finally(() => {
            unsubscribe?.();
          });
          return output;
        },
        /**
         * Resource Reading: $mcp.read(uri)
         */
        read: async (uri) => {
          const client = getClient();
          if (!client)
            throw new Error("No MCP Server configured.");
          const res = await client.sendRequest("resources/read", { uri });
          return res?.contents?.[0]?.text || null;
        },
        /**
         * Tool Calling: $mcp.call(name, args)
         */
        call: async (name, args = {}) => {
          const client = getClient();
          if (!client)
            throw new Error("No MCP Server configured.");
          const res = await client.sendRequest("tools/call", { name, arguments: args });
          return res?.content?.[0] || null;
        },
        onNotification: (topic, cb) => {
          const client = getClient();
          return client ? client.onNotification(topic, cb) : () => {
          };
        }
      };
    }
  };
  var mcp_default = mcpModule;

  // ux/src/modules/sprites/periodicSync.ts
  var periodicSync_exports = {};
  __export(periodicSync_exports, {
    createPeriodicSyncApi: () => createPeriodicSyncApi,
    default: () => periodicSync_default,
    periodicSyncSpriteModule: () => periodicSyncSpriteModule
  });
  function createPeriodicSyncApi(runtime) {
    return {
      /**
       * Register a periodic background sync.
       * Returns reactive { status, error }.
       */
      register(tag, options) {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            await reg.periodicSync.register(tag, options || {});
          },
          { featureLabel: "Periodic Background Sync API" }
        );
      },
      /**
       * Unregister a periodic sync tag.
       */
      unregister(tag) {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            await reg.periodicSync.unregister(tag);
          },
          { featureLabel: "Periodic Background Sync API" }
        );
      },
      /**
       * Get all registered periodic sync tags.
       */
      get tags() {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            return await reg.periodicSync.getTags();
          },
          { initialStatus: "loading", initialData: [], featureLabel: "Periodic Background Sync API" }
        );
      }
    };
  }
  var periodicSyncSpriteModule = {
    name: "periodicSync",
    key: "$periodicSync",
    sprites: (runtime) => createPeriodicSyncApi(runtime)
  };
  var periodicSync_default = periodicSyncSpriteModule;

  // ux/src/modules/sprites/predictive.ts
  var predictive_exports = {};
  __export(predictive_exports, {
    default: () => predictive_default,
    predictive: () => predictive,
    predictiveModule: () => predictiveModule
  });

  // ux/src/engine/topology.ts
  var TIER_CONFIGS = {
    0: {
      level: 0,
      name: "Mono-Thread (Fallback)",
      threads: 1,
      usesSharedArrayBuffer: false,
      usesWorkers: false,
      predictiveEngineDedicated: false
    },
    1: {
      level: 1,
      name: "Dual-Thread (Standard)",
      threads: 2,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: false
    },
    2: {
      level: 2,
      name: "Tri-Thread (Performance)",
      threads: 3,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: false
    },
    3: {
      level: 3,
      name: "Quad-Thread (Sovereign)",
      threads: 4,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: true
    }
  };
  var EngineTopology = class {
    currentTier = 0;
    workers = [];
    sharedBuffer = null;
    lagHistory = [];
    LAG_SAMPLE_SIZE = 60;
    LAG_THRESHOLD = 0.4;
    // 40% of frame budget
    FRAME_BUDGET = 16.67;
    // 60fps = 16.67ms per frame
    SCALE_COOLDOWN_MS = 5e3;
    // ignore lag spikes within 5s of a tier change
    MIN_SAMPLES_FOR_SCALE_UP = 5;
    // require history before scaling up
    autoScaleEnabled = true;
    monitoringInterval = null;
    lastScaleTime = 0;
    constructor() {
    }
    start() {
      this.boot();
    }
    /**
     * Boot probe - determines optimal tier based on environment
     * Spec 5.2.1: Auto-Adaptation Logic
     */
    boot() {
      const isCrossOriginIsolated = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated;
      const cores = navigator.hardwareConcurrency || 2;
      const hasNexusIO = typeof globalThis.__NEXUS_IO__ !== "undefined";
      if (cores >= 4 && (isCrossOriginIsolated || hasNexusIO)) {
        this.currentTier = 3;
      } else if (cores >= 3 && (isCrossOriginIsolated || hasNexusIO)) {
        this.currentTier = 2;
      } else if (cores >= 2 && typeof Worker !== "undefined") {
        this.currentTier = 1;
      } else {
        this.currentTier = 0;
      }
      /* @__PURE__ */ console.log(`[Nexus Topology] Boot: Detected ${cores} cores, SAB: ${isCrossOriginIsolated}, NexusIO: ${hasNexusIO}`);
      /* @__PURE__ */ console.log(`[Nexus Topology] Selected Tier: ${this.currentTier} (${TIER_CONFIGS[this.currentTier].name})`);
      this.initializeTier();
    }
    /**
     * Initialize resources for the selected tier
     */
    async initializeTier() {
      const config = TIER_CONFIGS[this.currentTier];
      if (config.usesSharedArrayBuffer && ZCZS_SUPPORTED) {
        try {
          this.sharedBuffer = new SharedArrayBuffer(1024 * 1024);
          if (heap) {
            heap.attachSharedBuffer(this.sharedBuffer);
          }
          /* @__PURE__ */ console.log("[Nexus Topology] SharedArrayBuffer initialized");
        } catch (e) {
          console.warn("[Nexus Topology] Failed to initialize SAB, falling back:", e);
          this.currentTier = Math.max(0, this.currentTier - 1);
          this.initializeTier();
          return;
        }
      }
      this.terminateWorkers();
    }
    /**
     * Lazily ensure workers are spawned for the current tier.
     * Defers worker thread creation until runInWorker() or an off-thread task is invoked.
     */
    async ensureWorkers() {
      const config = TIER_CONFIGS[this.currentTier];
      if (config.usesWorkers && this.currentTier > 0 && this.workers.length === 0) {
        await this.spawnWorkers(this.currentTier);
      }
    }
    /**
     * Spawn worker threads based on tier
     */
    async spawnWorkers(tier) {
      const config = TIER_CONFIGS[tier];
      const workerCount = config.threads - 1;
      this.terminateWorkers();
      for (let i = 0; i < workerCount; i++) {
        try {
          let scriptSrc = "/dist/logic.worker.js";
          if (typeof document !== "undefined") {
            let current = null;
            if (document.currentScript instanceof HTMLScriptElement) {
              current = document.currentScript.src;
            } else {
              const scriptEl = document.querySelector('script[src*="nexus-ux"]');
              if (scriptEl instanceof HTMLScriptElement) {
                current = scriptEl.src;
              }
            }
            if (current) {
              const isMin = current.includes(".min.js");
              const base = current.substring(0, current.lastIndexOf("/"));
              scriptSrc = `${base}/logic.worker.${isMin ? "min.js" : "js"}`;
            }
          }
          const worker = new Worker(scriptSrc, { type: "module" });
          worker.onmessage = (e) => {
            const data = e.data;
            if (data && typeof data === "object" && "id" in data) {
              const pending = pendingWorkerTasks.get(data.id);
              if (pending) {
                pendingWorkerTasks.delete(data.id);
                if (data.type === "RESULT" || data.type === "FN_RESULT") {
                  pending.resolve(data.payload);
                } else if (data.type === "ERROR" || data.type === "FN_ERROR") {
                  pending.reject(new Error(data.error || "Worker task execution failed"));
                }
              }
            }
          };
          if (this.sharedBuffer) {
            worker.postMessage({ type: "INIT_HEAP", payload: this.sharedBuffer });
          }
          this.workers.push(worker);
        } catch (e) {
          console.warn(`[Nexus Topology] Failed to spawn worker ${i}:`, e);
        }
      }
      /* @__PURE__ */ console.log(`[Nexus Topology] Spawned ${this.workers.length} worker(s) for Tier ${tier}`);
      if (this.autoScaleEnabled && this.workers.length > 0) {
        this.startMonitoring();
      }
    }
    /**
     * Terminate all worker threads
     */
    terminateWorkers() {
      this.stopMonitoring();
      this.workers.forEach((w) => w.terminate());
      this.workers = [];
      pendingWorkerTasks.forEach((p) => p.reject(new Error("Worker terminated")));
      pendingWorkerTasks.clear();
    }
    /**
     * Start lag variance monitoring for auto-scaling
     * Spec 5.1.2: The Autoscale Mechanism
     */
    startMonitoring() {
      if (this.monitoringInterval)
        return;
      this.monitoringInterval = setInterval(() => {
        this.measureLag();
      }, 1e3);
    }
    stopMonitoring() {
      if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
    }
    /**
     * Measure frame lag and trigger scale up/down
     */
    measureLag() {
      requestAnimationFrame((t1) => {
        requestAnimationFrame((t2) => {
          const frameTime = t2 - t1;
          const lag = Math.max(0, frameTime - this.FRAME_BUDGET);
          const lagRatio = lag / this.FRAME_BUDGET;
          this.lagHistory.push(lagRatio);
          if (this.lagHistory.length > this.LAG_SAMPLE_SIZE) {
            this.lagHistory.shift();
          }
          const avgLag = this.lagHistory.reduce((a, b) => a + b, 0) / this.lagHistory.length;
          const now = performance.now();
          if (now - this.lastScaleTime < this.SCALE_COOLDOWN_MS) {
            return;
          }
          if (avgLag > this.LAG_THRESHOLD && this.currentTier < 3 && this.lagHistory.length >= this.MIN_SAMPLES_FOR_SCALE_UP) {
            this.scaleTier(1);
          } else if (avgLag < 0.1 && this.currentTier > 0 && this.lagHistory.length >= this.LAG_SAMPLE_SIZE) {
            this.scaleTier(-1);
          }
        });
      });
    }
    async scaleTier(delta) {
      const newTier = this.currentTier + delta;
      if (newTier < 0 || newTier > 3)
        return;
      const direction = delta > 0 ? "up" : "down";
      /* @__PURE__ */ console.log(`[UX Topology] Scaling ${direction.toUpperCase()} from Tier ${this.currentTier} to Tier ${newTier}`);
      this.lagHistory = [];
      this.lastScaleTime = performance.now();
      this.currentTier = newTier;
      await this.initializeTier();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ux:topology-scale", { detail: { tier: this.currentTier, direction } }));
      }
    }
    /**
     * Get current tier configuration
     */
    getTier() {
      return this.currentTier;
    }
    /**
     * Get tier configuration
     */
    getTierConfig() {
      return TIER_CONFIGS[this.currentTier];
    }
    /**
     * Get number of active workers
     */
    getActiveWorkers() {
      return this.workers.length;
    }
    /**
     * Check if SAB is available
     */
    isSABAvailable() {
      return !!this.sharedBuffer;
    }
    /**
     * Get lag variance
     */
    getLagVariance() {
      if (this.lagHistory.length === 0)
        return 0;
      return this.lagHistory.reduce((a, b) => a + b, 0) / this.lagHistory.length;
    }
    /**
     * Get SharedArrayBuffer for cross-thread communication
     */
    getSharedBuffer() {
      return this.sharedBuffer;
    }
    /**
     * Enable/disable auto-scaling
     */
    setAutoScale(enabled) {
      this.autoScaleEnabled = enabled;
      if (enabled && this.currentTier > 0) {
        this.startMonitoring();
      } else if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
    }
    /**
     * Force specific tier (for testing or manual override)
     */
    async setTier(tier) {
      if (tier === this.currentTier)
        return;
      /* @__PURE__ */ console.log(`[Nexus Topology] Manual tier change: ${this.currentTier} -> ${tier}`);
      this.currentTier = tier;
      await this.initializeTier();
    }
    /**
     * Get worker for task distribution
     */
    getWorker(index) {
      return this.workers[index % this.workers.length] || null;
    }
    /**
     * Get all active workers
     */
    getWorkers() {
      return this.workers;
    }
    /**
     * Dispatches a named task to a worker thread from the pool.
     */
    async executeTask(taskName, payload) {
      await this.ensureWorkers();
      if (this.workers.length === 0)
        throw new Error(`No workers available to execute task: ${taskName}`);
      return dispatchWorkerMessage(this.workers, { type: "EXECUTE", taskName, payload });
    }
    /**
     * Cleanup resources
     */
    dispose() {
      if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
      this.terminateWorkers();
      this.sharedBuffer = null;
    }
  };
  var topology = new EngineTopology();
  var taskIdCounter = 0;
  var pendingWorkerTasks = /* @__PURE__ */ new Map();
  var workerRoundRobin = 0;
  function dispatchWorkerMessage(workers, msg, transferable) {
    const id = ++taskIdCounter;
    const worker = workers[workerRoundRobin % workers.length];
    workerRoundRobin = (workerRoundRobin + 1) % workers.length;
    return new Promise((resolve, reject) => {
      pendingWorkerTasks.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...msg, id }, transferable || []);
      } catch (err) {
        pendingWorkerTasks.delete(id);
        reject(err);
      }
    });
  }
  async function runInWorker(fn, args, transferable) {
    const callArgs = args ? Array.from(args) : [];
    await topology.ensureWorkers();
    const workers = topology.getWorkers();
    if (workers.length === 0)
      return await fn(...callArgs);
    return dispatchWorkerMessage(workers, { type: "EXECUTE_FN", fn: fn.toString(), args: callArgs }, transferable);
  }

  // ux/src/engine/predictive.ts
  var WARM_PREFIXES = ["/_pages/", "/_components/", "/_assets/", "_pages/", "_components/", "_assets/"];
  var CorePredictiveEngine = class {
    history = [];
    candidateMap = /* @__PURE__ */ new Map();
    candidateRects = [];
    cleanupFns = [];
    activePredictiveNodes = /* @__PURE__ */ new Set();
    prewarmManifest = /* @__PURE__ */ new Set();
    velocity = { x: 0, y: 0, z: 0, t: 1 };
    quadtreeDebounce = null;
    fadeTimer = null;
    prewarmHook = null;
    constructor() {
      if (typeof window !== "undefined")
        this.init();
    }
    scheduleCandidateRebuild() {
      if (this.quadtreeDebounce !== null || typeof window === "undefined")
        return;
      const ric = window.requestIdleCallback;
      const run = () => {
        this.quadtreeDebounce = null;
        this.rebuildCandidates();
      };
      this.quadtreeDebounce = ric ? ric(run, { timeout: 1e3 }) : window.setTimeout(run, 200);
    }
    init() {
      this.rebuildCandidates();
      if (typeof window === "undefined")
        return;
      const onDomMutated = () => this.scheduleCandidateRebuild();
      document.addEventListener("ux:dom-mutated", onDomMutated, { passive: true });
      let predictionRaf = null;
      const schedulePrediction = () => {
        if (predictionRaf !== null)
          return;
        predictionRaf = requestAnimationFrame(() => {
          predictionRaf = null;
          this.processPrediction();
        });
      };
      const record = (x, y, z = 0) => {
        this.history.push({ x, y, z, t: performance.now() });
        if (this.history.length > 5)
          this.history.shift();
        schedulePrediction();
      };
      const onMouseMove = (e) => record(e.clientX, e.clientY);
      const onTouchStart = (e) => {
        const t = e.touches[0];
        if (!t)
          return;
        const el = document.elementFromPoint(t.clientX, t.clientY);
        if (el instanceof HTMLElement)
          this.prewarmElement(el);
        record(t.clientX, t.clientY);
      };
      const onTouchMove = (e) => {
        const t = e.touches[0];
        if (t)
          record(t.clientX, t.clientY);
      };
      const onPointerMove = (e) => {
        if (e.pointerType === "pen")
          record(e.clientX, e.clientY, e.pressure ? e.pressure * 10 : 1);
      };
      const onFocusIn = (e) => {
        const t = e.target;
        if (t instanceof HTMLElement && !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) {
          this.prewarmElement(t);
        }
      };
      let gamepadTimer = null;
      let connectedGamepads = 0;
      const pollGamepad = () => {
        if (connectedGamepads <= 0) {
          gamepadTimer = null;
          return;
        }
        for (const gp of navigator.getGamepads?.() || []) {
          if (gp && (gp.buttons.some((b) => b.pressed) || gp.axes.some((a) => Math.abs(a) > 0.2))) {
            if (document.activeElement instanceof HTMLElement)
              this.prewarmElement(document.activeElement);
          }
        }
        gamepadTimer = requestAnimationFrame(pollGamepad);
      };
      const onGamepadConnected = () => {
        if (++connectedGamepads > 0 && gamepadTimer === null)
          gamepadTimer = requestAnimationFrame(pollGamepad);
      };
      const onGamepadDisconnected = () => {
        connectedGamepads = Math.max(0, connectedGamepads - 1);
      };
      const winEvents = [
        ["gamepadconnected", onGamepadConnected],
        ["gamepaddisconnected", onGamepadDisconnected],
        ["mousemove", onMouseMove],
        ["touchstart", onTouchStart],
        ["touchmove", onTouchMove],
        ["pointermove", onPointerMove],
        ["focusin", onFocusIn]
      ];
      for (const [ev, fn] of winEvents)
        window.addEventListener(ev, fn, { passive: true });
      this.cleanupFns.push(() => {
        document.removeEventListener("ux:dom-mutated", onDomMutated);
        for (const [ev, fn] of winEvents)
          window.removeEventListener(ev, fn);
        if (predictionRaf !== null)
          cancelAnimationFrame(predictionRaf);
        if (gamepadTimer !== null)
          cancelAnimationFrame(gamepadTimer);
        if (this.quadtreeDebounce !== null) {
          const cic = window.cancelIdleCallback;
          cic ? cic(this.quadtreeDebounce) : clearTimeout(this.quadtreeDebounce);
        }
      });
    }
    extractTargetUrls(el) {
      const urls = [];
      for (const attr of ["href", "src", "action", "data-route-link"]) {
        const v = el.getAttribute(attr);
        if (v)
          urls.push(v);
      }
      if (el.tagName === "OBJECT") {
        const d = el.getAttribute("data");
        if (d)
          urls.push(d);
      }
      const srcset = el.getAttribute("srcset");
      if (srcset) {
        for (const part of srcset.split(",")) {
          const tok = part.trim().split(/\s+/)[0];
          if (tok)
            urls.push(tok);
        }
      }
      const comp = el.getAttribute("data-component") || el.getAttribute("data-component-path");
      if (comp && !el.hasAttribute("data-route")) {
        const t = comp.trim();
        if (t.startsWith("'") && t.endsWith("'") || t.startsWith('"') && t.endsWith('"')) {
          urls.push(t.slice(1, -1).trim());
        } else if (!/[ |&]/.test(t) && (t.startsWith("/") || t.endsWith(".html") || t.endsWith(".md"))) {
          urls.push(t);
        }
      }
      const out = /* @__PURE__ */ new Set();
      for (const raw of urls) {
        const c = raw.trim();
        if (WARM_PREFIXES.some((p) => c.startsWith(p)))
          out.add(c);
      }
      return Array.from(out);
    }
    rebuildCandidates() {
      this.candidateMap.clear();
      this.candidateRects = [];
      if (typeof document === "undefined")
        return;
      const candidates = document.querySelectorAll("a,button,input,[href],[data-route-link],[data-component],[data-on-click]");
      const isLowTier = topology.getTier() < 2;
      let nextId = 1;
      for (let i = 0; i < candidates.length; i++) {
        const el = candidates[i];
        if (!(el instanceof HTMLElement))
          continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0)
          continue;
        const id = nextId++;
        this.candidateMap.set(id, el);
        this.candidateRects.push({ id, left: r.left, top: r.top, width: r.width, height: r.height });
        if (isLowTier && !el.__nxsPrewarmAttached) {
          const onEnter = () => this.prewarmElement(el);
          el.__nxsPrewarmAttached = true;
          el.addEventListener("pointerenter", onEnter, { passive: true });
          this.cleanupFns.push(() => {
            el.removeEventListener("pointerenter", onEnter);
            delete el.__nxsPrewarmAttached;
          });
        }
      }
    }
    applyPredictiveNodes(next) {
      next.forEach((n) => {
        if (!this.activePredictiveNodes.has(n))
          this.prewarmElement(n);
      });
      this.activePredictiveNodes.forEach((n) => {
        if (!next.has(n)) {
          n.classList.remove("nexus-predictive-warm");
          n.dispatchEvent(new CustomEvent("nexus:predictive-cool"));
        }
      });
      this.activePredictiveNodes = next;
    }
    async processPrediction() {
      if (this.history.length < 3 || topology.getTier() < 2)
        return;
      try {
        const result = await topology.executeTask("PREDICT_TRAJECTORY", {
          history: this.history,
          candidates: this.candidateRects
        });
        if (result?.matchedIds) {
          const next2 = /* @__PURE__ */ new Set();
          for (let i = 0; i < result.matchedIds.length; i++) {
            const el = this.candidateMap.get(result.matchedIds[i]);
            if (el)
              next2.add(el);
          }
          this.applyPredictiveNodes(next2);
          return;
        }
      } catch {
      }
      const p0 = this.history[this.history.length - 3];
      const p2 = this.history[this.history.length - 1];
      const dt = (p2.t - p0.t) / 1e3;
      if (dt <= 0)
        return;
      const vx = (p2.x - p0.x) / dt;
      const vy = (p2.y - p0.y) / dt;
      const speed = Math.hypot(vx, vy);
      this.velocity = { x: vx, y: vy, z: 0, t: dt };
      if (this.fadeTimer)
        clearTimeout(this.fadeTimer);
      this.fadeTimer = setTimeout(() => {
        this.velocity = { x: 0, y: 0, z: 0, t: 1 };
      }, 150);
      if (speed < 50)
        return;
      const projX = p2.x + vx * 0.15;
      const projY = p2.y + vy * 0.15;
      const minX = Math.min(p2.x, projX) - 20;
      const minY = Math.min(p2.y, projY) - 20;
      const maxX = Math.max(p2.x, projX) + 20;
      const maxY = Math.max(p2.y, projY) + 20;
      const next = /* @__PURE__ */ new Set();
      for (let i = 0; i < this.candidateRects.length; i++) {
        const c = this.candidateRects[i];
        const cx = c.left + c.width / 2;
        const cy = c.top + c.height / 2;
        if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) {
          const el = this.candidateMap.get(c.id);
          if (el)
            next.add(el);
        }
      }
      this.applyPredictiveNodes(next);
    }
    prewarmElement(el) {
      el.classList.add("nexus-predictive-warm");
      el.dispatchEvent(new CustomEvent("nexus:predictive-warm", { detail: { velocity: this.velocity } }));
      for (const url of this.extractTargetUrls(el)) {
        if (!this.prewarmManifest.has(url)) {
          this.prewarmManifest.add(url);
          this.prewarmHook?.(url);
          cacheEngine.fetchWithCache(url, { storage: "session", responseType: "text" }).catch(() => {
          });
        }
      }
    }
    onNodesAdded(nodes) {
      if (typeof document === "undefined")
        return;
      const list = Array.from(nodes);
      if (list.length === 0)
        return;
      queueMicrotask(() => {
        const warm = (el) => {
          for (const url of this.extractTargetUrls(el)) {
            if (!this.prewarmManifest.has(url)) {
              this.prewarmManifest.add(url);
              cacheEngine.fetchWithCache(url, { storage: "session", responseType: "text" }).catch(() => {
              });
            }
          }
        };
        for (const node of list) {
          if (node instanceof HTMLElement) {
            warm(node);
            node.querySelectorAll("[href],[src],[data-component],[data-route-link]").forEach((c) => {
              if (c instanceof HTMLElement)
                warm(c);
            });
          }
        }
        this.scheduleCandidateRebuild();
      });
    }
    setPrewarmHook(fn) {
      this.prewarmHook = fn;
    }
    dispose() {
      if (this.fadeTimer) {
        clearTimeout(this.fadeTimer);
        this.fadeTimer = null;
      }
      this.activePredictiveNodes.forEach((n) => n.classList.remove("nexus-predictive-warm"));
      this.activePredictiveNodes.clear();
      this.cleanupFns.forEach((fn) => fn());
      this.cleanupFns = [];
      this.candidateMap.clear();
      this.candidateRects = [];
    }
  };
  var corePredictiveEngine = new CorePredictiveEngine();

  // ux/src/modules/sprites/predictive.ts
  var predictive = corePredictiveEngine;
  var predictiveModule = {
    name: "predictive",
    key: "$predictive",
    sprites: (context) => {
      context.predictive = corePredictiveEngine;
      return corePredictiveEngine;
    }
  };
  var predictive_default = predictiveModule;

  // ux/src/modules/sprites/push.ts
  var push_exports = {};
  __export(push_exports, {
    createPushApi: () => createPushApi,
    default: () => push_default,
    pushSpriteModule: () => pushSpriteModule
  });
  init_debug();
  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
  function createPushApi(runtime) {
    const state = runtime.reactive({
      subscription: null,
      status: "idle",
      error: null
    });
    if (hasServiceWorker()) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.pushManager.getSubscription().then((sub) => {
          if (sub) {
            state.subscription = sub;
            state.status = "active";
          }
        }).catch(() => {
        });
      }).catch(() => {
      });
    }
    return {
      get subscription() {
        return state.subscription;
      },
      get status() {
        return state.status;
      },
      /**
       * Subscribe to push notifications.
       * @param applicationServerKey - VAPID public key (base64 or Uint8Array)
       */
      subscribe(applicationServerKey) {
        const op = createPwaAsyncOp(runtime, { data: null });
        if (!hasServiceWorker()) {
          op.error = "Service Worker not available";
          op.status = "error";
          return op;
        }
        state.status = "subscribing";
        (async () => {
          try {
            const reg = await navigator.serviceWorker.ready;
            const keyBytes = typeof applicationServerKey === "string" ? urlBase64ToUint8Array(applicationServerKey) : applicationServerKey;
            const sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: keyBytes
            });
            state.subscription = sub;
            state.status = "active";
            op.data = sub;
            op.status = "success";
          } catch (err) {
            const message = errMsg(err);
            state.error = message;
            state.status = "error";
            op.error = message;
            op.status = "error";
          }
        })();
        return op;
      },
      /**
       * Unsubscribe from push notifications.
       */
      unsubscribe() {
        if (!state.subscription) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No active subscription" });
        }
        return runPwaOp(runtime, async () => {
          await state.subscription.unsubscribe();
          state.subscription = null;
          state.status = "idle";
        });
      }
    };
  }
  var pushSpriteModule = {
    name: "push",
    key: "$push",
    sprites: (runtime) => createPushApi(runtime)
  };
  var push_default = pushSpriteModule;

  // ux/src/modules/sprites/selector.ts
  var selector_exports = {};
  __export(selector_exports, {
    default: () => selector_default,
    resolveSelector: () => resolveSelector,
    resolveTargetElements: () => resolveTargetElements
  });

  // ux/src/engine/agent.ts
  init_debug();
  init_consts();
  var DEFAULT_CONFIG = {
    enabled: true,
    captureHeap: true,
    captureStack: true,
    maxStackDepth: 20,
    emitToConsole: true,
    emitToPlatform: false
  };
  var emptyHeap = () => ({
    numericSignals: null,
    booleanSignals: null,
    objectSignals: [],
    signalIndexMap: {},
    size: 0
  });
  var captureNavigator = () => typeof navigator === "undefined" ? { userAgent: "", language: "", hardwareConcurrency: 0 } : {
    userAgent: navigator.userAgent,
    language: navigator.language,
    hardwareConcurrency: navigator.hardwareConcurrency || 0,
    deviceMemory: navigator.deviceMemory
  };
  var captureMemory = () => {
    const m = performance.memory;
    return m ? { usedJSHeapSize: m.usedJSHeapSize, totalJSHeapSize: m.totalJSHeapSize, jsHeapSizeLimit: m.jsHeapSizeLimit } : void 0;
  };
  var genId = () => `beacon_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  var SelfHealAgent = class {
    config;
    beaconHistory = [];
    isCapturing = false;
    globalErrorHandler = null;
    globalRejectionHandler = null;
    runtime = null;
    constructor(runtime, config = {}) {
      if (runtime) {
        this.runtime = runtime;
        runtime.agent = this;
      }
      this.config = { ...DEFAULT_CONFIG, ...config };
      if (typeof window !== "undefined") {
        this.globalErrorHandler = (ev) => {
          const e = ev;
          const err = e instanceof Error ? e : e?.error instanceof Error ? e.error : new Error(e?.message || String(e));
          this.captureBeacon(err, "error", ev);
        };
        this.globalRejectionHandler = (ev) => {
          const r = ev?.reason ?? ev;
          this.captureBeacon(toError(r), "unhandledRejection", { promise: ev?.promise });
        };
        globalThis.addEventListener("error", this.globalErrorHandler);
        globalThis.addEventListener("unhandledrejection", this.globalRejectionHandler);
      }
    }
    captureBeacon(error, type, context) {
      const minimal = () => ({
        id: genId(),
        timestamp: Date.now(),
        tier: topology.getTier(),
        signalHeap: emptyHeap(),
        callStack: [{ function: error.message, file: error.stack?.split("\n")[0] || "unknown", line: 0, column: 0 }],
        navigator: captureNavigator(),
        memory: captureMemory()
      });
      if (this.isCapturing)
        return minimal();
      this.isCapturing = true;
      try {
        const beacon = {
          id: genId(),
          timestamp: Date.now(),
          tier: topology.getTier(),
          signalHeap: this.config.captureHeap ? this.captureSignalHeap() : emptyHeap(),
          callStack: this.config.captureStack ? this.captureCallStack(error) : [],
          navigator: captureNavigator(),
          memory: captureMemory()
        };
        this.beaconHistory.push(beacon);
        if (this.beaconHistory.length > 10)
          this.beaconHistory.shift();
        if (this.config.emitToConsole) {
          console.error("[Nexus Self-Heal]", beacon.id, type, beacon.callStack[0]?.function || "Unknown", context ?? "");
        }
        if (this.config.emitToPlatform && this.config.platformEndpoint)
          this.emitToPlatform(beacon);
        return beacon;
      } catch {
        return minimal();
      } finally {
        this.isCapturing = false;
      }
    }
    captureSignalHeap() {
      let numericSignals = null;
      let booleanSignals = null;
      let objectSignals = [];
      let signalIndexMap = {};
      try {
        if (this.runtime) {
          const h = heap;
          if (h?._floatHeap instanceof Float64Array)
            numericSignals = new Float64Array(h._floatHeap);
          if (h?._boolHeap instanceof Uint8Array)
            booleanSignals = new Uint8Array(h._boolHeap);
          if (h?._indexMap)
            signalIndexMap = h._indexMap instanceof Map ? Object.fromEntries(h._indexMap) : { ...h._indexMap };
          const g = this.runtime.globalSignals();
          if (g)
            objectSignals = [g];
        }
      } catch {
      }
      return { numericSignals, booleanSignals, objectSignals, signalIndexMap, size: (numericSignals?.byteLength || 0) + (booleanSignals?.byteLength || 0) };
    }
    captureCallStack(error) {
      if (!error.stack)
        return [];
      const frames = [];
      const lines = error.stack.split("\n").slice(1, this.config.maxStackDepth + 1);
      for (const raw of lines) {
        const m = raw.trim().match(/(?:at\s+(?:(.+?)\s+)?\(?|(.+?)@)(.+?):(\d+):(\d+)\)?/);
        if (m)
          frames.push({ function: m[1] || m[2] || "anonymous", file: m[3], line: +m[4], column: +m[5] });
      }
      return frames;
    }
    async emitToPlatform(beacon) {
      if (!this.config.platformEndpoint)
        return;
      try {
        await fetch(this.config.platformEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(beacon)
        });
      } catch {
      }
    }
    getBeaconHistory() {
      return [...this.beaconHistory];
    }
    getLatestBeacon() {
      return this.beaconHistory[this.beaconHistory.length - 1] || null;
    }
    getBeaconById(id) {
      return this.beaconHistory.find((b) => b.id === id) || null;
    }
    clearHistory() {
      this.beaconHistory = [];
    }
    updateConfig(config) {
      this.config = { ...this.config, ...config };
    }
    manualCapture(message, context) {
      return this.captureBeacon(new Error(message), "manual", context);
    }
    reportResolutionFailure(type, identifier, context) {
      if (!this.config.enabled)
        return;
      const emit = () => {
        console.warn(`[Nexus Resolution Beacon] ${type}: "${identifier}"`, context);
        if (this.config.emitToPlatform && this.config.platformEndpoint) {
          this.emitToPlatform({ id: `res_${genId()}`, timestamp: Date.now(), type: "resolution_failure", failureType: type, identifier, context, tier: topology.getTier(), navigator: captureNavigator() });
        }
      };
      const node = context?.node;
      if (type === "expression" && typeof Element !== "undefined" && node instanceof Element) {
        requestAnimationFrame(() => {
          if (node[IS_TEMPLATE_KEY] || !node.isConnected)
            return;
          try {
            if (this.runtime?.evaluate(node, identifier) !== void 0)
              return;
          } catch {
          }
          emit();
        });
      } else {
        emit();
      }
    }
    dispose() {
      if (this.globalErrorHandler)
        globalThis.removeEventListener("error", this.globalErrorHandler);
      if (this.globalRejectionHandler)
        globalThis.removeEventListener("unhandledrejection", this.globalRejectionHandler);
      this.beaconHistory = [];
    }
  };
  var agentInstance = null;
  var getSelfHealAgent = (runtime, config) => agentInstance || (agentInstance = new SelfHealAgent(runtime, config));
  var initSelfHeal = (runtime, config) => {
    if (agentInstance) {
      agentInstance.updateConfig(config || {});
      return agentInstance;
    }
    return agentInstance = new SelfHealAgent(runtime, config);
  };
  var getBeaconHistory = () => getSelfHealAgent().getBeaconHistory();

  // ux/src/modules/sprites/selector.ts
  function resolveSelector(contextEl, selector) {
    if (!selector)
      return null;
    if (typeof selector !== "string")
      return createReactiveElementProxy(selector);
    let current = contextEl;
    let targetSelector = "";
    const comb = /^([\^~+-])([.#a-zA-Z0-9_-]+)(.*)/.exec(selector);
    if (comb) {
      const [, op, sel, rest] = comb;
      targetSelector = rest.trim();
      if (op === "^") {
        current = contextEl.closest(sel);
      } else if (op === "~") {
        current = contextEl.parentElement?.querySelector(sel);
      } else {
        const prop = op === "-" ? "previousElementSibling" : "nextElementSibling";
        current = contextEl[prop];
        while (current && sel && !current.matches(sel))
          current = current[prop];
      }
    } else if (selector.startsWith(">")) {
      current = contextEl.querySelector(selector);
      targetSelector = "";
    } else if (selector.startsWith("*")) {
      current = document.querySelector(selector.substring(1).trim());
      targetSelector = "";
    } else {
      const items = Array.from(contextEl.querySelectorAll(selector));
      if (items.length > 0)
        return createNexusCollection(items);
      const globalItems = Array.from(document.querySelectorAll(selector));
      if (globalItems.length === 0) {
        try {
          getSelfHealAgent().reportResolutionFailure("selector", selector, { contextEl });
        } catch (e) {
        }
      }
      return createNexusCollection(globalItems);
    }
    if (current && targetSelector) {
      const refined = Array.from(current.querySelectorAll(targetSelector));
      return createNexusCollection(refined);
    }
    if (!current)
      return createNexusCollection([]);
    const root = current || document;
    const cleanSelector = selector.replace(/^[*^>~+-]/, "").trim() || "*";
    const results = Array.from(root.querySelectorAll(cleanSelector));
    return createNexusCollection(results);
  }
  function createNexusCollection(elements) {
    const proxies = elements.map((el) => createReactiveElementProxy(el));
    return new Proxy(proxies, {
      get(target, key, receiver) {
        if (typeof key === "symbol")
          return Reflect.get(target, key, receiver);
        const val = target[key];
        if (val !== void 0) {
          return typeof val === "function" ? val.bind(target) : val;
        }
        if (target.length > 0) {
          const head = target[0];
          const headVal = head[key];
          return typeof headVal === "function" ? headVal.bind(head) : headVal;
        }
        return void 0;
      },
      set(target, key, value, receiver) {
        if (typeof key === "symbol")
          return Reflect.set(target, key, value, receiver);
        if (!isNaN(Number(key))) {
          target[Number(key)] = value;
          return true;
        }
        if (target.length > 0) {
          target[0][key] = value;
          return true;
        }
        return false;
      }
    });
  }
  var reactiveElementProxyCache = /* @__PURE__ */ new WeakMap();
  function createReactiveElementProxy(el) {
    const cached = reactiveElementProxyCache.get(el);
    if (cached)
      return cached;
    const proxy = new Proxy(el, {
      get(target, key) {
        if (typeof key === "symbol")
          return target[key];
        const val = target[key];
        if (val !== void 0) {
          return typeof val === "function" ? val.bind(target) : val;
        }
        const stack = getDataStack(target);
        for (const data of stack) {
          if (key in data)
            return data[key];
        }
        return void 0;
      },
      set(target, key, value) {
        if (typeof key === "symbol") {
          target[key] = value;
          return true;
        }
        const stack = getDataStack(target);
        for (const data of stack) {
          if (key in data) {
            data[key] = value;
            return true;
          }
        }
        target[key] = value;
        return true;
      }
    });
    reactiveElementProxyCache.set(el, proxy);
    return proxy;
  }
  function resolveTargetElements(contextEl, selector) {
    if (!selector || !selector.trim())
      return [contextEl];
    const clean = selector.trim();
    const res = resolveSelector(contextEl, clean);
    if (!res)
      return [];
    if (Array.isArray(res)) {
      return res.map((item) => item && typeof item === "object" && item.nodeType ? item : item?.$el || item).filter(Boolean);
    }
    const raw = res?.$el || res;
    return raw && raw.nodeType ? [raw] : [];
  }
  var selectorSpriteModule = {
    name: "selector",
    key: "$",
    onRegister(runtime) {
      runtime._selectorResolver = (selector, el) => {
        if (typeof document === "undefined")
          return null;
        const root = el instanceof HTMLElement ? el : document.body;
        return resolveSelector(root, selector);
      };
    },
    resolveForElement(el) {
      return (selector) => {
        if (typeof document === "undefined")
          return null;
        const root = el instanceof HTMLElement ? el : el.parentElement || document.body;
        return resolveSelector(root, selector);
      };
    },
    sprites(_runtime) {
      const fn = (selector) => {
        if (typeof document === "undefined")
          return null;
        return resolveSelector(document.body, selector);
      };
      return fn;
    }
  };
  var selector_default = selectorSpriteModule;

  // ux/src/modules/sprites/sql.ts
  var sql_exports = {};
  __export(sql_exports, {
    configureSqlClient: () => configureSqlClient,
    default: () => sql_default,
    resetSqlConnections: () => resetSqlConnections,
    sqlSprite: () => sqlSprite,
    sqlSpriteModule: () => sqlSpriteModule
  });
  init_debug();
  var connectionPool = /* @__PURE__ */ new Map();
  var pendingRequests = /* @__PURE__ */ new Map();
  var liveQueries = /* @__PURE__ */ new Map();
  var requestId = 0;
  var defaultUrl = null;
  var defaultNs = "nexus";
  var defaultDb = "system";
  var authToken = null;
  function resolveDefaultUrl(runtime) {
    const runtimeUrl = runtime?.config?.sqlUrl;
    if (typeof runtimeUrl === "string" && runtimeUrl.trim())
      return runtimeUrl.trim();
    if (defaultUrl)
      return defaultUrl;
    if (typeof globalThis.location !== "undefined" && globalThis.location.host) {
      const proto = globalThis.location.protocol === "https:" ? "wss:" : "ws:";
      return `${proto}//${globalThis.location.host}/rpc`;
    }
    return "ws://localhost:8000/rpc";
  }
  function getConnection(url, ns, db) {
    let conn = connectionPool.get(url);
    if (!conn) {
      conn = {
        url,
        ws: null,
        connected: false,
        ready: false,
        connectPromise: null,
        ns,
        db,
        reconnectAttempts: 0,
        reconnectTimer: null,
        subscriptions: /* @__PURE__ */ new Set()
      };
      connectionPool.set(url, conn);
    }
    return conn;
  }
  function sendRequest(ws, method, params = []) {
    return new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`WebSocket is not open for method "${method}"`));
        return;
      }
      const id = String(++requestId);
      const timer = setTimeout(() => {
        if (pendingRequests.has(id)) {
          pendingRequests.delete(id);
          reject(new Error(`RPC request "${method}" timed out`));
        }
      }, 3e4);
      pendingRequests.set(id, { ws, resolve, reject, timer });
      const payload = JSON.stringify({
        id,
        method,
        params
      });
      ws.send(payload);
    });
  }
  function dispatchLiveNotification(notif) {
    const sub = liveQueries.get(notif.id);
    if (!sub || sub.closed)
      return;
    if (sub.buffering) {
      sub.buffer.push(notif);
    } else {
      sub.onEvent(notif);
      if (typeof notif.commit_pos === "string" && notif.commit_pos.length > 0) {
        sub.lastCommitPos = notif.commit_pos;
      }
    }
  }
  function scheduleReconnect(conn) {
    if (conn.subscriptions.size === 0 || conn.reconnectTimer !== null)
      return;
    const delayMs = Math.min(15e3, 500 * Math.pow(2, conn.reconnectAttempts));
    conn.reconnectAttempts++;
    conn.reconnectTimer = setTimeout(async () => {
      conn.reconnectTimer = null;
      if (conn.subscriptions.size === 0)
        return;
      try {
        await connect(conn.url, conn.ns, conn.db);
        conn.reconnectAttempts = 0;
        await restoreSubscriptions(conn);
      } catch {
        scheduleReconnect(conn);
      }
    }, delayMs);
  }
  function connect(url, ns, db) {
    const targetNs = ns || defaultNs;
    const targetDb = db || defaultDb;
    const conn = getConnection(url, targetNs, targetDb);
    if (conn.ready && conn.ws && conn.ws.readyState === WebSocket.OPEN) {
      if (conn.ns !== targetNs || conn.db !== targetDb) {
        return sendRequest(conn.ws, "use", [targetNs, targetDb]).then(() => {
          conn.ns = targetNs;
          conn.db = targetDb;
          return true;
        });
      }
      return Promise.resolve(true);
    }
    if (conn.connectPromise) {
      return conn.connectPromise;
    }
    conn.connectPromise = new Promise((resolve, reject) => {
      if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.close();
      }
      let settled = false;
      const settleResolve = (val) => {
        if (!settled) {
          settled = true;
          conn.connectPromise = null;
          resolve(val);
        }
      };
      const settleReject = (err) => {
        if (!settled) {
          settled = true;
          conn.connectPromise = null;
          reject(err);
        }
      };
      const ws = new WebSocket(url);
      conn.ws = ws;
      conn.connected = false;
      conn.ready = false;
      ws.onopen = async () => {
        conn.connected = true;
        try {
          if (authToken) {
            await sendRequest(ws, "authenticate", [authToken]);
          }
          if (targetNs || targetDb) {
            await sendRequest(ws, "use", [targetNs, targetDb]);
            conn.ns = targetNs;
            conn.db = targetDb;
          }
          conn.ready = true;
          conn.reconnectAttempts = 0;
          settleResolve(true);
        } catch (err) {
          conn.ready = false;
          try {
            ws.close();
          } catch {
          }
          settleReject(err instanceof Error ? err : new Error(errMsg(err)));
        }
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
          if (msg.id !== void 0 && msg.id !== null) {
            const reqKey = String(msg.id);
            const pending = pendingRequests.get(reqKey);
            if (pending) {
              clearTimeout(pending.timer);
              pendingRequests.delete(reqKey);
              if (msg.error) {
                pending.reject(new Error(msg.error.message || "RPC error"));
              } else {
                pending.resolve(msg.result);
              }
              return;
            }
          }
          if ((msg.id === void 0 || msg.id === null) && msg.result && typeof msg.result === "object" && typeof msg.result.id === "string" && typeof msg.result.action === "string") {
            dispatchLiveNotification({
              id: msg.result.id,
              action: msg.result.action.toUpperCase(),
              result: msg.result.result,
              commit_pos: typeof msg.result.commit_pos === "string" ? msg.result.commit_pos : void 0,
              replay: typeof msg.result.replay === "boolean" ? msg.result.replay : void 0
            });
            return;
          }
          if (msg.method === "notify" && Array.isArray(msg.params) && msg.params[0]) {
            const n = msg.params[0];
            if (typeof n.id === "string") {
              dispatchLiveNotification({
                id: n.id,
                action: String(n.action || "UPDATE").toUpperCase(),
                result: n.result,
                commit_pos: typeof n.commit_pos === "string" ? n.commit_pos : void 0,
                replay: typeof n.replay === "boolean" ? n.replay : void 0
              });
            }
          }
        } catch (e) {
          console.error("[UX SQL] Failed to parse WebSocket message:", e);
        }
      };
      ws.onerror = () => {
        conn.connected = false;
        conn.ready = false;
        settleReject(new Error(`WebSocket connection failed (${url})`));
      };
      ws.onclose = () => {
        const wasCurrent = conn.ws === ws;
        if (wasCurrent) {
          conn.connected = false;
          conn.ready = false;
          conn.ws = null;
        }
        for (const [id, pending] of Array.from(pendingRequests.entries())) {
          if (pending.ws === ws) {
            clearTimeout(pending.timer);
            pendingRequests.delete(id);
            pending.reject(new Error("WebSocket connection closed"));
          }
        }
        settleReject(new Error("WebSocket connection closed during handshake"));
        if (wasCurrent && conn.subscriptions.size > 0) {
          for (const sub of conn.subscriptions) {
            if (!sub.closed)
              sub.onStatus("reconnecting");
          }
          scheduleReconnect(conn);
        }
      };
    });
    return conn.connectPromise;
  }
  function extractQueryRows(rpcResult) {
    if (Array.isArray(rpcResult)) {
      const first = rpcResult[0];
      if (first && typeof first === "object" && "status" in first && "result" in first) {
        if (first.status && first.status !== "OK") {
          throw new Error(typeof first.result === "string" ? first.result : `Query failed (${first.status})`);
        }
        return Array.isArray(first.result) ? first.result : first.result !== void 0 && first.result !== null ? [first.result] : [];
      }
      return rpcResult;
    }
    return rpcResult !== void 0 && rpcResult !== null ? [rpcResult] : [];
  }
  function recordKey(row) {
    if (row && typeof row === "object" && "id" in row) {
      const id = row.id;
      if (id !== void 0 && id !== null)
        return String(id);
    }
    return null;
  }
  function applyLiveEventToRows(rows, event) {
    const action = event.action.toUpperCase();
    const payload = event.result;
    const key = recordKey(payload);
    if (action === "DELETE") {
      if (key !== null) {
        return rows.filter((r) => recordKey(r) !== key);
      }
      if (typeof payload === "string") {
        return rows.filter((r) => recordKey(r) !== payload);
      }
      return rows;
    }
    if (action === "CREATE" || action === "UPDATE") {
      if (key !== null) {
        const idx = rows.findIndex((r) => recordKey(r) === key);
        if (idx >= 0) {
          const next = rows.slice();
          next[idx] = payload;
          return next;
        }
        return [...rows, payload];
      }
      return payload !== void 0 ? [...rows, payload] : rows;
    }
    return rows;
  }
  function parseLiveTableAndSeed(query) {
    const trimmed = query.trim();
    const seedSql = trimmed.replace(/^LIVE\s+/i, "");
    const tableMatch = seedSql.match(/\bFROM\s+([a-zA-Z0-9_:`-]+)/i);
    const table = tableMatch ? tableMatch[1].replace(/`/g, "") : "";
    if (!table) {
      throw new Error(`Unable to determine table name from LIVE query: "${query}"`);
    }
    return { table, seedSql };
  }
  async function activateSubscription(conn, sub) {
    if (sub.closed)
      return "";
    await connect(conn.url, sub.ns, sub.db);
    if (!conn.ws || conn.ws.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket unavailable for LIVE subscription");
    }
    if (sub.liveId) {
      liveQueries.delete(sub.liveId);
      sub.liveId = null;
    }
    sub.buffering = true;
    sub.buffer.length = 0;
    let resumedViaCursor = false;
    let liveIdRaw;
    if (sub.lastCommitPos && sub.seeded) {
      try {
        liveIdRaw = await sendRequest(conn.ws, "live", [
          sub.table,
          { since_commit_pos: sub.lastCommitPos }
        ]);
        resumedViaCursor = true;
      } catch {
        resumedViaCursor = false;
        sub.lastCommitPos = null;
        liveIdRaw = await sendRequest(conn.ws, "live", [sub.table]);
      }
    } else {
      liveIdRaw = await sendRequest(conn.ws, "live", [sub.table]);
    }
    const liveId = typeof liveIdRaw === "string" ? liveIdRaw : String(liveIdRaw || "");
    if (!liveId) {
      sub.buffering = false;
      throw new Error(`LIVE subscription on "${sub.table}" did not return a subscription ID`);
    }
    if (sub.closed) {
      try {
        await sendRequest(conn.ws, "kill", [liveId]);
      } catch {
      }
      return "";
    }
    sub.liveId = liveId;
    liveQueries.set(liveId, sub);
    if (resumedViaCursor) {
      const queued = sub.buffer.splice(0, sub.buffer.length);
      sub.buffering = false;
      for (const ev of queued) {
        if (!sub.closed) {
          sub.onEvent(ev);
          if (typeof ev.commit_pos === "string" && ev.commit_pos.length > 0) {
            sub.lastCommitPos = ev.commit_pos;
          }
        }
      }
      if (!sub.closed) {
        sub.onStatus("live", null);
      }
      return liveId;
    }
    const seedResp = await sendRequest(conn.ws, "query", [sub.seedSql, sub.vars || {}]);
    let rows = extractQueryRows(seedResp);
    sub.seeded = true;
    let processedCursor = sub.lastCommitPos;
    for (const bufferedEvent of sub.buffer) {
      rows = applyLiveEventToRows(rows, bufferedEvent);
      if (typeof bufferedEvent.commit_pos === "string" && bufferedEvent.commit_pos.length > 0) {
        processedCursor = bufferedEvent.commit_pos;
      }
    }
    sub.buffer.length = 0;
    sub.buffering = false;
    if (!sub.closed) {
      sub.onRows(rows, processedCursor);
      sub.lastCommitPos = processedCursor;
      sub.onStatus("live", null);
    }
    return liveId;
  }
  async function restoreSubscriptions(conn) {
    for (const sub of Array.from(conn.subscriptions)) {
      if (sub.closed) {
        conn.subscriptions.delete(sub);
        continue;
      }
      try {
        await activateSubscription(conn, sub);
      } catch (err) {
        sub.onStatus("error", errMsg(err));
      }
    }
  }
  async function executeQuery(url, query, vars, ns, db) {
    await connect(url, ns, db);
    const conn = getConnection(url, ns || defaultNs, db || defaultDb);
    return sendRequest(conn.ws, "query", [query, vars || {}]);
  }
  async function unsubscribeLive(sub) {
    if (sub.closed)
      return;
    sub.closed = true;
    sub.buffering = false;
    sub.buffer.length = 0;
    const conn = connectionPool.get(sub.url);
    if (conn) {
      conn.subscriptions.delete(sub);
      if (conn.subscriptions.size === 0 && conn.reconnectTimer !== null) {
        clearTimeout(conn.reconnectTimer);
        conn.reconnectTimer = null;
      }
    }
    const liveId = sub.liveId;
    sub.liveId = null;
    if (liveId) {
      liveQueries.delete(liveId);
      if (conn?.ws && conn.ready && conn.ws.readyState === WebSocket.OPEN) {
        try {
          await sendRequest(conn.ws, "kill", [liveId]);
        } catch {
        }
      }
    }
  }
  function configureSqlClient(config) {
    if (config.url !== void 0)
      defaultUrl = config.url;
    if (config.namespace !== void 0)
      defaultNs = config.namespace;
    if (config.database !== void 0)
      defaultDb = config.database;
    if (config.token !== void 0)
      authToken = config.token;
  }
  function syncNumericFieldsToHeap(rows, numericFields) {
    if (numericFields.length === 0)
      return;
    rows.forEach((row, idx) => {
      if (row && typeof row === "object") {
        const rec = row;
        numericFields.forEach((field) => {
          if (typeof rec[field] === "number") {
            heap.setNumeric(`${field}_${idx}`, rec[field]);
          }
        });
      }
    });
  }
  function sqlSprite(runtime) {
    return async (query, vars, opts) => {
      const url = opts?.url || resolveDefaultUrl(runtime);
      const ns = opts?.namespace || runtime.config?.sqlNs || defaultNs;
      const db = opts?.database || runtime.config?.sqlDb || defaultDb;
      const isLive = /^LIVE\s+/i.test(query.trim());
      let activeSub = null;
      const result = runtime.reactive({
        data: [],
        status: isLive ? "connecting" : "loading",
        error: null,
        liveId: null,
        lastCommitPos: opts?.sinceCommitPos || null,
        unsubscribe: async () => {
          if (activeSub) {
            await unsubscribeLive(activeSub);
            result.liveId = null;
            result.status = "closed";
          }
        }
      });
      try {
        if (isLive) {
          const numericFields = [];
          const fieldMatch = query.match(/SELECT\s+(.+?)\s+FROM/i);
          if (fieldMatch) {
            fieldMatch[1].split(",").map((f) => f.trim()).forEach((f) => {
              if (f !== "*" && !f.includes("(")) {
                const fieldName = f.split(/\s+AS\s+/i).pop()?.trim() || f.trim();
                if (/_id|_count|_at|_time|_amount|_price|_qty$/.test(fieldName.toLowerCase())) {
                  numericFields.push(fieldName);
                  heap.allocateNumeric(fieldName);
                }
              }
            });
          }
          const { table, seedSql } = parseLiveTableAndSeed(query);
          const conn = getConnection(url, ns, db);
          const sub = {
            url,
            ns,
            db,
            table,
            seedSql,
            vars,
            liveId: null,
            lastCommitPos: opts?.sinceCommitPos || null,
            seeded: Boolean(opts?.sinceCommitPos),
            buffering: true,
            buffer: [],
            closed: false,
            onRows: (rows, commitPos) => {
              syncNumericFieldsToHeap(rows, numericFields);
              result.data = rows;
              result.lastCommitPos = commitPos ?? sub.lastCommitPos;
            },
            onEvent: (event) => {
              const next = applyLiveEventToRows(result.data, event);
              syncNumericFieldsToHeap(next, numericFields);
              result.data = next;
              if (event.commit_pos)
                result.lastCommitPos = event.commit_pos;
              result.status = "live";
            },
            onStatus: (status, error) => {
              result.status = status;
              if (error !== void 0)
                result.error = error;
            }
          };
          activeSub = sub;
          conn.subscriptions.add(sub);
          if (typeof runtime.onEffectCleanup === "function") {
            runtime.onEffectCleanup(() => {
              void unsubscribeLive(sub);
            });
          }
          const liveId = await activateSubscription(conn, sub);
          result.liveId = liveId || null;
        } else {
          const response = await executeQuery(url, query, vars, ns, db);
          const queryResult = extractQueryRows(response);
          if (Array.isArray(queryResult) && queryResult.length > 10) {
            const sample = queryResult[0];
            if (sample && typeof sample === "object") {
              const keys = Object.keys(sample);
              const numericCount = keys.filter((k) => typeof sample[k] === "number").length;
              if (keys.length > 0 && numericCount / keys.length >= 0.5) {
                const numKeys = keys.filter((k) => typeof sample[k] === "number");
                numKeys.forEach((k) => heap.allocateNumeric(k));
                syncNumericFieldsToHeap(queryResult, numKeys);
              }
            }
          }
          result.data = queryResult;
          result.status = "ready";
        }
      } catch (err) {
        result.error = errMsg(err);
        result.status = "error";
      }
      return result;
    };
  }
  function resetSqlConnections() {
    for (const [, conn] of connectionPool.entries()) {
      if (conn.reconnectTimer !== null) {
        clearTimeout(conn.reconnectTimer);
        conn.reconnectTimer = null;
      }
      for (const sub of conn.subscriptions) {
        sub.closed = true;
        if (sub.liveId) {
          liveQueries.delete(sub.liveId);
        }
      }
      conn.subscriptions.clear();
      try {
        conn.ws?.close(1e3, "auth-changed");
      } catch {
      }
    }
    connectionPool.clear();
  }
  var authListenerBound = false;
  function ensureAuthChangeListener() {
    if (authListenerBound || typeof window === "undefined")
      return;
    authListenerBound = true;
    window.addEventListener("nexus:auth-changed", () => {
      resetSqlConnections();
    });
  }
  var sqlSpriteModule = {
    name: "sql",
    key: "$sql",
    sprites: (runtime) => {
      ensureAuthChangeListener();
      return sqlSprite(runtime);
    }
  };
  var sql_default = sqlSpriteModule;

  // ux/src/modules/sprites/svg.ts
  var svg_exports = {};
  __export(svg_exports, {
    default: () => svg_default,
    svgModule: () => svgModule
  });
  var svgModule = {
    name: "svg",
    key: "$svg",
    sprites: (context) => {
      const generators = {
        straight: (x1, y1, x2, y2) => `M ${x1} ${y1} L ${x2} ${y2}`,
        bezier: (x1, y1, x2, y2) => {
          const dx = Math.abs(x1 - x2) / 2;
          return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
        },
        step: (x1, y1, x2, y2) => {
          const mx = x1 + (x2 - x1) / 2;
          return `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`;
        }
      };
      return {
        /**
         * Connects two elements with a reactive SVG path.
         */
        connect: (elA, elB, options = {}) => {
          const type = options.type || "bezier";
          let rafId = 0;
          let stopped = false;
          const disconnect = () => {
            stopped = true;
            if (rafId && typeof cancelAnimationFrame === "function") {
              cancelAnimationFrame(rafId);
              rafId = 0;
            }
          };
          const pathData = reactive({ d: "", disconnect });
          const update = () => {
            if (!elA || !elB)
              return;
            try {
              const rA = typeof elA.getBoundingClientRect === "function" ? elA.getBoundingClientRect() : null;
              const rB = typeof elB.getBoundingClientRect === "function" ? elB.getBoundingClientRect() : null;
              if (!rA || !rB)
                return;
              const x1 = rA.left + rA.width / 2;
              const y1 = rA.top + rA.height / 2;
              const x2 = rB.left + rB.width / 2;
              const y2 = rB.top + rB.height / 2;
              const generator = generators[type] || generators.bezier;
              pathData.d = generator(x1, y1, x2, y2);
            } catch (e) {
            }
          };
          const ticker = () => {
            if (stopped || !elA?.isConnected || !elB?.isConnected) {
              disconnect();
              return;
            }
            update();
            if (!stopped && typeof requestAnimationFrame === "function") {
              rafId = requestAnimationFrame(ticker);
            }
          };
          update();
          if (!stopped && elA?.isConnected && elB?.isConnected && typeof requestAnimationFrame === "function") {
            rafId = requestAnimationFrame(ticker);
          }
          return pathData;
        },
        /**
         * Generates a reactive path string from a point array.
         */
        path: (points, closed = false) => {
          if (points.length < 2)
            return "";
          let d = `M ${points[0].x} ${points[0].y}`;
          for (let i = 1; i < points.length; i++) {
            d += ` L ${points[i].x} ${points[i].y}`;
          }
          if (closed)
            d += " Z";
          return d;
        },
        /**
         * Animates any SVG attribute using native WAAPI.
         */
        animate: (el, keyframes, options) => {
          return el.animate(keyframes, options);
        },
        /**
         * Pulse an element using a native scale transform.
         */
        pulse: (el, options = {}) => {
          return el.animate([
            { transform: "scale(1)" },
            { transform: `scale(${options.scale || 1.1})` },
            { transform: "scale(1)" }
          ], {
            duration: options.duration || 1e3,
            iterations: Infinity,
            easing: "ease-in-out"
          });
        },
        /**
         * Morph one path into another.
         * Uses path() notation for WAAPI support in modern browsers.
         */
        morph: (el, targetD, options = {}) => {
          const currentD = el.getAttribute("d") || "";
          return el.animate([
            { d: `path("${currentD}")` },
            { d: `path("${targetD}")` }
          ], {
            duration: options.duration || 500,
            easing: options.easing || "ease-in-out",
            fill: "forwards"
          });
        }
      };
    }
  };
  var svg_default = svgModule;

  // ux/src/modules/sprites/sw.ts
  var sw_exports = {};
  __export(sw_exports, {
    createSwApi: () => createSwApi,
    default: () => sw_default,
    swSpriteModule: () => swSpriteModule
  });
  init_debug();
  function createSwApi(runtime) {
    const state = runtime.reactive({
      status: "idle",
      controller: null,
      registration: null,
      error: null,
      updateAvailable: false
    });
    if (hasServiceWorker()) {
      const sw = navigator.serviceWorker;
      if (sw.controller) {
        state.status = "active";
        state.controller = sw.controller;
      }
      sw.addEventListener("controllerchange", () => {
        state.controller = sw.controller;
        state.status = sw.controller ? "active" : "idle";
      });
      sw.addEventListener("message", (event) => {
        const target = document.body || document.documentElement;
        target?.dispatchEvent(new CustomEvent("sw:message", { bubbles: true, cancelable: true, detail: event.data }));
      });
    }
    return {
      /**
       * Reactive status of the service worker.
       */
      get status() {
        return state.status;
      },
      /**
       * Reactive reference to the active controller.
       */
      get controller() {
        return state.controller;
      },
      /**
       * Whether an update is waiting to be activated.
       */
      get updateAvailable() {
        return state.updateAvailable;
      },
      /**
       * Register a service worker.
       * Returns reactive { status, error } container.
       */
      register(scriptURL, options) {
        const op = createPwaAsyncOp(runtime);
        if (!hasServiceWorker()) {
          op.error = "Service Worker API not available";
          op.status = "error";
          return op;
        }
        state.status = "registering";
        (async () => {
          try {
            const registration = await navigator.serviceWorker.register(scriptURL, options);
            state.registration = registration;
            if (registration.waiting) {
              state.updateAvailable = true;
              state.status = "waiting";
            }
            registration.addEventListener("updatefound", () => {
              const installing = registration.installing;
              if (installing) {
                installing.addEventListener("statechange", () => {
                  if (installing.state === "installed") {
                    if (navigator.serviceWorker.controller) {
                      state.updateAvailable = true;
                      state.status = "waiting";
                    } else {
                      state.status = "active";
                    }
                  }
                });
              }
            });
            op.status = "done";
          } catch (e) {
            op.error = errMsg(e);
            op.status = "error";
            state.error = op.error;
            state.status = "error";
          }
        })();
        return op;
      },
      /**
       * Check for service worker updates.
       */
      update() {
        if (!state.registration) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No service worker registered" });
        }
        return runPwaOp(runtime, () => state.registration.update());
      },
      /**
       * Unregister the active service worker.
       */
      unregister() {
        if (!state.registration) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No service worker registered" });
        }
        return runPwaOp(runtime, async () => {
          const success = await state.registration.unregister();
          if (success) {
            state.status = "idle";
            state.controller = null;
            state.registration = null;
            state.updateAvailable = false;
          }
        });
      },
      /**
       * Send a message to the active service worker.
       */
      postMessage(data) {
        if (state.controller) {
          state.controller.postMessage(data);
        }
      },
      /**
       * Skip waiting — activate the waiting worker immediately.
       */
      skipWaiting() {
        if (state.registration?.waiting) {
          state.registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }
      }
    };
  }
  var swSpriteModule = {
    name: "sw",
    key: "$sw",
    sprites: (runtime) => createSwApi(runtime)
  };
  var sw_default = swSpriteModule;

  // ux/src/modules/scopes/auth.ts
  var auth_exports = {};
  __export(auth_exports, {
    authScope: () => authScope,
    authScopeModule: () => authScopeModule,
    default: () => auth_default,
    scopeRule: () => scopeRule
  });
  function dispatchAuthChanged(authenticated, actor) {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("nexus:auth-changed", { detail: { authenticated, actor } }));
    }
  }
  function clearAuthState() {
    authScope.user = null;
    authScope.actor = null;
    authScope.level = "anonymous";
    authScope.isAuthenticated = false;
    authScope.roles = [];
    authScope.capabilities = [];
  }
  async function submitAuth(endpoint, payload, validate, label, markInitialized) {
    if (typeof fetch !== "function")
      return false;
    authScope.loading = true;
    authScope.error = null;
    try {
      const err = validate(payload);
      if (err) {
        authScope.error = err;
        return false;
      }
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify(payload)
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        authScope.error = body?.details || `${label} failed (${res.status})`;
        return false;
      }
      if (markInitialized)
        authScope.initialized = true;
      const identity = await authScope.refresh();
      const ok = Boolean(identity?.authenticated);
      if (!ok) {
        if (!markInitialized)
          authScope.error = "Session could not be verified after sign-in";
        return false;
      }
      dispatchAuthChanged(true, authScope.actor);
      return true;
    } catch (e) {
      authScope.error = e instanceof Error ? e.message : `Network error during ${label.toLowerCase()}`;
      return false;
    } finally {
      authScope.loading = false;
    }
  }
  var authScope = reactive({
    user: null,
    actor: null,
    identity_id: null,
    org_id: null,
    level: "anonymous",
    isAuthenticated: false,
    roles: [],
    capabilities: [],
    permissions: [],
    authorized_orgs: [],
    token: null,
    loading: false,
    hydrated: false,
    initialized: true,
    error: null,
    endpoint: "/_nexus/auth/me",
    setupStatusEndpoint: "/_nexus/setup/status",
    bootstrapEndpoint: "/_nexus/setup/bootstrap",
    signinEndpoint: "/signin",
    signoutEndpoint: "/signout",
    hasRole: (role) => {
      const target = String(role || "").trim().toUpperCase();
      if (!target)
        return false;
      return (authScope.roles || []).some((r) => String(r).toUpperCase() === target);
    },
    can: (capability) => {
      const target = String(capability || "").trim().toLowerCase();
      if (!target)
        return false;
      return (authScope.capabilities || []).some((c) => String(c).toLowerCase() === target);
    },
    hasPermission: (permission) => {
      const target = String(permission || "").trim().toLowerCase();
      if (!target)
        return false;
      if ((authScope.roles || []).some((r) => String(r).toUpperCase() === "OWNER"))
        return true;
      return (authScope.permissions || []).some((p) => {
        const lp = String(p).toLowerCase();
        return lp === "*" || lp === target;
      });
    },
    refresh: async () => {
      if (typeof fetch !== "function") {
        authScope.hydrated = true;
        return null;
      }
      authScope.loading = true;
      try {
        const res = await fetch(authScope.endpoint, {
          method: "GET",
          credentials: "same-origin",
          headers: { "Accept": "application/json" }
        });
        if (!res.ok) {
          clearAuthState();
          authScope.hydrated = true;
          return null;
        }
        const data = await res.json();
        if (data && data.authenticated) {
          const roles = Array.isArray(data.roles) ? data.roles.map(String) : [];
          const capabilities = Array.isArray(data.capabilities) ? data.capabilities.map(String) : [];
          const permissions = Array.isArray(data.permissions) ? data.permissions.map(String) : [];
          const authorized_orgs = Array.isArray(data.authorized_orgs) ? data.authorized_orgs : [];
          const actor = data.actor ? String(data.actor) : null;
          const identity_id = data.identity_id ? String(data.identity_id) : actor;
          const org_id = data.org_id ? String(data.org_id) : "default";
          const level = data.level ? String(data.level) : "database";
          authScope.actor = actor;
          authScope.identity_id = identity_id;
          authScope.org_id = org_id;
          authScope.level = level;
          authScope.roles = roles;
          authScope.capabilities = capabilities;
          authScope.permissions = permissions;
          authScope.authorized_orgs = authorized_orgs;
          authScope.isAuthenticated = true;
          authScope.user = {
            actor,
            identity_id,
            org_id,
            name: actor,
            level,
            ns: data.ns || "nexus",
            db: data.db || "system",
            roles,
            capabilities,
            permissions,
            authorized_orgs
          };
          authScope.error = null;
          authScope.hydrated = true;
          return {
            authenticated: true,
            actor,
            identity_id,
            org_id,
            level,
            ns: data.ns,
            db: data.db,
            roles,
            capabilities,
            permissions,
            authorized_orgs
          };
        }
        clearAuthState();
        try {
          const setupRes = await fetch(authScope.setupStatusEndpoint, {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
          });
          if (setupRes.ok) {
            const setupData = await setupRes.json().catch(() => ({}));
            if (typeof setupData?.initialized === "boolean") {
              authScope.initialized = setupData.initialized;
            }
          }
        } catch {
        }
        authScope.hydrated = true;
        return {
          authenticated: false,
          actor: null,
          level: "anonymous",
          roles: [],
          capabilities: []
        };
      } catch {
        clearAuthState();
        authScope.hydrated = true;
        return null;
      } finally {
        authScope.loading = false;
      }
    },
    bootstrap: (credentials) => submitAuth(
      authScope.bootstrapEndpoint,
      { user: (credentials?.user || "").trim(), pass: credentials?.pass || "" },
      (p) => !p.user || String(p.pass).length < 4 ? "Username and password (min 4 chars) are required" : null,
      "Setup",
      true
    ),
    signin: (credentials) => submitAuth(
      authScope.signinEndpoint,
      { user: (credentials?.user || "").trim(), pass: credentials?.pass || "", ns: credentials?.ns || "nexus", db: credentials?.db || "system" },
      (p) => !p.user || !p.pass ? "Username and password are required" : null,
      "Sign-in",
      false
    ),
    signout: async () => {
      if (typeof fetch === "function") {
        try {
          await fetch(authScope.signoutEndpoint, { method: "POST", credentials: "same-origin" });
        } catch {
        }
      }
      clearAuthState();
      authScope.token = null;
      authScope.error = null;
      dispatchAuthChanged(false, null);
    },
    // Backwards-compatible local helpers for offline labs/tests
    login: (userData) => {
      const roles = Array.isArray(userData?.roles) ? userData.roles.map(String) : [];
      const capabilities = Array.isArray(userData?.capabilities) ? userData.capabilities.map(String) : [];
      authScope.user = userData;
      authScope.actor = String(userData?.actor || userData?.name || userData?.email || "user");
      authScope.isAuthenticated = true;
      authScope.roles = roles;
      authScope.capabilities = capabilities;
      authScope.hydrated = true;
    },
    logout: () => {
      void authScope.signout();
    }
  });
  var scopeRule = (q, body) => {
    const query = String(q || "").trim();
    if (query === "isAuthenticated" || query === "authenticated") {
      return authScope.isAuthenticated ? body() : void 0;
    }
    if (query === "anonymous" || query === "!isAuthenticated") {
      return !authScope.isAuthenticated ? body() : void 0;
    }
    if (authScope.hasRole(query) || authScope.can(query)) {
      return body();
    }
    return void 0;
  };
  var bootHydrationScheduled = false;
  var authScopeModule = {
    name: "auth",
    rule: "auth",
    scopeRule,
    onRegister: () => {
      registerScopeProvider("$auth", () => authScope);
      if (!bootHydrationScheduled && typeof window !== "undefined" && typeof fetch === "function") {
        bootHydrationScheduled = true;
        void authScope.refresh();
      }
    }
  };
  var auth_default = authScopeModule;

  // ux/src/modules/scopes/container.ts
  var container_exports = {};
  __export(container_exports, {
    containerScopeModule: () => containerScopeModule,
    default: () => container_default,
    dispose: () => dispose2,
    getContainerSignal: () => getContainerSignal,
    scopeRule: () => scopeRule3
  });
  init_consts();

  // ux/src/engine/observers.ts
  var registry = /* @__PURE__ */ new Map();
  function registerObserver(name, module) {
    registry.set(name, {
      module,
      activeCleanups: /* @__PURE__ */ new Map()
    });
  }
  function attachObserver(name, el, runtime) {
    const entry = registry.get(name);
    if (!entry)
      return void 0;
    for (const existing of entry.activeCleanups.keys()) {
      if (existing === el || existing.contains(el))
        return void 0;
    }
    for (const [existing, existingCleanup] of Array.from(entry.activeCleanups.entries())) {
      if (el.contains(existing)) {
        existingCleanup();
        entry.activeCleanups.delete(existing);
      }
    }
    const cleanup = entry.module.observe(el, runtime);
    if (cleanup) {
      entry.activeCleanups.set(el, cleanup);
      return () => {
        cleanup();
        entry.activeCleanups.delete(el);
      };
    }
    return void 0;
  }
  var sharedResizeObserver = null;
  var resizeCallbacks = /* @__PURE__ */ new Map();
  function ensureSharedResizeObserver() {
    if (sharedResizeObserver)
      return sharedResizeObserver;
    if (typeof ResizeObserver === "undefined")
      return null;
    sharedResizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cbs = resizeCallbacks.get(entry.target);
        if (!cbs)
          continue;
        for (const cb of cbs) {
          try {
            cb(entry);
          } catch {
          }
        }
      }
    });
    return sharedResizeObserver;
  }
  function observeElementResize(el, cb) {
    let set = resizeCallbacks.get(el);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      resizeCallbacks.set(el, set);
      ensureSharedResizeObserver()?.observe(el);
    }
    set.add(cb);
    return () => {
      const existing = resizeCallbacks.get(el);
      if (!existing)
        return;
      existing.delete(cb);
      if (existing.size === 0) {
        resizeCallbacks.delete(el);
        sharedResizeObserver?.unobserve(el);
      }
    };
  }
  function disposeObservers() {
    registry.forEach((entry) => {
      entry.activeCleanups.forEach((cleanup) => cleanup());
      entry.activeCleanups.clear();
    });
    registry.clear();
    if (sharedResizeObserver) {
      sharedResizeObserver.disconnect();
      sharedResizeObserver = null;
    }
    resizeCallbacks.clear();
  }

  // ux/src/modules/scopes/media.ts
  var media_exports = {};
  __export(media_exports, {
    default: () => media_default,
    dispose: () => dispose,
    getMediaSignal: () => getMediaSignal,
    mediaScopeModule: () => mediaScopeModule,
    scopeRule: () => scopeRule2
  });
  var mediaSignals = /* @__PURE__ */ new Map();
  var cleanupFns = [];
  function getMediaSignal(query) {
    if (mediaSignals.has(query)) {
      return mediaSignals.get(query);
    }
    if (typeof window === "undefined") {
      mediaSignals.set(query, computed(() => false));
      return mediaSignals.get(query);
    }
    const mql = globalThis.matchMedia(query);
    const s = ref(mql.matches);
    const listener = (e) => {
      s.value = e.matches;
    };
    mql.addEventListener("change", listener);
    cleanupFns.push(() => mql.removeEventListener("change", listener));
    mediaSignals.set(query, s);
    return s;
  }
  var scopeRule2 = (q, body) => getMediaSignal(q).value ? body() : void 0;
  function dispose() {
    disposeScope(cleanupFns);
  }
  var mediaScopeModule = {
    name: "media",
    rule: "media",
    scopeRule: scopeRule2
  };
  var media_default = mediaScopeModule;

  // ux/src/modules/scopes/container.ts
  function parseContainerQuery(query) {
    const out = [];
    const re = /\(\s*(min-width|max-width|width|min-height|max-height|height)\s*:\s*([0-9.]+)\s*(px|rem|em)?\s*\)/gi;
    let m;
    while ((m = re.exec(query)) !== null) {
      const prop = m[1].toLowerCase();
      const rawVal = parseFloat(m[2]);
      const unit = (m[3] || "px").toLowerCase();
      const px = unit === "rem" || unit === "em" ? rawVal * 16 : rawVal;
      const dim = prop.endsWith("height") ? "height" : "width";
      const op = prop.startsWith("min-") ? "min" : prop.startsWith("max-") ? "max" : "eq";
      out.push({ dim, op, px });
    }
    return out;
  }
  function evaluateConstraints(constraints, width, height) {
    if (constraints.length === 0)
      return false;
    for (const c of constraints) {
      const v = c.dim === "width" ? width : height;
      if (c.op === "min" && v < c.px)
        return false;
      if (c.op === "max" && v > c.px)
        return false;
      if (c.op === "eq" && Math.round(v) !== Math.round(c.px))
        return false;
    }
    return true;
  }
  var containerRegistry = /* @__PURE__ */ new WeakMap();
  var activeCleanups = /* @__PURE__ */ new Set();
  var getContainerSignal = (query, element) => {
    if (!element || !(element instanceof Element)) {
      return getMediaSignal(query);
    }
    let entry = containerRegistry.get(element);
    if (!entry) {
      const queries = /* @__PURE__ */ new Map();
      const unobserve = observeElementResize(element, (resizeEntry) => {
        const box = resizeEntry.contentRect;
        const w = box ? box.width : element.clientWidth || 0;
        const h = box ? box.height : element.clientHeight || 0;
        queries.forEach(({ constraints: constraints2, signal: signal2 }) => {
          const next = evaluateConstraints(constraints2, w, h);
          if (signal2.value !== next)
            signal2.value = next;
        });
      });
      const cleanup = () => {
        unobserve();
        containerRegistry.delete(element);
        activeCleanups.delete(cleanup);
      };
      activeCleanups.add(cleanup);
      const enhanced = element;
      if (!enhanced[CLEANUP_FUNCTIONS_KEY])
        enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
      enhanced[CLEANUP_FUNCTIONS_KEY].set("__containerScope__", cleanup);
      entry = { queries, unobserve: cleanup };
      containerRegistry.set(element, entry);
    }
    const existing = entry.queries.get(query);
    if (existing)
      return existing.signal;
    const constraints = parseContainerQuery(query);
    const rect = typeof element.getBoundingClientRect === "function" ? element.getBoundingClientRect() : null;
    const initW = rect?.width || element.clientWidth || 0;
    const initH = rect?.height || element.clientHeight || 0;
    const signal = ref(evaluateConstraints(constraints, initW, initH));
    entry.queries.set(query, { constraints, signal });
    return signal;
  };
  var dispose2 = () => {
    activeCleanups.forEach((fn) => fn());
    activeCleanups.clear();
  };
  var scopeRule3 = (q, body, el) => getContainerSignal(q, el).value ? body() : void 0;
  var containerScopeModule = {
    name: "container",
    rule: "container",
    scopeRule: scopeRule3
  };
  var container_default = containerScopeModule;

  // ux/src/modules/scopes/native.ts
  var native_exports = {};
  __export(native_exports, {
    NXHB_ABI_VERSION: () => NXHB_ABI_VERSION,
    NXHB_FLAG_BINARY: () => NXHB_FLAG_BINARY,
    NXHB_FLAG_JSON: () => NXHB_FLAG_JSON,
    NXHB_HEADER_SIZE: () => NXHB_HEADER_SIZE,
    NXHB_OP: () => NXHB_OP,
    decodeNxhbFrame: () => decodeNxhbFrame,
    default: () => native_default,
    encodeNxhbFrame: () => encodeNxhbFrame,
    nativeScope: () => nativeScope,
    nativeScopeModule: () => nativeScopeModule,
    nextNxhbReqId: () => nextNxhbReqId,
    scopeRule: () => scopeRule4
  });
  var NXHB_ABI_VERSION = 1;
  var NXHB_HEADER_SIZE = 24;
  var NXHB_FLAG_BINARY = 1 << 0;
  var NXHB_FLAG_JSON = 1 << 1;
  var NXHB_OP = {
    PING: 1,
    PLATFORM_CAPABILITIES: 2,
    PRESENT_NATIVE_UI: 3,
    INVOKE_OS_CAPABILITY: 4,
    COMMIT_UI_OPS: 5,
    LIST_PERIPHERALS: 6,
    CHECK_CONSENT: 7,
    AUTHORIZED_DB_QUERY: 8,
    NOTIFY_LIFECYCLE: 9,
    POLL_EVENTS: 10,
    VAULT_GENERATE_KEYS: 11,
    VAULT_SEAL: 12,
    VAULT_OPEN: 13,
    MESH_LIST_DEVICES: 14,
    MESH_ACQUIRE_PERIPHERAL_LEASE: 15,
    MESH_RELEASE_PERIPHERAL_LEASE: 16,
    MESH_SEND_DEVICE_FRAME: 17,
    MESH_RECV_DEVICE_FRAME: 18
  };
  var textEncoder = new TextEncoder();
  var textDecoder = new TextDecoder();
  var nextReqId = 1;
  function nextNxhbReqId() {
    const id = nextReqId;
    nextReqId = nextReqId >= 4294967294 ? 1 : nextReqId + 1;
    return id;
  }
  function encodeNxhbFrame(opcode, payload, flags, reqId) {
    const isRawBytes = payload instanceof Uint8Array;
    const payloadBytes = isRawBytes ? payload : textEncoder.encode(JSON.stringify(payload));
    const resolvedFlags = flags ?? (isRawBytes ? NXHB_FLAG_BINARY : NXHB_FLAG_JSON);
    const resolvedReqId = reqId ?? nextNxhbReqId();
    const out = new Uint8Array(NXHB_HEADER_SIZE + payloadBytes.byteLength);
    const view = new DataView(out.buffer);
    out[0] = 78;
    out[1] = 88;
    out[2] = 72;
    out[3] = 66;
    view.setUint16(4, NXHB_ABI_VERSION, true);
    view.setUint16(6, opcode, true);
    view.setUint32(8, 0, true);
    view.setUint32(12, resolvedReqId >>> 0, true);
    view.setUint32(16, payloadBytes.byteLength >>> 0, true);
    view.setUint32(20, resolvedFlags >>> 0, true);
    out.set(payloadBytes, NXHB_HEADER_SIZE);
    return out;
  }
  function decodeNxhbFrame(raw, expected) {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (bytes.byteLength < NXHB_HEADER_SIZE) {
      throw new Error(`Truncated NXHB frame header (${bytes.byteLength} < ${NXHB_HEADER_SIZE} bytes)`);
    }
    if (bytes[0] !== 78 || bytes[1] !== 88 || bytes[2] !== 72 || bytes[3] !== 66) {
      throw new Error("Invalid NXHB magic header");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const abiVersion = view.getUint16(4, true);
    if (abiVersion !== NXHB_ABI_VERSION) {
      throw new Error(`Unsupported NXHB ABI version ${abiVersion} (expected ${NXHB_ABI_VERSION})`);
    }
    const opcode = view.getUint16(6, true);
    const status = view.getUint32(8, true);
    const reqId = view.getUint32(12, true);
    const payloadLen = view.getUint32(16, true);
    const flags = view.getUint32(20, true);
    const expectedTotal = NXHB_HEADER_SIZE + payloadLen;
    if (bytes.byteLength < expectedTotal) {
      throw new Error(
        `Truncated NXHB payload: header declares ${payloadLen} bytes (${expectedTotal} total), received ${bytes.byteLength}`
      );
    }
    if (bytes.byteLength > expectedTotal) {
      throw new Error(
        `Unexpected trailing bytes in NXHB frame: expected ${expectedTotal} bytes, received ${bytes.byteLength}`
      );
    }
    if (expected?.opcode !== void 0 && opcode !== expected.opcode) {
      throw new Error(`NXHB opcode mismatch: expected ${expected.opcode}, received ${opcode}`);
    }
    if (expected?.reqId !== void 0 && reqId !== expected.reqId >>> 0) {
      throw new Error(`NXHB req_id mismatch: expected ${expected.reqId >>> 0}, received ${reqId}`);
    }
    return {
      abiVersion,
      opcode,
      status,
      reqId,
      flags,
      payload: bytes.subarray(NXHB_HEADER_SIZE, expectedTotal)
    };
  }
  var nativeScope = reactive({
    isPresent: false,
    platform: "web",
    bridge: null,
    cachedCapabilities: null,
    /**
     * Dispatch a binary `NXHB` v1 frame to the native Rust runtime and strictly enforce
     * header integrity, ABI version, exact length, and `(opcode, reqId)` correlation.
     */
    async dispatchFrame(opcode, payload = {}, flags) {
      const bridge = this.bridge;
      if (!bridge)
        return null;
      const reqId = nextNxhbReqId();
      const reqBytes = encodeNxhbFrame(opcode, payload, flags, reqId);
      if (typeof bridge.dispatchBinary === "function") {
        const respRaw = await bridge.dispatchBinary(reqBytes);
        return decodeNxhbFrame(respRaw, { opcode, reqId });
      }
      if (typeof bridge.binaryEndpoint === "string" && bridge.binaryEndpoint.length > 0) {
        const resp = await fetch(bridge.binaryEndpoint, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: reqBytes
        });
        if (!resp.ok) {
          throw new Error(`Native host binary endpoint returned HTTP ${resp.status}`);
        }
        const buf = await resp.arrayBuffer();
        return decodeNxhbFrame(buf, { opcode, reqId });
      }
      return null;
    },
    async capabilities() {
      if (this.bridge && typeof this.bridge.capabilities === "function") {
        const caps = await this.bridge.capabilities();
        this.cachedCapabilities = caps;
        return caps;
      }
      const res = await this._callNativeOrGateway(NXHB_OP.PLATFORM_CAPABILITIES, "platform.capabilities", {}, false);
      if (res) {
        this.cachedCapabilities = res;
        return res;
      }
      return {
        adapter_id: "browser-web-fallback",
        platform: "web",
        headless: false,
        native_ui: [],
        native_os_ops: []
      };
    },
    async _callNativeOrGateway(opcode, httpOp, payload, requireDataObj) {
      try {
        const frame = await this.dispatchFrame(opcode, payload);
        if (frame && frame.status === 0) {
          const parsed = JSON.parse(textDecoder.decode(frame.payload));
          if (requireDataObj) {
            if (parsed?.data && typeof parsed.data === "object")
              return parsed.data;
          } else {
            return parsed?.data ?? parsed;
          }
        }
      } catch {
      }
      try {
        const resp = await fetch("/_nexus/hardware/call", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: httpOp, payload })
        });
        if (resp.ok) {
          const json = await resp.json();
          if (requireDataObj) {
            if (json?.status === "ok" && json?.data)
              return json.data;
          } else {
            return json?.data ?? json;
          }
        }
      } catch {
      }
      return null;
    },
    async present(options) {
      const strategy = options.strategy ?? "auto";
      if (strategy === "web") {
        return {
          capability: options.capability,
          requested_strategy: "web",
          resolution: "html_fallback",
          cancelled: false,
          value: null,
          adapter_id: this.isPresent ? this.platform : "browser-web",
          platform: this.platform
        };
      }
      if (this.bridge && typeof this.bridge.present === "function") {
        return await this.bridge.present(options);
      }
      const reqPayload = {
        capability: options.capability,
        strategy,
        params: options.params ?? {},
        fallback_allowed: options.fallbackAllowed ?? true
      };
      const res = await this._callNativeOrGateway(NXHB_OP.PRESENT_NATIVE_UI, "ui.present", reqPayload, true);
      if (res)
        return res;
      const fallbackAllowed = options.fallbackAllowed ?? true;
      return {
        capability: options.capability,
        requested_strategy: strategy,
        resolution: strategy === "native" || !fallbackAllowed ? "unavailable" : "html_fallback",
        cancelled: false,
        value: null,
        adapter_id: "browser-web-fallback",
        platform: "web"
      };
    }
  });
  if (typeof window !== "undefined") {
    const win = window;
    if (win.nexusNative) {
      const native = win.nexusNative;
      nativeScope.isPresent = true;
      nativeScope.platform = typeof native.platform === "function" ? native.platform() : native.platform || "unknown";
      nativeScope.bridge = native;
    }
  }
  var scopeRule4 = (q, body) => {
    if (q === "isPresent")
      return nativeScope.isPresent ? body() : void 0;
    return nativeScope.platform === q ? body() : void 0;
  };
  var nativeScopeModule = {
    name: "native",
    rule: "native",
    onRegister() {
      registerScopeProvider("$native", () => nativeScope);
    },
    scopeRule: scopeRule4
  };
  var native_default = nativeScopeModule;

  // ux/src/modules/scopes/os.ts
  var os_exports = {};
  __export(os_exports, {
    default: () => os_default,
    dispose: () => dispose3,
    getOSScope: () => getOSScope,
    onGlobalInit: () => onGlobalInit,
    osScope: () => osScope,
    osScopeModule: () => osScopeModule,
    scopeRule: () => scopeRule5
  });
  var getOS = () => {
    if (typeof navigator === "undefined")
      return "unknown";
    const ua = navigator.userAgent;
    if (/Mac/.test(ua))
      return "macos";
    if (/Win/.test(ua))
      return "windows";
    if (/Linux/.test(ua))
      return "linux";
    if (/Android/.test(ua))
      return "android";
    if (/iPhone|iPad|iPod/.test(ua))
      return "ios";
    return "unknown";
  };
  var getTheme = () => {
    if (typeof window === "undefined")
      return "light";
    return globalThis.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };
  var getUserAgent = () => typeof navigator !== "undefined" ? navigator.userAgent : "";
  var osScope = reactive({
    platform: getOS(),
    theme: getTheme(),
    isMobile: /Android|iPhone|iPad|iPod/i.test(getUserAgent()),
    isDesktop: !/Android|iPhone|iPad|iPod/i.test(getUserAgent())
  });
  var cleanupFns2 = [];
  function onGlobalInit() {
    if (typeof window !== "undefined") {
      const mq = globalThis.matchMedia("(prefers-color-scheme: dark)");
      const onThemeChange = (e) => {
        osScope.theme = e.matches ? "dark" : "light";
      };
      mq.addEventListener("change", onThemeChange);
      cleanupFns2.push(() => mq.removeEventListener("change", onThemeChange));
    }
  }
  function getOSScope() {
    return osScope;
  }
  var scopeRule5 = (q, body) => {
    if (q in osScope)
      return osScope[q] ? body() : void 0;
    return osScope.platform === q ? body() : void 0;
  };
  function dispose3() {
    disposeScope(cleanupFns2);
  }
  var osScopeModule = {
    name: "os",
    rule: "os",
    onGlobalInit,
    scopeRule: scopeRule5
  };
  var os_default = osScopeModule;

  // ux/src/modules/scopes/view.ts
  var view_exports = {};
  __export(view_exports, {
    default: () => view_default,
    dispose: () => dispose4,
    onGlobalInit: () => onGlobalInit2,
    scopeRule: () => scopeRule6,
    viewScope: () => viewScope,
    viewScopeModule: () => viewScopeModule
  });
  var viewScope = reactive({
    width: typeof window !== "undefined" ? globalThis.innerWidth : 1024,
    height: typeof window !== "undefined" ? globalThis.innerHeight : 768,
    scrollX: typeof window !== "undefined" ? globalThis.scrollX : 0,
    scrollY: typeof window !== "undefined" ? globalThis.scrollY : 0,
    orientation: typeof window !== "undefined" && globalThis.screen.orientation ? globalThis.screen.orientation.type : "landscape-primary",
    devicePixelRatio: typeof window !== "undefined" ? globalThis.devicePixelRatio : 1,
    isPortrait: typeof window !== "undefined" ? globalThis.innerHeight > globalThis.innerWidth : false,
    isLandscape: typeof window !== "undefined" ? globalThis.innerWidth >= globalThis.innerHeight : true
  });
  var cleanupFns3 = [];
  var viewRafScheduled = false;
  function scheduleViewUpdate(apply) {
    if (viewRafScheduled)
      return;
    viewRafScheduled = true;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        viewRafScheduled = false;
        apply();
      });
    } else {
      queueMicrotask(() => {
        viewRafScheduled = false;
        apply();
      });
    }
  }
  function onGlobalInit2() {
    if (typeof window !== "undefined") {
      const updateView = () => {
        viewScope.width = globalThis.innerWidth;
        viewScope.height = globalThis.innerHeight;
        viewScope.scrollX = globalThis.scrollX;
        viewScope.scrollY = globalThis.scrollY;
        viewScope.isPortrait = globalThis.innerHeight > globalThis.innerWidth;
        viewScope.isLandscape = globalThis.innerWidth >= globalThis.innerHeight;
        viewScope.devicePixelRatio = globalThis.devicePixelRatio;
      };
      const updateViewCoalesced = () => scheduleViewUpdate(updateView);
      globalThis.addEventListener("resize", updateViewCoalesced);
      globalThis.addEventListener("scroll", updateViewCoalesced);
      cleanupFns3.push(
        () => globalThis.removeEventListener("resize", updateViewCoalesced),
        () => globalThis.removeEventListener("scroll", updateViewCoalesced)
      );
    }
    if (typeof window !== "undefined" && globalThis.screen.orientation) {
      const onOrientationChange = () => {
        viewScope.orientation = globalThis.screen.orientation.type;
      };
      globalThis.screen.orientation.addEventListener("change", onOrientationChange);
      cleanupFns3.push(() => globalThis.screen.orientation.removeEventListener("change", onOrientationChange));
    }
  }
  var scopeRule6 = (q, body) => {
    if (q in viewScope)
      return viewScope[q] ? body() : void 0;
    return void 0;
  };
  function dispose4() {
    disposeScope(cleanupFns3);
  }
  var viewScopeModule = {
    name: "view",
    rule: "view",
    onGlobalInit: onGlobalInit2,
    scopeRule: scopeRule6
  };
  var view_default = viewScopeModule;

  // ux/src/modules/modifiers/debounce.ts
  var debounce_exports = {};
  __export(debounce_exports, {
    debounceModifier: () => debounceModifier,
    default: () => debounce_default
  });
  init_consts();

  // ux/src/engine/utils/timer.ts
  init_consts();
  function getTimerMap(el) {
    let map = el[TIMER_MAP_KEY];
    if (!map) {
      map = /* @__PURE__ */ new Map();
      el[TIMER_MAP_KEY] = map;
    }
    return map;
  }
  function parseCommandArg(arg) {
    if (!arg)
      return {};
    const trimmed = arg.trim();
    const match = trimmed.match(/^([a-zA-Z]+)(?:\((.*)\))?$/i);
    if (match) {
      return {
        command: match[1].toLowerCase(),
        targetSelector: match[2]?.trim()
      };
    }
    return {};
  }
  function resolveTimerDuration(runtime, el, arg, defaultDuration) {
    if (!arg)
      return defaultDuration;
    if (arg.startsWith("#")) {
      const val = runtime.evaluate(el, arg);
      const num = typeof val === "number" ? val : parseInt(String(val), 10);
      return Number.isNaN(num) ? defaultDuration : num;
    }
    return parseInt(arg, 10) || defaultDuration;
  }
  function clearTimer(rec) {
    if (rec) {
      if (rec.cleanup) {
        rec.cleanup();
        rec.cleanup = void 0;
      }
      if (rec.timer !== null && rec.timer !== void 0) {
        clearTimeout(rec.timer);
        rec.timer = null;
      }
    }
  }
  function createTimerModifier(name, defaultDuration, executor, options) {
    return {
      name,
      handle: (payload, el, arg, runtime) => {
        const cmd = parseCommandArg(arg);
        if (cmd.command === "cancel" || cmd.command === "reset") {
          const handleCancel = () => {
            const targets = resolveTargetElements(el, cmd.targetSelector);
            targets.forEach((target) => {
              const map = getTimerMap(target);
              if (options?.onCancel) {
                options.onCancel(target, map);
              } else {
                const rec = map.get(name);
                if (rec) {
                  clearTimer(rec);
                  map.delete(name);
                }
              }
            });
          };
          if (typeof payload === "function") {
            return (e) => {
              handleCancel();
              return payload(e);
            };
          }
          return (...args) => {
            handleCancel();
            return typeof payload === "function" ? payload(...args) : payload;
          };
        }
        if (options?.supportsFlush && cmd.command === "flush") {
          const handleFlush = () => {
            const targets = resolveTargetElements(el, cmd.targetSelector);
            targets.forEach((target) => {
              const map = getTimerMap(target);
              const rec = map.get(name);
              if (rec) {
                clearTimer(rec);
                map.delete(name);
                if (rec.fn)
                  rec.fn();
              }
            });
          };
          if (typeof payload === "function") {
            return (e) => {
              handleFlush();
              return payload(e);
            };
          }
          return (...args) => {
            handleFlush();
            return typeof payload === "function" ? payload(...args) : payload;
          };
        }
        const wait = resolveTimerDuration(runtime, el, arg, defaultDuration);
        if (typeof payload === "function") {
          return (e) => {
            const map = getTimerMap(el);
            const rec = map.get(name) || { timer: null };
            executor(() => payload(e), wait, el, rec, map, e);
          };
        }
        if (options?.supportsNonFunctionPromise) {
          return (...args) => {
            return new Promise((resolve) => {
              const map = getTimerMap(el);
              const rec = map.get(name) || { timer: null };
              executor(
                () => resolve(typeof payload === "function" ? payload(...args) : payload),
                wait,
                el,
                rec,
                map
              );
            });
          };
        }
        return payload;
      }
    };
  }

  // ux/src/modules/modifiers/debounce.ts
  var debounceModifier = createTimerModifier(
    "debounce",
    DEFAULT_DEBOUNCE_TIME,
    (run, wait, _el, rec, map) => {
      clearTimer(rec);
      const runner = () => {
        map.delete("debounce");
        run();
      };
      rec.timer = setTimeout(runner, wait);
      rec.fn = runner;
      map.set("debounce", rec);
    },
    { supportsFlush: true, supportsNonFunctionPromise: true }
  );
  var debounce_default = debounceModifier;

  // ux/src/modules/modifiers/delay.ts
  var delay_exports = {};
  __export(delay_exports, {
    default: () => delay_default,
    delayModifier: () => delayModifier
  });
  init_consts();
  var delayModifier = createTimerModifier(
    "delay",
    DEFAULT_DEBOUNCE_TIME,
    (run, wait, _el, rec, map) => {
      clearTimer(rec);
      const runner = () => {
        rec.timer = null;
        map.delete("delay");
        run();
      };
      rec.timer = setTimeout(runner, wait);
      rec.fn = runner;
      map.set("delay", rec);
    },
    { supportsNonFunctionPromise: true }
  );
  var delay_default = delayModifier;

  // ux/src/modules/modifiers/document.ts
  var document_exports = {};
  __export(document_exports, {
    default: () => document_default,
    documentModifier: () => documentModifier
  });

  // ux/src/engine/utils/modifier.ts
  function createModifier(name, handle) {
    return { name, handle };
  }
  function createGuardModifier(name, wrap) {
    return {
      name,
      handle: (payload, el, arg, runtime) => {
        if (typeof payload === "function") {
          return wrap(payload, el, arg, runtime);
        }
        return payload;
      }
    };
  }

  // ux/src/modules/modifiers/document.ts
  var documentModifier = createModifier("document", (payload) => payload);
  var document_default = documentModifier;

  // ux/src/modules/modifiers/drag.ts
  var drag_exports3 = {};
  __export(drag_exports3, {
    default: () => drag_default3,
    dragModifier: () => dragModifier
  });
  var dragModifier = {
    name: "drag",
    handle: (payload, _element, _argument, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, element, _argument, _runtime) => {
      let startX = 0;
      let startY = 0;
      let isDragging = false;
      let activePointerId = null;
      return (el, expression, extras) => {
        return evaluate2(el, expression, {
          ...extras,
          $drag: {
            start: (e) => {
              if (e.isPrimary === false)
                return;
              try {
                element.setPointerCapture(e.pointerId);
              } catch {
              }
              startX = e.clientX;
              startY = e.clientY;
              activePointerId = e.pointerId;
              isDragging = true;
            },
            move: (e) => {
              if (!isDragging || activePointerId !== null && e.pointerId !== activePointerId)
                return null;
              return {
                dx: e.clientX - startX,
                dy: e.clientY - startY,
                x: e.clientX,
                y: e.clientY
              };
            },
            stop: (e) => {
              if (activePointerId !== null && e.pointerId !== activePointerId)
                return;
              isDragging = false;
              try {
                element.releasePointerCapture(e.pointerId);
              } catch {
              }
              activePointerId = null;
            }
          }
        });
      };
    }
  };
  var drag_default3 = dragModifier;

  // ux/src/modules/modifiers/hold.ts
  var hold_exports = {};
  __export(hold_exports, {
    default: () => hold_default,
    holdModifier: () => holdModifier
  });
  var holdModifier = createTimerModifier(
    "hold",
    500,
    (run, wait, _el, rec, map, e) => {
      clearTimer(rec);
      const startX = e?.clientX ?? e?.touches?.[0]?.clientX ?? null;
      const startY = e?.clientY ?? e?.touches?.[0]?.clientY ?? null;
      const TOUCH_SLOP_PX = 10;
      const onMove = (moveEvt) => {
        if (startX === null || startY === null)
          return;
        const cx = moveEvt.clientX ?? moveEvt.touches?.[0]?.clientX;
        const cy = moveEvt.clientY ?? moveEvt.touches?.[0]?.clientY;
        if (typeof cx === "number" && typeof cy === "number") {
          if (Math.hypot(cx - startX, cy - startY) > TOUCH_SLOP_PX) {
            cleanup();
          }
        }
      };
      const cleanup = () => {
        if (rec.timer) {
          clearTimeout(rec.timer);
          rec.timer = null;
        }
        map.delete("hold");
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        window.removeEventListener("pointerleave", cleanup);
        window.removeEventListener("touchend", cleanup);
        window.removeEventListener("touchcancel", cleanup);
      };
      rec.timer = setTimeout(() => {
        cleanup();
        run();
      }, wait);
      rec.cleanup = cleanup;
      map.set("hold", rec);
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("touchmove", onMove, { passive: true });
      window.addEventListener("pointerup", cleanup, { once: true });
      window.addEventListener("pointercancel", cleanup, { once: true });
      window.addEventListener("pointerleave", cleanup, { once: true });
      window.addEventListener("touchend", cleanup, { once: true });
      window.addEventListener("touchcancel", cleanup, { once: true });
    },
    {
      onCancel: (_target, map) => {
        const rec = map.get("hold");
        if (rec?.cleanup) {
          rec.cleanup();
        }
        map.delete("hold");
      }
    }
  );
  var hold_default = holdModifier;

  // ux/src/modules/modifiers/keys.ts
  var keys_exports = {};
  __export(keys_exports, {
    KEY_MODIFIERS: () => KEY_MODIFIERS,
    altModifier: () => altModifier,
    ctrlModifier: () => ctrlModifier,
    default: () => keys_default,
    deleteModifier: () => deleteModifier,
    downModifier: () => downModifier,
    enterModifier: () => enterModifier,
    escModifier: () => escModifier,
    escapeModifier: () => escapeModifier,
    keysModifier: () => keysModifier,
    leftModifier: () => leftModifier,
    metaModifier: () => metaModifier,
    rightModifier: () => rightModifier,
    shiftModifier: () => shiftModifier,
    spaceModifier: () => spaceModifier,
    tabModifier: () => tabModifier,
    upModifier: () => upModifier
  });
  var isKeyboardEvent = (e) => "key" in e;
  var createKeyModifier = (name, check) => createGuardModifier(name, (fn) => (e) => {
    if (isKeyboardEvent(e) && check(e)) {
      return fn(e);
    }
  });
  var enterModifier = createKeyModifier("enter", (e) => e.key === "Enter");
  var escapeModifier = createKeyModifier("escape", (e) => e.key === "Escape");
  var escModifier = createKeyModifier("esc", (e) => e.key === "Escape");
  var spaceModifier = createKeyModifier("space", (e) => e.key === " " || e.key === "Spacebar");
  var upModifier = createKeyModifier("up", (e) => e.key === "ArrowUp" || e.key === "Up");
  var downModifier = createKeyModifier("down", (e) => e.key === "ArrowDown" || e.key === "Down");
  var leftModifier = createKeyModifier("left", (e) => e.key === "ArrowLeft" || e.key === "Left");
  var rightModifier = createKeyModifier("right", (e) => e.key === "ArrowRight" || e.key === "Right");
  var tabModifier = createKeyModifier("tab", (e) => e.key === "Tab");
  var deleteModifier = createKeyModifier("delete", (e) => e.key === "Delete" || e.key === "Backspace");
  var ctrlModifier = createKeyModifier("ctrl", (e) => e.ctrlKey);
  var altModifier = createKeyModifier("alt", (e) => e.altKey);
  var shiftModifier = createKeyModifier("shift", (e) => e.shiftKey);
  var metaModifier = createKeyModifier("meta", (e) => e.metaKey);
  var KEY_MODIFIERS = {
    enter: enterModifier,
    escape: escapeModifier,
    esc: escModifier,
    space: spaceModifier,
    up: upModifier,
    down: downModifier,
    left: leftModifier,
    right: rightModifier,
    tab: tabModifier,
    delete: deleteModifier,
    ctrl: ctrlModifier,
    alt: altModifier,
    shift: shiftModifier,
    meta: metaModifier
  };
  var keysModifier = {
    name: "keys",
    onRegister(context) {
      if (context.registerModifier) {
        Object.entries(KEY_MODIFIERS).forEach(([name, mod]) => {
          context.registerModifier(name, mod);
        });
      }
    },
    handle(payload) {
      return payload;
    }
  };
  var keys_default = keysModifier;

  // ux/src/modules/modifiers/morph.ts
  var morph_exports = {};
  __export(morph_exports, {
    default: () => morph_default,
    morphModifier: () => morphModifier
  });
  var morphModifier = {
    name: "morph",
    handle: (payload, _el, _arg, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, element, arg, runtime) => {
      return (evalEl, expression, extras) => {
        const result = evaluate2(evalEl, expression, extras);
        const applyMorph = (htmlString) => {
          const target = arg ? resolveSelector(element, arg) : element;
          const realTarget = Array.isArray(target) ? target[0] : target;
          if (realTarget)
            morphDOM(realTarget, htmlString);
        };
        if (result instanceof Promise) {
          return result.then((res) => {
            if (typeof res === "string")
              applyMorph(res);
            return res;
          });
        } else if (typeof result === "string") {
          applyMorph(result);
        }
        return result;
      };
    }
  };
  var morph_default = morphModifier;

  // ux/src/modules/modifiers/once.ts
  var once_exports = {};
  __export(once_exports, {
    default: () => once_default,
    onceModifier: () => onceModifier
  });
  var onceModifier = createModifier("once", (payload) => {
    let fired = false;
    if (typeof payload === "function") {
      return (e) => {
        if (!fired) {
          fired = true;
          return payload(e);
        }
      };
    }
    return (...args) => {
      if (!fired) {
        fired = true;
        return typeof payload === "function" ? payload(...args) : payload;
      }
    };
  });
  var once_default = onceModifier;

  // ux/src/modules/modifiers/outside.ts
  var outside_exports = {};
  __export(outside_exports, {
    default: () => outside_default,
    outsideModifier: () => outsideModifier
  });
  var outsideModifier = createGuardModifier("outside", (fn, el) => (e) => {
    if (e.target && !el.contains(e.target)) {
      return fn(e);
    }
  });
  var outside_default = outsideModifier;

  // ux/src/modules/modifiers/prevent.ts
  var prevent_exports = {};
  __export(prevent_exports, {
    default: () => prevent_default,
    preventModifier: () => preventModifier
  });
  var preventModifier = createGuardModifier("prevent", (fn) => (e) => {
    e.preventDefault();
    return fn(e);
  });
  var prevent_default = preventModifier;

  // ux/src/modules/modifiers/self.ts
  var self_exports = {};
  __export(self_exports, {
    default: () => self_default,
    selfModifier: () => selfModifier
  });
  var selfModifier = createGuardModifier("self", (fn, el) => (e) => {
    if (e.target === el)
      return fn(e);
  });
  var self_default = selfModifier;

  // ux/src/modules/modifiers/stop.ts
  var stop_exports = {};
  __export(stop_exports, {
    default: () => stop_default,
    stopModifier: () => stopModifier
  });
  var stopModifier = createGuardModifier("stop", (fn) => (e) => {
    e.stopPropagation();
    return fn(e);
  });
  var stop_default = stopModifier;

  // ux/src/modules/modifiers/throttle.ts
  var throttle_exports = {};
  __export(throttle_exports, {
    default: () => throttle_default,
    throttleModifier: () => throttleModifier
  });
  init_consts();
  var throttleModifier = createTimerModifier(
    "throttle",
    DEFAULT_THROTTLE_TIME,
    (run, wait, _el, rec, map) => {
      const now = performance.now();
      const last = rec.last ?? 0;
      if (now - last > wait) {
        rec.last = now;
        map.set("throttle", rec);
        run();
      }
    },
    {
      supportsNonFunctionPromise: true,
      onCancel: (_target, map) => {
        map.delete("throttle");
      }
    }
  );
  var throttle_default = throttleModifier;

  // ux/src/modules/modifiers/window.ts
  var window_exports = {};
  __export(window_exports, {
    default: () => window_default,
    windowModifier: () => windowModifier
  });
  var windowModifier = createModifier("window", (payload) => payload);
  var window_default = windowModifier;

  // ux/src/modules/modifiers/zoom.ts
  var zoom_exports = {};
  __export(zoom_exports, {
    default: () => zoom_default,
    zoomModifier: () => zoomModifier
  });
  var lastPinchDist = /* @__PURE__ */ new WeakMap();
  var zoomModifier = {
    name: "zoom",
    handle: (payload, _element, _argument, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, element, _argument, _runtime) => {
      return (el, expression, extras) => {
        return evaluate2(el, expression, {
          ...extras,
          $zoom: (e) => {
            if (typeof WheelEvent !== "undefined" && e instanceof WheelEvent) {
              const delta = e.deltaY;
              return {
                delta: delta > 0 ? 0.9 : 1.1,
                x: e.clientX,
                y: e.clientY
              };
            }
            const touches = e?.touches;
            if (touches && touches.length >= 2) {
              const t0 = touches[0];
              const t1 = touches[1];
              const dx = t1.clientX - t0.clientX;
              const dy = t1.clientY - t0.clientY;
              const dist = Math.hypot(dx, dy);
              const prev = lastPinchDist.get(element);
              lastPinchDist.set(element, dist);
              const ratio = prev && prev > 0 ? Math.max(0.5, Math.min(2, dist / prev)) : 1;
              return {
                delta: ratio,
                x: (t0.clientX + t1.clientX) / 2,
                y: (t0.clientY + t1.clientY) / 2
              };
            }
            lastPinchDist.delete(element);
            return { delta: 1, x: 0, y: 0 };
          }
        });
      };
    }
  };
  var zoom_default = zoomModifier;

  // ux/src/modules/listeners/bfcache.ts
  var bfcache_exports = {};
  __export(bfcache_exports, {
    default: () => bfcache_default
  });
  var bfcacheListener = {
    name: "bfcache",
    event: "pageshow",
    listen(element, runtime) {
      if (typeof globalThis.window === "undefined")
        return;
      const handlePageShow = (event) => {
        if (event.persisted) {
          if (runtime.isDevMode) {
            runtime.debug("[bfcache] Page restored from bfcache, dispatching bfcache:restore");
          }
          element.dispatchEvent(new CustomEvent("bfcache:restore", {
            bubbles: true,
            detail: {
              timestamp: Date.now(),
              persisted: true
            }
          }));
        }
      };
      const handlePageHide = (event) => {
        if (runtime.isDevMode) {
          runtime.debug(`[bfcache] pagehide - persisted: ${event.persisted}`);
        }
        element.dispatchEvent(new CustomEvent("bfcache:freeze", {
          bubbles: true,
          detail: {
            timestamp: Date.now(),
            persisted: event.persisted
          }
        }));
      };
      const handleFreeze = () => {
        if (runtime.isDevMode) {
          runtime.debug("[bfcache] Page frozen");
        }
        element.dispatchEvent(new CustomEvent("bfcache:freeze", {
          bubbles: true,
          detail: { timestamp: Date.now() }
        }));
      };
      const handleResume = () => {
        if (runtime.isDevMode) {
          runtime.debug("[bfcache] Page resumed from freeze");
        }
        element.dispatchEvent(new CustomEvent("bfcache:restore", {
          bubbles: true,
          detail: { timestamp: Date.now(), fromFreeze: true }
        }));
      };
      globalThis.addEventListener("pageshow", handlePageShow);
      globalThis.addEventListener("pagehide", handlePageHide);
      if ("onfreeze" in document) {
        document.addEventListener("freeze", handleFreeze);
        document.addEventListener("resume", handleResume);
      }
      return () => {
        globalThis.removeEventListener("pageshow", handlePageShow);
        globalThis.removeEventListener("pagehide", handlePageHide);
        if ("onfreeze" in document) {
          document.removeEventListener("freeze", handleFreeze);
          document.removeEventListener("resume", handleResume);
        }
      };
    }
  };
  var bfcache_default = bfcacheListener;

  // ux/src/modules/listeners/executeScript.ts
  var executeScript_exports = {};
  __export(executeScript_exports, {
    default: () => executeScript_default
  });
  init_debug();
  var executeScriptModule = {
    name: "executeScript",
    event: "execute-script",
    listen: (el, runtime) => {
      const handler = (event) => {
        if (event instanceof CustomEvent && event.detail && typeof event.detail.script === "string") {
          try {
            runtime.evaluate(el, event.detail.script, { element: el, runtime });
          } catch (e) {
            reportError(new Error(`Execute script error: ${errMsg(e)}`), el);
          }
        }
      };
      el.addEventListener("execute-script", handler);
      return () => el.removeEventListener("execute-script", handler);
    }
  };
  var executeScript_default = executeScriptModule;

  // ux/src/modules/listeners/history.ts
  var history_exports = {};
  __export(history_exports, {
    default: () => history_default
  });
  init_debug();
  init_consts();
  var historyModule = {
    name: "history",
    event: "popstate",
    listen: (_el, _context) => {
      if ("navigation" in globalThis) {
        return () => {
        };
      }
      const popStateEvent = `${CUSTOM_EVENT_PREFIX}popstate`;
      const handler = (event) => {
        try {
          if (event instanceof PopStateEvent) {
            document.dispatchEvent(
              new CustomEvent(popStateEvent, {
                detail: { url: globalThis.location.href, state: event.state }
              })
            );
          }
        } catch (e) {
          reportError(
            new Error(`History listener error: ${errMsg(e)}`),
            document.body
          );
        }
      };
      globalThis.addEventListener("popstate", handler);
      return () => globalThis.removeEventListener("popstate", handler);
    }
  };
  var history_default = historyModule;

  // ux/src/modules/listeners/linkRewriter.ts
  var linkRewriter_exports = {};
  __export(linkRewriter_exports, {
    default: () => linkRewriter_default
  });
  init_debug();
  init_consts();
  var linkRewriterModule = {
    name: "linkRewriter",
    event: "click",
    listen: (el, context) => {
      const appBase = globalThis.location.href;
      const handler = (event) => {
        try {
          if (event.defaultPrevented)
            return;
          if (event.button !== 0)
            return;
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
          const anchor = event.target.closest("a");
          if (!anchor)
            return;
          if (anchor.origin !== globalThis.location.origin)
            return;
          if (anchor.target && anchor.target !== "_self")
            return;
          if (anchor.hasAttribute("download") || anchor.hasAttribute("data-ignore"))
            return;
          const rawHref = anchor.getAttribute("href") || "";
          let sameOrigin = true;
          try {
            sameOrigin = new URL(rawHref, appBase).origin === globalThis.location.origin;
          } catch {
          }
          if (!sameOrigin)
            return;
          const path = rawHref + anchor.search + anchor.hash;
          anchor.dispatchEvent(
            new CustomEvent(`${CUSTOM_EVENT_PREFIX}navigate`, {
              bubbles: true,
              cancelable: false,
              detail: { path, anchor }
            })
          );
          event.preventDefault();
          const title = anchor.getAttribute("data-tab-title") || void 0;
          const icon = anchor.getAttribute("data-tab-icon") || void 0;
          const signals = context.globalSignals();
          const router = signals["router"];
          if (router && typeof router.navigate === "function") {
            router.navigate(path, { title, icon });
          } else {
            globalThis.history.pushState({ scrollY: globalThis.scrollY }, "", path);
            document.dispatchEvent(
              new CustomEvent(`${CUSTOM_EVENT_PREFIX}popstate`, {
                detail: { url: globalThis.location.href }
              })
            );
          }
        } catch (e) {
          reportError(
            new Error(`LinkRewriter error: ${errMsg(e)}`),
            el
          );
        }
      };
      el.addEventListener("click", handler);
      return () => el.removeEventListener("click", handler);
    }
  };
  var linkRewriter_default = linkRewriterModule;

  // ux/src/engine/mutation.ts
  var mutation_exports = {};
  __export(mutation_exports, {
    default: () => mutation_default
  });
  init_debug();
  init_consts();
  var movedNodes = /* @__PURE__ */ new WeakSet();
  var movedNodeTimers = /* @__PURE__ */ new Map();
  function isExternalOverlay(node) {
    if (typeof node.closest === "function") {
      return Boolean(node.closest('[id*="preact-"], [id*="jetski"], [id*="webpack-"], [id*="chrome-extension"]'));
    }
    return false;
  }
  function shouldIgnoreNode(node) {
    return Boolean(node.closest && node.closest("[data-ignore], pre, code"));
  }
  var mutationObserverModule = {
    name: "mutationObserver",
    observerType: "MutationObserver",
    observe: (el, context) => {
      try {
        let isProcessing = false;
        const observer = new MutationObserver((mutationsList) => {
          if (isProcessing)
            return;
          isProcessing = true;
          const addedThisBatch = /* @__PURE__ */ new Set();
          let hasChildListMutations = false;
          const now = performance.now();
          for (const mutation of mutationsList) {
            if (mutation.type === "childList") {
              hasChildListMutations = true;
              if (mutation.target?.[HYDRATING_KEY])
                continue;
              const added = mutation.addedNodes;
              for (let i = 0; i < added.length; i++) {
                const node = added[i];
                if (node instanceof HTMLElement) {
                  if (addedThisBatch.has(node))
                    continue;
                  if (isExternalOverlay(node))
                    continue;
                  if (shouldIgnoreNode(node))
                    continue;
                  addedThisBatch.add(node);
                }
              }
            }
          }
          if (hasChildListMutations) {
            advanceEvalFrame();
          }
          if (addedThisBatch.size > 0) {
            corePredictiveEngine.onNodesAdded(addedThisBatch);
          }
          for (const [node, ts] of movedNodeTimers) {
            if (now - ts > 32) {
              movedNodeTimers.delete(node);
              movedNodes.delete(node);
            }
          }
          try {
            addedThisBatch.forEach((node) => {
              const enhancedTarget = node;
              if (enhancedTarget[MARKER_KEY] && enhancedTarget[CLEANUP_FUNCTIONS_KEY]) {
                stylesheet.adoptSingleElement(node);
                return;
              }
              context.processElement(node);
            });
            for (const mutation of mutationsList) {
              if (mutation.type === "childList") {
                if (mutation.removedNodes.length > 0) {
                  mutation.removedNodes.forEach((node) => {
                    if (node instanceof Element) {
                      if (node instanceof HTMLElement && isExternalOverlay(node))
                        return;
                      if (node.isConnected || addedThisBatch.has(node) || movedNodes.has(node))
                        return;
                      teardownSubtree(node, true);
                    }
                  });
                }
              } else if (mutation.type === "attributes") {
                const target = mutation.target;
                if (!target)
                  return;
                if (shouldIgnoreNode(target))
                  return;
                const attrName = mutation.attributeName;
                if (attrName === "class") {
                  stylesheet.adoptClassListFast(target);
                } else if (attrName === "data-theme") {
                  context.adoptStyle(target);
                  if (target === document.documentElement) {
                    markExternalStylesSettled();
                  }
                }
                if (attrName === "data-debug") {
                  handleDebugAttributeChange(target, context);
                }
                if (attrName === "style" || attrName === "draggable" || attrName?.startsWith("data-") || attrName?.startsWith("nexus-"))
                  return;
                const borrows = ownership.getBorrowers(target);
                borrows.forEach((borrow) => {
                  const borrower = borrow.borrower;
                  try {
                    borrower[RUN_EFFECT_RUNNERS_KEY]?.();
                  } catch (err) {
                    console.error(
                      `[Nexus Isolation] Borrower <${borrower.tagName}> failed during ownership pulse from <${target.tagName}>:`,
                      err
                    );
                  }
                });
              }
            }
            if (hasChildListMutations) {
              document.dispatchEvent(new CustomEvent("ux:dom-mutated", { bubbles: true }));
            }
            addedThisBatch.forEach((node) => {
              movedNodes.add(node);
              movedNodeTimers.set(node, performance.now());
            });
          } finally {
            isProcessing = false;
          }
        });
        observer.observe(el, { childList: true, subtree: true, attributes: true });
        return () => observer.disconnect();
      } catch (e) {
        reportError(new Error(`Failed to init MutationObserver: ${errMsg(e)}`), el);
      }
    }
  };
  var mutation_default = mutationObserverModule;

  // ux/src/engine/styleConstants.ts
  var PACKED_COMPONENTS = ".draggable-chosen{background-color:var(--color-base-300,#d4d4d8);box-shadow:inset 0 0 0 2px var(--color-primary,#3b82f6)}.draggable-drag{opacity:1;background-color:var(--color-base-300,#d4d4d8);box-shadow:0 25px 50px -12px rgba(0,0,0,.25);transform:scale(1.05);cursor:grabbing;z-index:9999}.draggable-ghost{opacity:1;background-color:var(--color-base-300,#d4d4d8);border:2px solid var(--color-primary,#3b82f6);box-shadow:0 25px 50px -12px rgba(0,0,0,.25)}.draggable-selected{box-shadow:inset 0 0 0 2px var(--color-accent,var(--color-secondary,#ec4899))}.draggable-swap-highlight{background-color:color-mix(in srgb,var(--color-warning,#eab308) 20%,transparent);box-shadow:inset 0 0 0 2px var(--color-warning,#eab308)}.drop-target-before{background:linear-gradient(to bottom,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 2px 0 0 var(--color-primary,#3b82f6)}.drop-target-after{background:linear-gradient(to top,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 -2px 0 0 var(--color-primary,#3b82f6)}";
  var PACKED_KEYFRAMES = "@keyframes spin{to{transform:rotate(360deg)}}@keyframes ping{75%,100%{transform:scale(2);opacity:0}}@keyframes pulse{50%{opacity:.5}}@keyframes bounce{0%,100%{transform:translateY(-25%);animation-timing-function:cubic-bezier(.8,0,1,1)}50%{transform:none;animation-timing-function:cubic-bezier(0,0,.2,1)}}";

  // ux/src/manifest.ts
  var autoAttributes = [
    { name: "assert", module: assert_exports },
    { name: "bind", module: bind_exports },
    { name: "build", module: build_exports },
    { name: "class", module: class_exports },
    { name: "component", module: component_exports },
    { name: "computed", module: computed_exports },
    { name: "debug", module: debug_exports },
    { name: "drag", module: drag_exports2 },
    { name: "effect", module: effect_exports },
    { name: "flow", module: flow_exports },
    { name: "for", module: for_exports },
    { name: "highlight", module: highlight_exports },
    { name: "html", module: html_exports },
    { name: "if", module: if_exports },
    { name: "import", module: import_exports },
    { name: "markdown", module: markdown_exports },
    { name: "mask", module: mask_exports2 },
    { name: "on", module: on_exports },
    { name: "preserve", module: preserve_exports },
    { name: "pwa", module: pwa_exports },
    { name: "raf", module: raf_exports },
    { name: "route", module: route_exports },
    { name: "router", module: router_exports },
    { name: "scrollbar", module: scrollbar_exports },
    { name: "show", module: show_exports },
    { name: "signal", module: signal_exports },
    { name: "style", module: style_exports },
    { name: "stylesheet", module: stylesheet_exports },
    { name: "switcher", module: switcher_exports },
    { name: "teleport", module: teleport_exports },
    { name: "theme", module: theme_exports }
  ];
  var autoSprites = [
    { name: "animate", module: animate_exports },
    { name: "bgFetch", module: bgFetch_exports },
    { name: "bgSync", module: bgSync_exports },
    { name: "drag", module: drag_exports },
    { name: "flow", module: flow_exports2 },
    { name: "gql", module: gql_exports },
    { name: "mask", module: mask_exports },
    { name: "mcp", module: mcp_exports2 },
    { name: "periodicSync", module: periodicSync_exports },
    { name: "predictive", module: predictive_exports },
    { name: "push", module: push_exports },
    { name: "selector", module: selector_exports },
    { name: "sql", module: sql_exports },
    { name: "svg", module: svg_exports },
    { name: "sw", module: sw_exports }
  ];
  var autoScopes = [
    { name: "auth", module: auth_exports },
    { name: "container", module: container_exports },
    { name: "media", module: media_exports },
    { name: "native", module: native_exports },
    { name: "os", module: os_exports },
    { name: "view", module: view_exports }
  ];
  var autoModifiers = [
    { name: "debounce", module: debounce_exports },
    { name: "delay", module: delay_exports },
    { name: "document", module: document_exports },
    { name: "drag", module: drag_exports3 },
    { name: "hold", module: hold_exports },
    { name: "keys", module: keys_exports },
    { name: "morph", module: morph_exports },
    { name: "once", module: once_exports },
    { name: "outside", module: outside_exports },
    { name: "prevent", module: prevent_exports },
    { name: "self", module: self_exports },
    { name: "stop", module: stop_exports },
    { name: "throttle", module: throttle_exports },
    { name: "window", module: window_exports },
    { name: "zoom", module: zoom_exports }
  ];
  var autoListeners = [
    { name: "bfcache", module: bfcache_exports },
    { name: "executeScript", module: executeScript_exports },
    { name: "history", module: history_exports },
    { name: "linkRewriter", module: linkRewriter_exports }
  ];
  var autoObservers = [{ name: "mutation", module: mutation_exports }];

  // ux/src/modules/attributes/stylesheet.ts
  var PREFLIGHT_CSS = PACKED_COMPONENTS;
  async function resolveImports(cssText, baseUrl, onUpdate) {
    const defaultBase = typeof window !== "undefined" ? window.location.href : "http://localhost";
    const currentBase = baseUrl || defaultBase;
    const imports = [];
    if (typeof document !== "undefined") {
      try {
        const parserDoc = document.implementation.createHTMLDocument("");
        const styleEl = parserDoc.createElement("style");
        styleEl.textContent = cssText;
        parserDoc.head.appendChild(styleEl);
        const sheet = styleEl.sheet;
        if (sheet) {
          for (const rule of sheet.cssRules) {
            if (rule instanceof CSSImportRule) {
              imports.push({
                href: rule.href,
                media: rule.media ? rule.media.mediaText : "",
                layer: rule.layerName || ""
              });
            }
          }
        }
      } catch {
      }
    }
    const importRegex = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*[^;]*;/g;
    let m;
    while ((m = importRegex.exec(cssText)) !== null) {
      const href = m[1];
      if (!imports.some((i) => href.endsWith(i.href) || i.href.endsWith(href))) {
        imports.push({ href, media: "", layer: "" });
      }
    }
    let resolved = cssText;
    for (const imp of imports) {
      try {
        const absoluteUrl = new URL(imp.href, currentBase).href;
        const content = await fetchWithCache(absoluteUrl, 3e3, () => {
          if (onUpdate)
            onUpdate();
        });
        const nestedResolved = await resolveImports(content, absoluteUrl, onUpdate);
        let wrapper = nestedResolved;
        if (imp.media)
          wrapper = `@media ${imp.media} { ${nestedResolved} }`;
        else if (imp.layer)
          wrapper = `@layer ${imp.layer} { ${nestedResolved} }`;
        const escaped = imp.href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const targetRegex = new RegExp(`@import\\s+(?:url\\()?['"]?${escaped}['"]?\\)?[^;]*;`, "g");
        resolved = resolved.replace(targetRegex, wrapper);
      } catch (err) {
        console.warn(`[NexusStyleSheet] Failed to resolve import "${imp.href}" relative to "${currentBase}":`, err);
      }
    }
    return resolved;
  }
  var NexusStyleSheet = class extends (typeof CSSStyleSheet !== "undefined" ? CSSStyleSheet : class {
  }) {
    _rawCSSText = "";
    constructor() {
      super();
    }
    async replace(cssText) {
      this._rawCSSText = cssText;
      if (typeof super.replace === "function") {
        const resolved = await resolveImports(cssText, void 0, async () => {
          const freshResolved = await resolveImports(this._rawCSSText);
          if (typeof super.replace === "function") {
            await super.replace(freshResolved);
          }
        });
        return await super.replace(resolved);
      }
      return this;
    }
    replaceSync(cssText) {
      this._rawCSSText = cssText;
      const hasImports = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*[^;]*;/g.test(cssText);
      if (typeof super.replaceSync === "function") {
        try {
          super.replaceSync(cssText);
        } catch (err) {
          if (!hasImports)
            throw err;
        }
      }
      if (hasImports) {
        resolveImports(cssText, void 0, async () => {
          const freshResolved = await resolveImports(this._rawCSSText);
          if (typeof super.replace === "function") {
            super.replace(freshResolved).catch((err) => console.error(err));
          }
        }).then((resolved) => {
          if (typeof super.replace === "function") {
            super.replace(resolved).catch((err) => {
              console.error("[NexusStyleSheet] Dynamic replace of resolved imports failed:", err);
            });
          }
        }).catch((err) => {
          console.error("[NexusStyleSheet] Failed to resolve imports in background:", err);
        });
      }
    }
  };
  var jitSheet = typeof CSSStyleSheet !== "undefined" ? new CSSStyleSheet() : {};
  function discoverColorTokens() {
    const tokens = /* @__PURE__ */ new Set();
    try {
      const style = window.getComputedStyle(document.documentElement);
      for (let i = 0; i < style.length; i++) {
        const prop = style[i];
        if (prop.startsWith("--color-")) {
          tokens.add(prop.slice(8));
        }
      }
    } catch {
    }
    return tokens;
  }
  function buildTailwindThemeBridge(tokens) {
    if (tokens.size === 0)
      return "";
    const decls = Array.from(tokens).map((name) => `  --color-${name}: var(--color-${name});`).join("\n");
    return `@theme {
${decls}
}`;
  }
  var compileFn = null;
  var coreCss = null;
  var tailwindCompiler = null;
  var compilerReadyPromise = null;
  var externalStylesSettled = false;
  var _rebuildingBridge = false;
  var compiledClassesSet = /* @__PURE__ */ new Set();
  var pendingClasses = [];
  var jitDirtyGeneration = 0;
  var jitFlushedGeneration = 0;
  var jitFlushScheduled = false;
  var lastFlushedCss = "";
  function scheduleJitFlush() {
    if (jitFlushScheduled || !tailwindCompiler)
      return;
    jitFlushScheduled = true;
    queueMicrotask(() => {
      jitFlushScheduled = false;
      flushJitSync();
    });
  }
  function flushJitSync() {
    if (!tailwindCompiler)
      return;
    if (jitDirtyGeneration === jitFlushedGeneration)
      return;
    const targetGen = jitDirtyGeneration;
    try {
      const compiledCSS = tailwindCompiler.build(Array.from(compiledClassesSet));
      if (compiledCSS !== lastFlushedCss && typeof jitSheet.replaceSync === "function") {
        jitSheet.replaceSync(compiledCSS);
        lastFlushedCss = compiledCSS;
      }
      jitFlushedGeneration = targetGen;
    } catch (err) {
      /* @__PURE__ */ console.debug("[Nexus] Tailwind JIT batch compile error:", err);
    }
    if (jitDirtyGeneration !== jitFlushedGeneration) {
      scheduleJitFlush();
    }
  }
  function _setJitCompilerForTest(compiler) {
    tailwindCompiler = compiler;
    compiledClassesSet.clear();
    pendingClasses.length = 0;
    jitDirtyGeneration = 0;
    jitFlushedGeneration = 0;
    jitFlushScheduled = false;
    lastFlushedCss = "";
  }
  function coreLoadStylesheet(id) {
    if (!coreCss)
      return { path: id, base: "/", content: "" };
    if (id === "tailwindcss" || id === "tailwindcss/index.css") {
      return { path: "tailwindcss/index.css", base: "/", content: coreCss.indexCss };
    }
    if (id === "./theme.css" || id === "tailwindcss/theme.css") {
      return { path: "tailwindcss/theme.css", base: "/", content: coreCss.themeCss };
    }
    if (id === "./preflight.css" || id === "tailwindcss/preflight.css") {
      return { path: "tailwindcss/preflight.css", base: "/", content: coreCss.preflightCss };
    }
    if (id === "./utilities.css" || id === "tailwindcss/utilities.css") {
      return { path: "tailwindcss/utilities.css", base: "/", content: coreCss.utilitiesCss };
    }
    return { path: id, base: "/", content: "" };
  }
  async function ensureCompiler() {
    if (compilerReadyPromise)
      return compilerReadyPromise;
    compilerReadyPromise = (async () => {
      const [indexCss, themeCss, preflightCss, utilitiesCss, compilerJs] = await Promise.all([
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/index.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/theme.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/preflight.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/utilities.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/+esm")
      ]);
      coreCss = { indexCss, themeCss, preflightCss, utilitiesCss };
      const blob = new Blob([compilerJs], { type: "text/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      const mod = await import(blobUrl);
      URL.revokeObjectURL(blobUrl);
      compileFn = mod.compile;
      if (!compileFn)
        throw new Error("Failed to load Tailwind compile function");
      tailwindCompiler = await compileFn(`@import "tailwindcss";`, {
        base: "/",
        loadStylesheet: coreLoadStylesheet
      });
      const initialBatch = pendingClasses.splice(0);
      for (let i = 0; i < initialBatch.length; i++) {
        const { className, el, runtime } = initialBatch[i];
        stylesheet.adoptClass(className, el, runtime);
      }
      await refreshThemeBridge();
      if (pendingClasses.length > 0) {
        const lateBatch = pendingClasses.splice(0);
        for (let i = 0; i < lateBatch.length; i++) {
          const { className, el, runtime } = lateBatch[i];
          stylesheet.adoptClass(className, el, runtime);
        }
        flushJitSync();
      }
      globalThis.__nexusJitReady = true;
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux-jit-ready"));
      }
    })().catch((err) => {
      compilerReadyPromise = null;
      globalThis.__nexusJitReady = true;
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux-jit-ready"));
      }
      console.error("[Nexus] Tailwind JIT init failed:", err);
      throw err;
    });
    return compilerReadyPromise;
  }
  async function refreshThemeBridge() {
    if (!tailwindCompiler || !compileFn || !coreCss)
      return;
    if (_rebuildingBridge)
      return;
    _rebuildingBridge = true;
    try {
      const tokens = discoverColorTokens();
      const bridge = buildTailwindThemeBridge(tokens);
      tailwindCompiler = await compileFn(`@import "tailwindcss";
${bridge}`, {
        base: "/",
        loadStylesheet: coreLoadStylesheet
      });
      const targetGen = jitDirtyGeneration;
      const compiledCSS = tailwindCompiler.build(Array.from(compiledClassesSet));
      jitSheet.replaceSync(compiledCSS);
      jitFlushedGeneration = targetGen;
      if (jitDirtyGeneration !== jitFlushedGeneration) {
        scheduleJitFlush();
      }
    } catch (err) {
      console.error("[Nexus] Theme bridge refresh failed:", err);
    } finally {
      _rebuildingBridge = false;
    }
  }
  async function fetchWithCache(url, timeoutMs = 3e3, onUpdate) {
    const result = await cacheEngine.fetchWithCache(url, {
      storage: "local",
      responseType: "text",
      timeoutMs,
      onUpdate: (fresh) => {
        if (typeof fresh === "string" && onUpdate) {
          onUpdate(fresh);
        }
        refreshThemeBridge().catch(() => {
        });
      }
    });
    return typeof result === "string" ? result : String(result);
  }
  var StyleSheetManager = class {
    _adoptedSheets = /* @__PURE__ */ new Map();
    _knownClasses = /* @__PURE__ */ new Set();
    _nextId = 0;
    _preflightEmitted = false;
    _getJitSheet() {
      return jitSheet;
    }
    clearCache() {
      this._knownClasses.clear();
    }
    emitPreflightAndTheme(rootEl) {
      if (typeof document === "undefined")
        return;
      if (this._preflightEmitted)
        return;
      initializeJitEngine();
      if (PACKED_COMPONENTS.length > 0) {
        this.adoptCSSSync(PACKED_COMPONENTS, "nexus-components");
      }
      if (PACKED_KEYFRAMES.length > 0) {
        this.adoptCSSSync(PACKED_KEYFRAMES, "nexus-keyframes");
      }
      this._preflightEmitted = true;
      if (rootEl) {
        this.adoptElementSubtree(rootEl);
      }
    }
    /**
     * Zero-allocation fast path for live `class` attribute mutations from MutationObserver.
     * Only checks `el.classList` against `_knownClasses`, skipping redundant regex scans on
     * `data-class` and attribute enumeration (which already ran once on initial hydration).
     */
    adoptClassListFast(el) {
      if (!el || typeof document === "undefined")
        return;
      const list = el.classList;
      if (!list)
        return;
      for (let i = 0; i < list.length; i++) {
        const cls = list[i];
        if (!this._knownClasses.has(cls)) {
          this.adoptClass(cls, el);
        }
      }
    }
    adoptSingleElement(el) {
      if (!el || typeof document === "undefined")
        return;
      if (el.classList) {
        el.classList.forEach((cls) => this.adoptClass(cls, el));
      }
      const dataClass = el.getAttribute("data-class");
      if (dataClass) {
        const matches = dataClass.match(/['"]([^'"]+)['"]/g);
        if (matches) {
          matches.forEach((m) => {
            const raw = m.slice(1, -1);
            raw.split(/\s+/).filter(Boolean).forEach((cls) => {
              this.adoptClass(cls, el);
            });
          });
        }
      }
      if (el.attributes) {
        const attrs = el.attributes;
        const len = attrs.length;
        for (let i = 0; i < len; i++) {
          const attr = attrs[i];
          if (attr.name.startsWith("data-class-")) {
            const cls = attr.name.slice(11);
            if (cls)
              this.adoptClass(cls, el);
          }
        }
      }
      if (el instanceof HTMLTemplateElement && el.content) {
        this.adoptElementSubtree(el.content);
      }
    }
    adoptElementSubtree(rootEl) {
      if (!rootEl || typeof document === "undefined")
        return;
      if ("getAttribute" in rootEl && rootEl.getAttribute) {
        this.adoptSingleElement(rootEl);
      }
      const all = rootEl.querySelectorAll ? rootEl.querySelectorAll("*") : [];
      const len = all.length;
      for (let i = 0; i < len; i++) {
        const el = all[i];
        if (el instanceof Element) {
          this.adoptSingleElement(el);
        }
      }
    }
    isKnownClass(className) {
      return this._knownClasses.has(className);
    }
    adoptClass(className, el, runtime) {
      if (!className || className.trim() === "")
        return;
      if (this._knownClasses.has(className))
        return;
      if (el && el.closest && el.closest("[data-ignore-style]"))
        return;
      const hasSignalMatch = className.match(/^[a-z]+-\$([a-zA-Z_$][\w$]*)$/);
      if (hasSignalMatch && el && runtime) {
        this.adoptSignalBinding(el, hasSignalMatch[1], runtime);
        this._knownClasses.add(className);
        return;
      }
      if (el && !el.ownerDocument?.documentElement?.hasAttribute("data-stylesheet") && !el.closest("[data-stylesheet]")) {
        return;
      }
      if (className.includes("{") || className.includes("}") || className.includes("$") || className.includes("?") || className.includes("<") || className.includes(">") || className.includes("&") || className.includes("=")) {
        return;
      }
      if (!tailwindCompiler) {
        pendingClasses.push({ className, el, runtime });
        ensureCompiler().catch((err) => console.error("[Nexus] JIT init failed:", err));
        return;
      }
      compiledClassesSet.add(className);
      this._knownClasses.add(className);
      jitDirtyGeneration++;
      scheduleJitFlush();
    }
    flushJitSync() {
      flushJitSync();
    }
    adoptSignalBinding(el, signalName, runtime) {
      if (!el.hasAttribute("data-class")) {
        const currentBindings = el._signalBindings || [];
        if (!currentBindings.includes(signalName)) {
          currentBindings.push(signalName);
          el._signalBindings = currentBindings;
          const varName = signalName.replace(/[#.]/g, "-");
          runtime.elementBoundEffect(el, () => {
            const val = runtime.evaluate(el, signalName);
            el.style.setProperty(`--nx-${varName}`, String(val !== void 0 ? val : ""));
          });
        }
      }
    }
    ensureRule(className, cssText) {
      if (this._knownClasses.has(className))
        return;
      const sheet = this._getJitSheet();
      try {
        sheet.insertRule(cssText, sheet.cssRules.length);
        this._knownClasses.add(className);
      } catch {
      }
    }
    collectRules() {
      const sheets = [];
      this._adoptedSheets.forEach((sheet) => {
        const rules2 = [];
        try {
          for (const rule of sheet.cssRules)
            rules2.push(rule.cssText);
        } catch {
        }
        if (rules2.length)
          sheets.push(rules2.join("\n"));
      });
      const rules = [];
      try {
        for (const rule of jitSheet.cssRules)
          rules.push(rule.cssText);
      } catch {
      }
      if (rules.length)
        sheets.push(rules.join("\n"));
      return sheets.join("\n\n");
    }
    adoptCSSSync(cssText, id, root = document) {
      const processedCSS = this.processAtRules(cssText);
      const sheetId = id || `_auto_${this._nextId++}`;
      const existing = this._adoptedSheets.get(sheetId);
      if (existing) {
        existing.replaceSync(processedCSS);
        return () => this.removeSheet(sheetId, root);
      }
      if (typeof CSSStyleSheet === "undefined")
        return () => {
        };
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(processedCSS);
      this._adoptedSheets.set(sheetId, sheet);
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      return () => this.removeSheet(sheetId, root);
    }
    async adoptCSS(cssText, id, root = document) {
      const processedCSS = this.processAtRules(cssText);
      const sheetId = id || `_auto_${this._nextId++}`;
      const existing = this._adoptedSheets.get(sheetId);
      if (existing) {
        await existing.replace(processedCSS);
        return () => this.removeSheet(sheetId, root);
      }
      if (typeof CSSStyleSheet === "undefined")
        return () => {
        };
      const sheet = new NexusStyleSheet();
      await sheet.replace(processedCSS);
      this._adoptedSheets.set(sheetId, sheet);
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      return () => this.removeSheet(sheetId, root);
    }
    adoptRawCSS(cssText, id, root = document) {
      return this.adoptCSS(cssText, id, root);
    }
    processAtRules(css) {
      return css;
    }
    removeSheet(id, root = document) {
      const sheet = this._adoptedSheets.get(id);
      if (!sheet)
        return;
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
      }
      this._adoptedSheets.delete(id);
    }
    dispose() {
      this._adoptedSheets.forEach((_sheet, id) => this.removeSheet(id));
      this._adoptedSheets.clear();
      this._knownClasses.clear();
      this._nextId = 0;
    }
  };
  var stylesheet = new StyleSheetManager();
  var _isJitEngineBooted = false;
  function initializeJitEngine() {
    if (_isJitEngineBooted)
      return;
    _isJitEngineBooted = true;
    ensureCompiler().catch((err) => console.error("[Nexus] JIT init failed:", err));
  }
  function markExternalStylesSettled() {
    externalStylesSettled = true;
    if (compilerReadyPromise) {
      refreshThemeBridge().catch((err) => console.error("[Nexus] bridge refresh failed:", err));
    }
  }
  var stylesheetModule = {
    name: "stylesheet",
    attribute: "stylesheet",
    onRegister(runtime) {
      runtime._styleAdopter = (el) => {
        if (el.classList && el.classList.length > 0) {
          el.classList.forEach((cls) => stylesheet.adoptClass(cls, el, runtime));
        }
      };
      if (typeof document !== "undefined" && !document.querySelector("style[data-nexus-tailwind-bridge]") && document.querySelector('script[src*="tailwindcss/browser"]')) {
        const tokens = discoverColorTokens();
        const bridge = buildTailwindThemeBridge(tokens);
        if (bridge) {
          const bridgeStyle = document.createElement("style");
          bridgeStyle.setAttribute("type", "text/tailwindcss");
          bridgeStyle.setAttribute("data-nexus-tailwind-bridge", "");
          bridgeStyle.textContent = bridge;
          document.head.appendChild(bridgeStyle);
        }
      }
    },
    handle(el, expression, _runtime) {
      const cleanupFns4 = [];
      if (expression && expression.trim()) {
        const css = expression.trim();
        cleanupFns4.push(stylesheet.adoptCSSSync(css, void 0, document));
      }
      const root = el.getRootNode();
      if (root && "adoptedStyleSheets" in root) {
        const sheetsList = Array.from(root.adoptedStyleSheets);
        if (!sheetsList.includes(jitSheet)) {
          root.adoptedStyleSheets = [...sheetsList, jitSheet];
        }
      }
      stylesheet.emitPreflightAndTheme(el);
      return () => cleanupFns4.forEach((fn) => fn());
    }
  };
  var stylesheet_default = stylesheetModule;

  // ux/src/engine/utils/hash.ts
  init_consts();
  var Hash = class {
    #value = 0;
    #prefix;
    constructor(prefix = STATE) {
      this.#prefix = prefix;
    }
    /**
     * Incorporates a value into the hash.
     */
    with(x) {
      if (typeof x === "string") {
        const len = x.length;
        for (let i = 0; i < len; i++) {
          this.with(x.charCodeAt(i));
        }
      } else if (typeof x === "boolean") {
        this.with(1 << (x ? 7 : 3));
      } else {
        this.#value = this.#value * 33 ^ x;
      }
      return this;
    }
    get value() {
      return this.#value;
    }
    /**
     * Returns the hash as a base36 string prefixed with the state key.
     */
    get string() {
      return this.#prefix + Math.abs(this.#value).toString(36);
    }
  };
  function elUniqId(el) {
    if (el.id)
      return el.id;
    const key = el.getAttribute("data-ux-id") || el.getAttribute("data-id");
    if (key) {
      const hash2 = new Hash();
      hash2.with(el.tagName).with(key);
      return hash2.string;
    }
    const hash = new Hash();
    let currentEl = el;
    while (currentEl) {
      hash.with(currentEl.tagName || "");
      if (currentEl.id) {
        hash.with(currentEl.id);
        break;
      }
      const p = currentEl?.parentNode || null;
      if (p && (p instanceof Element || p instanceof DocumentFragment || typeof ShadowRoot !== "undefined" && p instanceof ShadowRoot)) {
        const children = p.children || [];
        if (children.length > 0) {
          hash.with(Array.from(children).indexOf(currentEl));
        }
      }
      currentEl = p instanceof Element ? p : typeof ShadowRoot !== "undefined" && p instanceof ShadowRoot ? p.host : p instanceof DocumentFragment ? null : null;
      if (p instanceof DocumentFragment && !currentEl) {
      }
    }
    return hash.string;
  }
  function attrHash(key, val) {
    return new Hash().with(key).with(val).value;
  }
  function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return String(hash);
  }

  // ux/src/engine/reconciler.ts
  function teardownSubtree(root, includeRoot = true) {
    if (!(root instanceof Element))
      return;
    const children = root.children;
    for (let i = 0; i < children.length; i++) {
      teardownSubtree(children[i], true);
    }
    if (!includeRoot)
      return;
    const enhanced = root;
    const cleanups = enhanced[CLEANUP_FUNCTIONS_KEY];
    if (cleanups) {
      cleanups.forEach((cleanup) => {
        try {
          cleanup();
        } catch {
        }
      });
      cleanups.clear();
      delete enhanced[CLEANUP_FUNCTIONS_KEY];
    }
    const timerMap = enhanced[TIMER_MAP_KEY];
    if (timerMap) {
      timerMap.forEach((rec) => clearTimer(rec));
      timerMap.clear();
      delete enhanced[TIMER_MAP_KEY];
    }
    delete enhanced[LOCAL_SCOPES_KEY];
    delete enhanced[DATA_STACK_KEY];
    delete enhanced[COMPONENT_CONTEXT_KEY];
    delete enhanced[MARKER_KEY];
    delete enhanced.__component_init;
    if (root.hasAttribute("data-nx-cmp-done")) {
      root.removeAttribute("data-nx-cmp-done");
    }
    advanceEvalFrame();
  }
  function disposeNodes(nodes) {
    for (const n of nodes) {
      teardownSubtree(n, true);
      n.parentNode?.removeChild(n);
    }
  }
  var noOp = () => true;
  var defaults = {
    morphStyle: "innerHTML",
    ignoreActiveValue: true,
    // Never clobber what the user is currently typing
    callbacks: {
      beforeNodeAdded: noOp,
      afterNodeAdded: noOp,
      beforeNodeMorphed: (from, to) => {
        if (from instanceof Element && from.hasAttribute(DATA_PRESERVE_ATTR)) {
          return false;
        }
        if (from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement || from instanceof HTMLSelectElement) {
          if (from === document.activeElement) {
            if (to instanceof HTMLInputElement || to instanceof HTMLTextAreaElement || to instanceof HTMLSelectElement) {
              to.value = from.value;
              if (from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement) {
                to.selectionStart = from.selectionStart;
                to.selectionEnd = from.selectionEnd;
              }
            }
          }
        }
        if (from instanceof HTMLElement && to instanceof HTMLElement) {
          if (from.style.viewTransitionName) {
            to.style.viewTransitionName = from.style.viewTransitionName;
          }
          if ("_ux_key" in from) {
            to._ux_key = from._ux_key;
          }
          if ("_nexus_key" in from) {
            to._nexus_key = from._nexus_key;
          }
        }
        if (from instanceof Element) {
          const enhancedFrom = from;
          if (enhancedFrom[CLEANUP_FUNCTIONS_KEY]) {
            enhancedFrom[CLEANUP_FUNCTIONS_KEY].forEach((cleanup) => cleanup());
            enhancedFrom[CLEANUP_FUNCTIONS_KEY].clear();
          }
          delete enhancedFrom[MARKER_KEY];
          delete enhancedFrom.__component_init;
          if (from.hasAttribute("data-nx-cmp-done")) {
            from.removeAttribute("data-nx-cmp-done");
          }
          advanceEvalFrame();
        }
        return true;
      },
      afterNodeMorphed: noOp,
      beforeNodeRemoved: (node) => {
        teardownSubtree(node, true);
        return true;
      },
      afterNodeRemoved: noOp,
      beforeAttributeUpdated: noOp
    }
  };
  function runCallback(config, name, ...args) {
    if (config.callbacks && typeof config.callbacks[name] === "function") {
      return config.callbacks[name](...args);
    }
    return true;
  }
  function parseHTML(html) {
    if (html.includes("<html") || html.includes("<body")) {
      const parser = new DOMParser();
      return parser.parseFromString(html, "text/html").documentElement;
    }
    const template = document.createElement("template");
    template.innerHTML = html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "");
    return template.content;
  }
  function getHeadElementKey(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      if (el.tagName === "LINK") {
        return `link:${el.getAttribute("href") || ""}:${el.getAttribute("rel") || ""}`;
      }
      if (el.tagName === "STYLE") {
        return `style:${hashString(el.textContent || "")}`;
      }
      if (el.tagName === "SCRIPT") {
        return `script:${el.getAttribute("src") || ""}:${hashString(el.textContent || "")}`;
      }
      if (el.tagName === "TITLE") {
        return "title";
      }
    }
    return null;
  }
  function morphHead(fromHead, toHead, config) {
    const toTitle = toHead.querySelector("title");
    if (toTitle) {
      document.title = toTitle.textContent || "";
    }
    const fromChildren = Array.from(fromHead.childNodes);
    const toChildren = Array.from(toHead.childNodes);
    const fromMap = /* @__PURE__ */ new Map();
    fromChildren.forEach((child) => {
      const key = getHeadElementKey(child);
      if (key)
        fromMap.set(key, child);
    });
    toChildren.forEach((toChild) => {
      const key = getHeadElementKey(toChild);
      if (!key)
        return;
      if (fromMap.has(key)) {
        const fromChild = fromMap.get(key);
        fromMap.delete(key);
        if (fromChild.nodeType === Node.ELEMENT_NODE && toChild.nodeType === Node.ELEMENT_NODE) {
          if (fromChild.textContent !== toChild.textContent) {
            fromChild.textContent = toChild.textContent;
          }
        }
      } else {
        const newNode = toChild.cloneNode(true);
        if (newNode instanceof HTMLScriptElement) {
          const activeScript = createActivatedScript(newNode);
          if (activeScript)
            fromHead.appendChild(activeScript);
        } else {
          fromHead.appendChild(newNode);
        }
      }
    });
    fromMap.forEach((node) => {
      if (node instanceof HTMLLinkElement || node instanceof HTMLStyleElement) {
        node.parentNode?.removeChild(node);
      }
    });
  }
  var EXECUTED_SCRIPTS = /* @__PURE__ */ new WeakSet();
  function isExecutableScriptType(typeAttr) {
    if (!typeAttr)
      return true;
    const normalized = typeAttr.trim().toLowerCase();
    return normalized === "" || normalized === "text/javascript" || normalized === "application/javascript" || normalized === "module";
  }
  function createActivatedScript(script) {
    if (EXECUTED_SCRIPTS.has(script))
      return null;
    if (!isExecutableScriptType(script.getAttribute("type")))
      return null;
    const activeScript = document.createElement("script");
    Array.from(script.attributes).forEach((attr) => activeScript.setAttribute(attr.name, attr.value));
    activeScript.textContent = script.textContent;
    EXECUTED_SCRIPTS.add(script);
    EXECUTED_SCRIPTS.add(activeScript);
    return activeScript;
  }
  function isScriptExecuted(script) {
    return EXECUTED_SCRIPTS.has(script);
  }
  function morphScript(fromScript, toScript) {
    if (fromScript.textContent === toScript.textContent && fromScript.getAttribute("src") === toScript.getAttribute("src")) {
      EXECUTED_SCRIPTS.add(fromScript);
      return;
    }
    const activeScript = createActivatedScript(toScript);
    if (activeScript) {
      fromScript.parentNode?.replaceChild(activeScript, fromScript);
    }
  }
  function getElementKey(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      const internalKey = el._ux_key ?? el._nexus_key;
      if (internalKey !== void 0 && internalKey !== null && internalKey !== "") {
        return String(internalKey);
      }
      return el.getAttribute("data-key") || el.id || null;
    }
    return null;
  }
  function removeNode(node, config) {
    if (runCallback(config, "beforeNodeRemoved", node) === false)
      return;
    node.parentNode?.removeChild(node);
    runCallback(config, "afterNodeRemoved", node);
  }
  function morphChildren(fromParent, toParent, config) {
    const fromChildren = Array.from(fromParent.childNodes);
    const toChildren = Array.from(toParent.childNodes);
    const fromKeyMap = /* @__PURE__ */ new Map();
    const fromNoKeyList = [];
    fromChildren.forEach((child) => {
      const key = getElementKey(child);
      if (key) {
        fromKeyMap.set(key, child);
      } else {
        fromNoKeyList.push(child);
      }
    });
    let currentFromChild = fromParent.firstChild;
    toChildren.forEach((toChild) => {
      const isIframe = toChild instanceof HTMLIFrameElement;
      const key = getElementKey(toChild);
      let matchedFromChild = null;
      if (key) {
        matchedFromChild = fromKeyMap.get(key) || null;
        if (matchedFromChild) {
          fromKeyMap.delete(key);
        }
      } else {
        const matchIdx = fromNoKeyList.findIndex(
          (node) => node.nodeType === toChild.nodeType && (node.nodeType !== Node.ELEMENT_NODE || node.tagName === toChild.tagName)
        );
        if (matchIdx !== -1) {
          matchedFromChild = fromNoKeyList.splice(matchIdx, 1)[0];
        }
      }
      if (matchedFromChild) {
        if (isIframe && matchedFromChild instanceof HTMLIFrameElement) {
          const fromEl = matchedFromChild;
          const toEl = toChild;
          Array.from(fromEl.attributes).forEach((attr) => {
            if (!toEl.hasAttribute(attr.name))
              fromEl.removeAttribute(attr.name);
          });
          Array.from(toEl.attributes).forEach((attr) => {
            if (attr.name === "src" && fromEl.getAttribute("src") === attr.value)
              return;
            fromEl.setAttribute(attr.name, attr.value);
          });
        } else {
          if (matchedFromChild !== currentFromChild) {
            if (typeof fromParent.moveBefore === "function" && matchedFromChild.parentNode === fromParent) {
              fromParent.moveBefore(matchedFromChild, currentFromChild);
            } else {
              fromParent.insertBefore(matchedFromChild, currentFromChild);
            }
          } else {
            currentFromChild = currentFromChild.nextSibling;
          }
          morphNodes(matchedFromChild, toChild, config);
        }
      } else {
        const newNode = toChild.cloneNode(true);
        if (runCallback(config, "beforeNodeAdded", newNode) !== false) {
          fromParent.insertBefore(newNode, currentFromChild);
          runCallback(config, "afterNodeAdded", newNode);
          if (newNode instanceof HTMLScriptElement) {
            if (!newNode.closest("[data-ignore], [data-markdown], pre, code")) {
              const activeScript = createActivatedScript(newNode);
              if (activeScript)
                newNode.parentNode?.replaceChild(activeScript, newNode);
            }
          } else if (newNode instanceof HTMLElement) {
            const scripts = newNode.querySelectorAll("script");
            scripts.forEach((script) => {
              if (script.closest("[data-ignore], [data-markdown], pre, code"))
                return;
              const activeScript = createActivatedScript(script);
              if (activeScript)
                script.parentNode?.replaceChild(activeScript, script);
            });
          }
        }
      }
    });
    fromKeyMap.forEach((node) => {
      removeNode(node, config);
    });
    fromNoKeyList.forEach((node) => {
      removeNode(node, config);
    });
  }
  function morphNodes(from, to, config) {
    if (runCallback(config, "beforeNodeMorphed", from, to) === false) {
      return;
    }
    if (from instanceof HTMLHeadElement && to instanceof HTMLHeadElement) {
      morphHead(from, to, config);
      return;
    }
    if (from instanceof HTMLScriptElement && to instanceof HTMLScriptElement) {
      morphScript(from, to);
      return;
    }
    if (from.nodeType !== to.nodeType) {
      teardownSubtree(from, true);
      from.parentElement?.replaceChild(to.cloneNode(true), from);
      return;
    }
    if (from.nodeType === Node.TEXT_NODE || from.nodeType === Node.COMMENT_NODE) {
      if (from.nodeValue !== to.nodeValue) {
        from.nodeValue = to.nodeValue;
      }
      return;
    }
    if (from.nodeType !== Node.ELEMENT_NODE)
      return;
    const fromEl = from;
    const toEl = to;
    if (fromEl.tagName !== toEl.tagName) {
      teardownSubtree(fromEl, true);
      fromEl.parentElement?.replaceChild(toEl.cloneNode(true), fromEl);
      return;
    }
    const fromAttrs = fromEl.attributes;
    const toAttrs = toEl.attributes;
    for (let i = fromAttrs.length - 1; i >= 0; i--) {
      const attr = fromAttrs[i];
      if (!toEl.hasAttribute(attr.name)) {
        fromEl.removeAttribute(attr.name);
      }
    }
    for (let i = 0; i < toAttrs.length; i++) {
      const attr = toAttrs[i];
      if (fromEl.getAttribute(attr.name) !== attr.value) {
        fromEl.setAttribute(attr.name, attr.value);
      }
    }
    if (fromEl instanceof HTMLInputElement && toEl instanceof HTMLInputElement) {
      if (fromEl.type === "checkbox" || fromEl.type === "radio") {
        fromEl.checked = toEl.checked;
      } else if (fromEl.type !== "file") {
        if (fromEl !== document.activeElement || !config.ignoreActiveValue) {
          fromEl.value = toEl.value;
        }
      }
    } else if (fromEl instanceof HTMLTextAreaElement && toEl instanceof HTMLTextAreaElement) {
      if (fromEl !== document.activeElement || !config.ignoreActiveValue) {
        fromEl.value = toEl.value;
      }
    } else if (fromEl instanceof HTMLSelectElement && toEl instanceof HTMLSelectElement) {
      fromEl.value = toEl.value;
    }
    morphChildren(fromEl, toEl, config);
    runCallback(config, "afterNodeMorphed", fromEl, toEl);
  }
  function morphDOM(from, to, options = {}) {
    const config = { ...defaults, ...options };
    let toNode;
    if (typeof to === "string") {
      toNode = parseHTML(to);
    } else {
      toNode = to;
    }
    if (from === document.documentElement || from.tagName === "HTML") {
      const fromHTML = from;
      const toHTML = toNode;
      const fromHead = fromHTML.querySelector("head");
      const toHead = toHTML.querySelector("head");
      if (fromHead && toHead) {
        morphHead(fromHead, toHead, config);
      }
      const fromBody = fromHTML.querySelector("body");
      const toBody = toHTML.querySelector("body");
      if (fromBody && toBody) {
        morphNodes(fromBody, toBody, config);
      }
      const fromAttrs = fromHTML.attributes;
      const toAttrs = toHTML.attributes;
      for (let i = fromAttrs.length - 1; i >= 0; i--) {
        const attr = fromAttrs[i];
        if (!toHTML.hasAttribute(attr.name))
          fromHTML.removeAttribute(attr.name);
      }
      for (let i = 0; i < toAttrs.length; i++) {
        const attr = toAttrs[i];
        fromHTML.setAttribute(attr.name, attr.value);
      }
    } else {
      if (config.morphStyle === "innerHTML") {
        const toParent = toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE || toNode.nodeType === Node.ELEMENT_NODE ? toNode : parseHTML(`<div>${to}</div>`);
        morphChildren(from, toParent, config);
      } else {
        const targetNode = toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? toNode.firstChild || toNode : toNode;
        morphNodes(from, targetNode, config);
        if (toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE && toNode.childNodes.length > 1) {
          let sibling = from.nextSibling;
          const parent = from.parentNode;
          if (parent) {
            Array.from(toNode.childNodes).slice(1).forEach((node) => {
              parent.insertBefore(node.cloneNode(true), sibling);
            });
          }
        }
      }
    }
    from.dispatchEvent(new CustomEvent("ux:dom-morphed", { bubbles: true }));
  }
  var nexusClassMap = /* @__PURE__ */ new WeakMap();
  function reconcileClass(el, value) {
    const currentAdded = nexusClassMap.get(el) || /* @__PURE__ */ new Set();
    const toAdd = /* @__PURE__ */ new Set();
    const process = (val) => {
      if (!val)
        return;
      if (typeof val === "string") {
        val.split(/\s+/).filter(Boolean).forEach((c) => toAdd.add(c));
      } else if (Array.isArray(val)) {
        val.forEach(process);
      } else if (typeof val === "object") {
        Object.entries(val).forEach(([cls, cond]) => {
          let isMatch = false;
          if (typeof cond === "object" && cond !== null) {
            isMatch = Object.values(cond).every((v) => !!v);
          } else {
            isMatch = !!cond;
          }
          if (isMatch)
            cls.split(/\s+/).filter(Boolean).forEach((c) => toAdd.add(c));
        });
      }
    };
    process(value);
    currentAdded.forEach((cls) => {
      if (!toAdd.has(cls)) {
        el.classList.remove(cls);
        currentAdded.delete(cls);
      }
    });
    toAdd.forEach((cls) => {
      if (!el.classList.contains(cls)) {
        stylesheet.adoptClass(cls, el);
        el.classList.add(cls);
      }
      currentAdded.add(cls);
    });
    if (currentAdded.size > 0)
      nexusClassMap.set(el, currentAdded);
  }
  var nexusStyleMap = /* @__PURE__ */ new WeakMap();
  function reconcileStyle(el, value) {
    const currentAdded = nexusStyleMap.get(el) || /* @__PURE__ */ new Set();
    let styleObj = {};
    if (!value) {
      styleObj = {};
    } else if (typeof value === "string") {
      value.split(";").forEach((pair) => {
        const colonIdx = pair.indexOf(":");
        if (colonIdx !== -1) {
          const prop = pair.slice(0, colonIdx).trim();
          const val = pair.slice(colonIdx + 1).trim();
          if (prop && val)
            styleObj[prop] = val;
        }
      });
    } else if (typeof value === "object") {
      styleObj = value;
    } else {
      styleObj = {};
    }
    Object.entries(styleObj).forEach(([prop, val]) => {
      const cssProp = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      if (val !== null && val !== void 0 && val !== false) {
        el.style.setProperty(cssProp, String(val));
        currentAdded.add(cssProp);
      } else {
        el.style.removeProperty(cssProp);
        currentAdded.delete(cssProp);
      }
    });
    currentAdded.forEach((prop) => {
      if (!(prop in styleObj) && !(prop.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()) in styleObj)) {
        el.style.removeProperty(prop);
        currentAdded.delete(prop);
      }
    });
    if (currentAdded.size > 0) {
      nexusStyleMap.set(el, currentAdded);
    } else {
      nexusStyleMap.delete(el);
    }
  }
  function deepEqual(a, b) {
    if (a === b)
      return true;
    if (typeof a !== "object" || a === null || typeof b !== "object" || b === null)
      return false;
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || a.length !== b.length)
        return false;
      for (let i = 0; i < a.length; i++) {
        if (!deepEqual(a[i], b[i]))
          return false;
      }
      return true;
    }
    if (Array.isArray(b))
      return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length)
      return false;
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }

  // ux/src/engine/fetch.ts
  init_debug();
  init_consts();
  var fetchCache = /* @__PURE__ */ new Map();
  var fetchUtilities = {
    request: (url, options, el) => {
      const isGetOrHead = !options.method || options.method.toUpperCase() === "GET" || options.method.toUpperCase() === "HEAD";
      if (isGetOrHead) {
        return cacheEngine.fetchWithCache(url, {
          storage: "session",
          responseType: options.responseType || "text",
          onUpdate: (freshData) => {
            el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-success`, {
              bubbles: true,
              cancelable: false,
              detail: { url, options, data: freshData }
            }));
          }
        });
      }
      const cacheKey = `${url}:${options.method || "POST"}:${options.responseType || "text"}`;
      if (!options.body && fetchCache.has(cacheKey)) {
        return fetchCache.get(cacheKey);
      }
      const promise = (async () => {
        let controller;
        try {
          controller = new AbortController();
          const signal = controller.signal;
          const fetchOptions = {
            ...options,
            signal
          };
          const response = await fetch(url, fetchOptions);
          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }
          const data = await readResponseBody(response, options.responseType);
          el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-success`, {
            bubbles: true,
            cancelable: false,
            detail: { url, options, data, response }
          }));
          return data;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") {
            if (document.documentElement.hasAttribute("data-debug")) {
              console.warn(`Fetch request to ${url} was aborted.`);
            }
          } else {
            reportError(new Error(`Failed to fetch from ${url}: ${errMsg(e)}`), el);
          }
          el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-error`, {
            bubbles: true,
            cancelable: false,
            detail: { url, options, error: e }
          }));
          throw e;
        }
      })();
      if (!options.body) {
        fetchCache.set(cacheKey, promise);
        promise.finally(() => {
          fetchCache.delete(cacheKey);
        });
      }
      return promise;
    },
    /**
     * Creates a deeply reactive Suspense proxy that throws its pending Promise when accessed.
     * This allows UX to gracefully pause elementBoundEffect until the fetch completes.
     */
    createSuspenseProxy: (promise) => {
      let isResolved = false;
      let isRejected = false;
      let parsedResult = void 0;
      let error;
      promise.then(
        (res) => {
          isResolved = true;
          if (typeof res === "string") {
            try {
              parsedResult = JSON.parse(res);
            } catch {
              parsedResult = res;
            }
          } else {
            parsedResult = res;
          }
          if (parsedResult && typeof parsedResult === "object") {
            const obj = parsedResult;
            const envelopes = ["data", "results", "items", "value", "_embedded", "entries"];
            for (const envelope of envelopes) {
              if (obj[envelope] !== void 0) {
                parsedResult = obj[envelope];
                break;
              }
            }
          }
        },
        (err) => {
          isRejected = true;
          error = err;
        }
      );
      return new Proxy(promise, {
        get(target, prop) {
          if (prop === "then")
            return target.then.bind(target);
          if (prop === "catch")
            return target.catch.bind(target);
          if (prop === "finally")
            return target.finally.bind(target);
          if (prop === "__v_isRef" || prop === "__v_isReactive")
            return false;
          if (isRejected)
            throw error;
          if (!isResolved)
            throw promise;
          if (parsedResult === void 0 || parsedResult === null)
            return void 0;
          const val = typeof parsedResult === "object" ? parsedResult[prop] : void 0;
          return typeof val === "function" ? val.bind(parsedResult) : val;
        }
      });
    }
  };
  var fetchModule = {
    name: "fetch",
    install: (context) => {
      context.fetch = fetchUtilities;
    }
  };

  // ux/src/engine/evaluator.ts
  init_debug();
  init_negAst();
  registerScopeProvider("__global", (_, runtime) => runtime.globalSignals());
  var currentEvalDepth = 0;
  var MAX_EVAL_DEPTH = 50;
  function evaluate(el, expression, runtime, extras) {
    if (typeof expression !== "string" || !expression || expression.trim() === "")
      return {};
    const func = compileExpression(expression, el);
    const scope = getElementScope(el, runtime);
    return executeCompiledExpression(func, el, expression, scope, runtime, extras);
  }
  function scanBalanced(expr, start, open, close) {
    let depth = 1, q = null, esc = false, i = start;
    while (i < expr.length && depth > 0) {
      const c = expr[i++];
      if (esc) {
        esc = false;
        continue;
      }
      if (q) {
        if (c === "\\")
          esc = true;
        else if (c === q)
          q = null;
        continue;
      }
      if (c === "'" || c === '"' || c === "`")
        q = c;
      else if (c === open)
        depth++;
      else if (c === close)
        depth--;
    }
    return depth === 0 ? i : -1;
  }
  function replaceScopeRules(expr) {
    if (!expr.includes("@"))
      return expr;
    let out = "", i = 0, inQuote = null, escape = false;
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
        if (ch === "\\")
          escape = true;
        else if (ch === inQuote)
          inQuote = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inQuote = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === "@") {
        const header = /^@(\w+)\s*\(/.exec(expr.slice(i));
        if (header) {
          const argStart = i + header[0].length;
          const j = scanBalanced(expr, argStart, "(", ")");
          if (j !== -1) {
            let k = j;
            while (k < expr.length && /\s/.test(expr[k]))
              k++;
            if (expr[k] === "{") {
              const bodyEnd = scanBalanced(expr, k + 1, "{", "}");
              if (bodyEnd !== -1) {
                let safeArg = expr.slice(argStart, j - 1).trim();
                if (safeArg.startsWith("'") && safeArg.endsWith("'") || safeArg.startsWith('"') && safeArg.endsWith('"')) {
                  safeArg = safeArg.slice(1, -1);
                }
                safeArg = safeArg.replace(/`/g, "\\`");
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
  function replaceGlobalShorthand(expr) {
    if (!expr.includes("#"))
      return expr;
    let out = "";
    let i = 0;
    let inQuote = null;
    let escape = false;
    const templateBraceDepths = [];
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
        if (ch === "\\") {
          escape = true;
        } else if (inQuote === "`" && ch === "$" && expr[i + 1] === "{") {
          out += "{";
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
      if (ch === "'" || ch === '"' || ch === "`") {
        inQuote = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === "{") {
        braceDepth++;
        out += ch;
        i++;
        continue;
      }
      if (ch === "}") {
        braceDepth--;
        out += ch;
        if (templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === braceDepth) {
          templateBraceDepths.pop();
          inQuote = "`";
        }
        i++;
        continue;
      }
      if (ch === "#") {
        const prev = i > 0 ? expr[i - 1] : "";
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
  function preProcessExpression(expression) {
    let processed = expression;
    if (processed.includes("@")) {
      processed = replaceScopeRules(processed);
    }
    if (processed.includes("#")) {
      processed = replaceGlobalShorthand(processed);
    }
    return processed;
  }
  function checkBalanced(expr) {
    const stack = [];
    const pairs = { "{": "}", "[": "]", "(": ")" };
    let inString = null;
    let escape = false;
    for (let i = 0; i < expr.length; i++) {
      const char = expr[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (char === "\\") {
        escape = true;
        continue;
      }
      if (inString) {
        if (char === inString)
          inString = null;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") {
        inString = char;
        continue;
      }
      if (pairs[char]) {
        stack.push({ char, pos: i });
      } else if (char === "}" || char === "]" || char === ")") {
        const last = stack.pop();
        if (!last || pairs[last.char] !== char) {
          return { type: "bracket", expected: last ? pairs[last.char] : "none", position: i };
        }
      }
    }
    if (inString) {
      return { type: "quote", expected: inString, position: expr.length };
    }
    if (stack.length > 0) {
      const last = stack[stack.length - 1];
      return { type: "bracket", expected: pairs[last.char], position: last.pos };
    }
    return null;
  }
  function validateExpression(expression, el) {
    const trimmed = expression.trim();
    let attrName = "";
    if (typeof Element !== "undefined" && el instanceof Element) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.value === expression) {
          attrName = attr.name;
          break;
        }
      }
    }
    if (attrName === "data-for") {
      if (!trimmed.includes(" in ")) {
        return {
          severity: "error",
          message: `Invalid data-for syntax: "${trimmed}". Expected "item in items".`,
          suggestion: trimmed.includes(" of ") ? `Replace 'of' with 'in': "${trimmed.replace(" of ", " in ")}"` : `Use pattern: "(item, index) in list"`,
          element: el,
          expression: trimmed
        };
      }
    }
    const balanced = checkBalanced(trimmed);
    if (balanced) {
      return {
        severity: "error",
        message: `Unbalanced ${balanced.type} in expression: "${trimmed.substring(0, 60)}..."`,
        suggestion: `Check for missing closing '${balanced.expected}' near position ${balanced.position}`,
        element: el,
        expression: trimmed
      };
    }
    return null;
  }
  var MAX_COMPILED_CACHE_SIZE = 2048;
  var compiledExpressionCache = /* @__PURE__ */ new Map();
  var LRU_REFRESH_THRESHOLD = Math.floor(MAX_COMPILED_CACHE_SIZE * 0.75);
  function compileExpression(expression, el) {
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
        diagnostic.element ? diagnostic.element.tagName.toLowerCase() : "unknown",
        expression,
        `${diagnostic.message}
\u{1F4A1} Suggestion: ${diagnostic.suggestion}`,
        el instanceof HTMLElement ? el : void 0
      );
    }
    try {
      program = parseNegProgram(processedExpression);
    } catch (e) {
      if (e instanceof SyntaxError) {
        syntaxError("eval", expression, e.message, el instanceof HTMLElement ? el : void 0);
      }
      throw e;
    }
    if (compiledExpressionCache.size >= MAX_COMPILED_CACHE_SIZE) {
      const oldestKey = compiledExpressionCache.keys().next().value;
      if (oldestKey !== void 0) {
        compiledExpressionCache.delete(oldestKey);
      }
    }
    compiledExpressionCache.set(expression, program);
    return program;
  }
  function executeCompiledExpression(program, el, expression, scope, runtime, callExtras) {
    if (currentEvalDepth > MAX_EVAL_DEPTH) {
      console.warn(`[Nexus Loop Guard] Stopped runaway evaluation at depth ${currentEvalDepth} for expression: "${expression}"`);
      return void 0;
    }
    currentEvalDepth++;
    try {
      const extras = callExtras && hasOwnKeys(callExtras) ? callExtras : void 0;
      const result = executeNegProgram(program, el, scope, extras);
      if (typeof result === "function") {
        const currentScope = extras ? Object.assign(Object.create(scope), extras) : scope;
        return result.call(el, currentScope);
      }
      return result;
    } catch (e) {
      if (e instanceof Promise)
        throw e;
      if (e instanceof TypeError && e.message.includes("Cannot read properties of") || e instanceof ReferenceError) {
        if (runtime.isDevMode) {
          try {
            getSelfHealAgent().reportResolutionFailure("expression", expression, {
              error: e.message,
              node: el
            });
          } catch (_err) {
          }
        }
        return void 0;
      } else {
        console.error(`[Evaluator Error] Expression "${expression}" failed:`, e);
        evaluationError(expression, toError(e), el);
        return void 0;
      }
    } finally {
      currentEvalDepth--;
    }
  }
  function hasOwnKeys(obj) {
    for (const _ in obj)
      return true;
    return false;
  }

  // ux/src/engine/attributeParser.ts
  init_consts();
  var parsedAttributeStructureCache = /* @__PURE__ */ new Map();
  function parseAttribute(name, _runtime, element) {
    const cached = parsedAttributeStructureCache.get(name);
    if (cached === null)
      return null;
    if (cached !== void 0) {
      return {
        name,
        value: element.getAttribute(name) || "",
        directive: cached.directive,
        argument: cached.argument,
        modifiers: [...cached.modifiers],
        target: cached.target
      };
    }
    let rawName = "";
    let isNexus = false;
    if (name.startsWith(ATTRIBUTE_PREFIX)) {
      rawName = name.slice(ATTRIBUTE_PREFIX.length);
      isNexus = true;
    } else if (name.startsWith(":")) {
      rawName = `bind-${name.slice(1)}`;
      isNexus = true;
    } else if (name.startsWith("@")) {
      rawName = `on-${name.slice(1)}`;
      isNexus = true;
    }
    if (!isNexus) {
      parsedAttributeStructureCache.set(name, null);
      return null;
    }
    let directive = void 0;
    let argument = void 0;
    const modifiers = [];
    let target = void 0;
    let state = 0;
    const rest = rawName;
    let currentTokenStart = 0;
    const len = rest.length;
    for (let i = 0; i <= len; i++) {
      const isEnd = i === len;
      const char = isEnd ? "" : rest[i];
      const isModifierDelim = char === MODIFIER_DELIMITER || char === "_" || char === ":";
      const isArgDelim = char === "-" && state < 2;
      const isDelim = isModifierDelim || isArgDelim;
      if (isDelim || isEnd) {
        if (i > currentTokenStart) {
          const token = rest.slice(currentTokenStart, i);
          if (state === 0) {
            directive = token;
          } else if (state === 1) {
            argument = argument ? argument + "-" + token : token;
          } else {
            if (token.startsWith("$(") && token.endsWith(")")) {
              target = token.slice(2, -1);
            } else {
              modifiers.push(token);
            }
          }
        }
        if (isDelim) {
          if (isModifierDelim) {
            state = 2;
          } else if (isArgDelim && state === 0) {
            state = 1;
          }
        }
        currentTokenStart = i + 1;
      }
    }
    const structure = {
      directive,
      argument,
      modifiers,
      target
    };
    parsedAttributeStructureCache.set(name, structure);
    return {
      name,
      value: element.getAttribute(name) || "",
      ...structure,
      modifiers: [...structure.modifiers]
    };
  }

  // ux/src/engine/modules.ts
  init_debug();
  init_consts();
  init_debug();
  var globalReactiveState = reactive({});
  var ModuleCoordinator = class {
    attributeModules = /* @__PURE__ */ new Map();
    actionModules = /* @__PURE__ */ new Map();
    modifierModules = /* @__PURE__ */ new Map();
    listenerModules = /* @__PURE__ */ new Map();
    observerModules = /* @__PURE__ */ new Map();
    utilityModules = /* @__PURE__ */ new Map();
    spriteModules = /* @__PURE__ */ new Map();
    scopeModules = /* @__PURE__ */ new Map();
    _scopesRegistry = {};
    directiveOrder = [];
    runtimeContext;
    initContext;
    markerDispenser = 1;
    isBooting = true;
    constructor() {
      const scopeBoundCache = /* @__PURE__ */ new WeakMap();
      registerScopeProvider("_scopes", (el) => {
        let bound = scopeBoundCache.get(el);
        if (!bound) {
          const element = el instanceof Element ? el : void 0;
          bound = new Proxy(this._scopesRegistry, {
            get: (target, prop) => {
              if (typeof prop === "string" && typeof target[prop] === "function") {
                const fn = target[prop];
                return (arg, body) => fn(arg, body, element);
              }
              return Reflect.get(target, prop);
            }
          });
          scopeBoundCache.set(el, bound);
        }
        return bound;
      });
      this.runtimeContext = {
        effect,
        stop,
        untrack,
        reactive,
        toRaw,
        isReactive,
        isReadonly,
        isProxy,
        readonly,
        shallowReactive,
        shallowReadonly,
        customRef,
        triggerRef,
        unref,
        ref,
        shallowRef,
        isRef,
        toRefs,
        toRef,
        computed,
        watch,
        onEffectCleanup,
        elementBoundEffect,
        bind: (el, value, handler, options) => {
          try {
            const [, cleanup] = elementBoundEffect(el, () => {
              const res = options?.raw ? void 0 : evaluate(el, value, this.runtimeContext);
              handler(res);
            });
            return cleanup;
          } catch (e) {
            initError("bind", `Reactive bind failed on <${el.tagName}>: ${errMsg(e)}`, el, value);
          }
        },
        morphDOM,
        fetch: fetchUtilities,
        evaluate: (el, expression, extras) => evaluate(el, expression, this.runtimeContext, extras),
        globalSignals: getGlobalSignals.bind(this),
        setGlobalSignal: setGlobalSignal.bind(this),
        localSignals: getLocalSignals.bind(this),
        localActions: getLocalActions.bind(this),
        globalActions: getGlobalActions.bind(this),
        getModifier: (name) => this.modifierModules.get(name),
        processElement: this.processElement.bind(this),
        reconcileClass,
        reconcileStyle,
        adoptStyle: (el) => {
          if (typeof this.runtimeContext._styleAdopter === "function") {
            this.runtimeContext._styleAdopter(el);
          }
        },
        parseAttribute,
        scheduler,
        reportError: (err, el, expr) => logger.error(this.runtimeContext, err.message, el, expr),
        $: (selector) => {
          if (typeof document === "undefined")
            return null;
          if (typeof this.runtimeContext._selectorResolver === "function") {
            return this.runtimeContext._selectorResolver(selector);
          }
          return document.querySelector(selector);
        },
        isDevMode: typeof document !== "undefined" ? document.documentElement.hasAttribute("data-debug") : false,
        elUniqId,
        attrHash,
        // Engine Topology (Tier 0-3)
        topology: {
          getTier: () => topology.getTier(),
          getConfig: () => topology.getTierConfig(),
          getActiveWorkers: () => topology.getActiveWorkers(),
          isSABAvailable: () => topology.isSABAvailable(),
          getLagVariance: () => topology.getLagVariance()
        },
        log: (...args) => logger.log(this.runtimeContext, ...args),
        warn: (...args) => logger.warn(this.runtimeContext, ...args),
        info: (...args) => logger.info(this.runtimeContext, ...args),
        debug: (...args) => logger.debug(this.runtimeContext, ...args),
        mcp: void 0,
        // Placeholder for initialization below
        sprites: {},
        // Namespace for all registered sprites
        registerModifier: this.registerModifierModule.bind(this),
        update: (fn) => fn()
        // Immediate execution for now
      };
      if (typeof document !== "undefined") {
        const mcpUrl = document.querySelector('meta[name="nexus-mcp-server"]')?.getAttribute("content");
        if (mcpUrl) {
          Promise.resolve().then(() => (init_mcp(), mcp_exports)).then(({ MCPClient: MCPClient2 }) => {
            this.runtimeContext.mcp = new MCPClient2(mcpUrl);
            this.runtimeContext.mcp.connect().catch(() => {
              this.runtimeContext.debug(`[Coordinator] MCP Connection skipped: ${mcpUrl}`);
            });
          }).catch(() => {
          });
        }
      }
      initSanitizingEngine(this.runtimeContext);
      this.initContext = {
        registerAttributeModule: this.registerAttributeModule.bind(this),
        registerActionModule: this.registerActionModule.bind(this),
        registerModifierModule: this.registerModifierModule.bind(this),
        registerListenerModule: this.registerListenerModule.bind(this),
        registerObserverModule: this.registerObserverModule.bind(this),
        registerUtilityModule: this.registerUtilityModule.bind(this),
        registerSpriteModule: this.registerSpriteModule.bind(this),
        registerScopeModule: this.registerScopeModule.bind(this),
        runtime: this.runtimeContext
      };
    }
    initializedRoots = /* @__PURE__ */ new Set();
    globalInitDone = false;
    dispose() {
      this.attributeModules.clear();
      this.actionModules.clear();
      this.modifierModules.clear();
      this.listenerModules.clear();
      this.observerModules.clear();
      this.utilityModules.clear();
      this.spriteModules.clear();
      this.scopeModules.clear();
      this.initializedRoots.clear();
      this.globalInitDone = false;
      disposeObservers();
      topology.dispose();
    }
    initializeModules(rootElement) {
      if (!this.globalInitDone) {
        this.globalInitDone = true;
        this.utilityModules.forEach((module, name) => {
          if (module.onGlobalInit) {
            try {
              module.onGlobalInit(this.runtimeContext);
            } catch (e) {
              this.runtimeContext.reportError(
                toError(e),
                void 0,
                `Failed to initialize module: ${name}`
              );
            }
          }
        });
        this.scopeModules.forEach((module, name) => {
          if (module.onGlobalInit) {
            try {
              module.onGlobalInit(this.runtimeContext);
            } catch (e) {
              this.runtimeContext.reportError(
                toError(e),
                void 0,
                `Failed to initialize scope module: ${name}`
              );
            }
          }
        });
      }
      this.processElement(rootElement);
      for (const existing of this.initializedRoots) {
        if (existing === rootElement || existing.contains(rootElement)) {
          this.isBooting = false;
          return;
        }
      }
      this.initializedRoots.add(rootElement);
      const cleanup = attachObserver("mutationObserver", rootElement, this.runtimeContext);
      if (cleanup) {
        const enhanced = rootElement;
        if (!enhanced[CLEANUP_FUNCTIONS_KEY])
          enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
        enhanced[CLEANUP_FUNCTIONS_KEY].set("__rootMutationObserver__", () => {
          cleanup();
          this.initializedRoots.delete(rootElement);
        });
      }
      this.listenerModules.forEach((module, name) => {
        try {
          const cleanupFn = module.listen(rootElement, this.runtimeContext);
          if (typeof cleanupFn === "function") {
            const enhanced = rootElement;
            if (!enhanced[CLEANUP_FUNCTIONS_KEY])
              enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
            enhanced[CLEANUP_FUNCTIONS_KEY].set(`__listener_${name}__`, cleanupFn);
          }
        } catch (e) {
          this.runtimeContext.reportError(
            toError(e),
            void 0,
            `Failed to start listener module: ${name}`
          );
        }
      });
      this.isBooting = false;
    }
    finishBooting() {
      this.isBooting = false;
    }
    registerModifierModule(name, module) {
      this.modifierModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerAttributeModule(name, module) {
      const key = module.attribute || name;
      this.attributeModules.set(key, module);
      if (name && name !== key) {
        this.attributeModules.set(name, module);
      }
      module.onRegister?.(this.runtimeContext);
      const index = this.directiveOrder.indexOf(key);
      if (index === -1) {
        if (module.metadata?.after?.[0]) {
          const afterIndex = this.directiveOrder.indexOf(module.metadata.after[0]);
          if (afterIndex !== -1)
            this.directiveOrder.splice(afterIndex + 1, 0, key);
          else
            this.directiveOrder.push(key);
        } else if (module.metadata?.before?.[0]) {
          let placed = false;
          for (const target of module.metadata.before) {
            const beforeIndex = this.directiveOrder.indexOf(target);
            if (beforeIndex !== -1) {
              this.directiveOrder.splice(beforeIndex, 0, key);
              placed = true;
              break;
            }
          }
          if (!placed)
            this.directiveOrder.unshift(key);
        } else if (key === "signal") {
          this.directiveOrder.unshift(key);
        } else {
          this.directiveOrder.push(key);
        }
      }
      if (!this.isBooting) {
        this.triggerScan();
      }
    }
    registerActionModule(name, module) {
      this.actionModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerListenerModule(name, module) {
      this.listenerModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerObserverModule(name, module) {
      this.observerModules.set(name, module);
      registerObserver(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerUtilityModule(name, module) {
      this.utilityModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerSpriteModule(name, module) {
      this.spriteModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
      const sprites = module.sprites(this.runtimeContext);
      const spriteKey = module.key || `$${name}`;
      this.runtimeContext.sprites[spriteKey] = sprites;
      if (typeof module.resolveForElement === "function") {
        registerScopeProvider(spriteKey, (el, rt) => module.resolveForElement(el, rt));
      } else {
        registerScopeProvider(spriteKey, () => sprites);
      }
      if (sprites && typeof sprites === "object") {
        Object.entries(sprites).forEach(([spriteName, handler]) => {
          this.registerActionModule(spriteName, {
            name: spriteName,
            handle: (_el, ...args) => typeof handler === "function" ? handler(...args) : handler
          });
        });
      }
    }
    registerScopeModule(name, module) {
      this.scopeModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
      const ruleKey = module.rule || name;
      const handler = module.scopeRule || (module.evaluate ? (q, body) => module.evaluate(q, this.runtimeContext) ? body() : void 0 : void 0);
      if (handler) {
        this._scopesRegistry[ruleKey] = handler;
      }
    }
    scanTimeout = null;
    triggerScan() {
      if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined")
        return;
      if (this.scanTimeout !== null)
        cancelAnimationFrame(this.scanTimeout);
      this.scanTimeout = requestAnimationFrame(() => {
        const roots = document.querySelectorAll(ROOT_SELECTOR);
        roots.forEach((root) => {
          if (root instanceof HTMLElement) {
            this.processElement(root, true);
          }
        });
        this.scanTimeout = null;
      });
    }
    getInitContext() {
      return this.initContext;
    }
    /**
     * Processes a DOM element and its children, applying directive modules.
     * Now supports recursive Isolation Firewalls via data-ignore.
     */
    processElement(element, forceReWalk = false, isolationLevel = "none") {
      untrack(() => this._processElementUntracked(element, forceReWalk, isolationLevel));
    }
    _processElementUntracked(element, forceReWalk = false, isolationLevel = "none") {
      let currentIsolation = isolationLevel;
      if (element.hasAttribute("data-ignore-off")) {
        currentIsolation = "none";
      } else if (element.hasAttribute("data-ignore")) {
        currentIsolation = "total";
      } else if (element.hasAttribute("data-ignore-ux")) {
        currentIsolation = "ux";
      } else if (element.hasAttribute("data-ignore-style")) {
        currentIsolation = "style";
      }
      if (currentIsolation === "total")
        return;
      if (!forceReWalk && element[MARKER_KEY])
        return;
      if (this.runtimeContext.isDevMode && !forceReWalk)
        this.runtimeContext.debug(`[Coordinator] Processing <${element.tagName}> (Isolation: ${currentIsolation})`, element);
      element[MARKER_KEY] = this.markerDispenser++;
      if (currentIsolation !== "style" && element.classList && element.classList.length > 0) {
        this.runtimeContext.adoptStyle?.(element);
      }
      if (currentIsolation !== "ux") {
        const handlersToExecute = [];
        const rawAttributes = element.attributes;
        const attrLen = rawAttributes.length;
        for (let index = 0; index < attrLen; index++) {
          const attr = rawAttributes[index];
          const attrName = attr.name;
          const c0 = attrName.charCodeAt(0);
          if (c0 !== 58 && c0 !== 64 && !attrName.startsWith(ATTRIBUTE_PREFIX))
            continue;
          try {
            const parsedAttr = this.runtimeContext.parseAttribute(attrName, this.runtimeContext, element);
            if (parsedAttr?.directive) {
              const compoundKey = parsedAttr.argument ? `${parsedAttr.directive}-${parsedAttr.argument}` : parsedAttr.directive;
              const module = this.attributeModules.get(compoundKey) || this.attributeModules.get(parsedAttr.directive);
              if (module) {
                const attrValue = attr.value;
                handlersToExecute.push({
                  directiveName: parsedAttr.directive,
                  attrName,
                  attrValue,
                  handle: () => {
                    let scopedRuntime = this.runtimeContext;
                    if (parsedAttr.modifiers && parsedAttr.modifiers.length > 0) {
                      scopedRuntime = { ...this.runtimeContext };
                      let currentEvaluate = scopedRuntime.evaluate;
                      parsedAttr.modifiers.forEach((modFull) => {
                        const dotIdx = modFull.indexOf(".");
                        const dashIdx = modFull.indexOf("-");
                        let modName = modFull;
                        let modArg = "";
                        if (dotIdx !== -1) {
                          modName = modFull.slice(0, dotIdx);
                          modArg = modFull.slice(dotIdx + 1);
                        } else if (dashIdx !== -1) {
                          modName = modFull.slice(0, dashIdx);
                          modArg = modFull.slice(dashIdx + 1);
                        }
                        const modModule = this.modifierModules.get(modName);
                        if (modModule && typeof modModule.interceptPipeline === "function") {
                          currentEvaluate = modModule.interceptPipeline(currentEvaluate, element, modArg || parsedAttr.target || "", scopedRuntime);
                        }
                      });
                      scopedRuntime.evaluate = currentEvaluate;
                    }
                    return module.handle(element, attrValue, scopedRuntime, parsedAttr);
                  },
                  originalIndex: index
                });
              }
            }
          } catch (err) {
            logger.warn(this.runtimeContext, `[Directive Isolation] Fault in attribute parse for '${attrName}' on <${element.tagName}>:`, err);
          }
        }
        if (handlersToExecute.length > 1) {
          handlersToExecute.sort((a, b) => {
            if (a.directiveName === "signal" && b.directiveName !== "signal")
              return -1;
            if (b.directiveName === "signal" && a.directiveName !== "signal")
              return 1;
            const indexA = this.directiveOrder.indexOf(a.directiveName);
            const indexB = this.directiveOrder.indexOf(b.directiveName);
            const effA = indexA === -1 ? this.directiveOrder.length : indexA;
            const effB = indexB === -1 ? this.directiveOrder.length : indexB;
            return effA === effB ? a.originalIndex - b.originalIndex : effA - effB;
          });
        }
        handlersToExecute.forEach((handler) => {
          const enhancedEl = element;
          const fullAttrName = handler.attrName;
          const hashKey = `${fullAttrName}:${this.runtimeContext.attrHash(handler.directiveName, handler.attrValue)}`;
          let elRemovals = enhancedEl[CLEANUP_FUNCTIONS_KEY];
          if (elRemovals?.has(hashKey))
            return;
          try {
            const cleanup = handler.handle();
            if (cleanup) {
              if (!elRemovals) {
                elRemovals = /* @__PURE__ */ new Map();
                enhancedEl[CLEANUP_FUNCTIONS_KEY] = elRemovals;
              }
              elRemovals.set(hashKey, cleanup);
            }
          } catch (err) {
            logger.warn(this.runtimeContext, `[Directive Isolation] Fault in execution of directive '${fullAttrName}' on <${element.tagName}>:`, err);
          }
        });
      }
      if (element[IS_TEMPLATE_KEY]) {
        return;
      }
      let child = element.firstElementChild;
      while (child) {
        const next = child.nextElementSibling;
        if (child instanceof HTMLElement || child instanceof SVGElement) {
          this.processElement(child, forceReWalk, currentIsolation);
        } else if (child instanceof Element && child.classList && child.classList.length > 0) {
          if (currentIsolation !== "style") {
            this.runtimeContext.adoptStyle(child);
            let grandchild = child.firstElementChild;
            while (grandchild) {
              const nextGc = grandchild.nextElementSibling;
              if (grandchild instanceof Element && grandchild.classList && grandchild.classList.length > 0) {
                this.runtimeContext.adoptStyle(grandchild);
              }
              grandchild = nextGc;
            }
          }
        }
        child = next;
      }
    }
  };
  function getGlobalSignals() {
    return globalReactiveState;
  }
  function setGlobalSignal(key, value) {
    globalReactiveState[key] = value;
  }
  function getLocalSignals(el) {
    const dataStack = getDataStack(el);
    return dataStack.length > 0 ? dataStack[0] : reactive({});
  }
  function getLocalActions(_el) {
    return {};
  }
  function getGlobalActions() {
    const actions = {};
    this.actionModules.forEach((module, name) => {
      const action = (...args) => module.handle(document.body, ...args);
      const proxyAction = new Proxy(action, {
        get(target, key) {
          if (key in target)
            return target[key];
          const val = module.handle[key];
          return typeof val === "function" ? val.bind(module.handle) : val;
        }
      });
      actions[name] = proxyAction;
    });
    return actions;
  }

  // ux/src/index.ts
  init_consts();
  var _idCounters = {};
  function $id(groupName = "default") {
    if (!_idCounters[groupName]) {
      _idCounters[groupName] = 1;
    } else {
      _idCounters[groupName]++;
    }
    return `${groupName}-${_idCounters[groupName]}`;
  }
  function $nextTick(cb) {
    return new Promise((resolve) => {
      scheduler.nextTick(() => {
        cb?.();
        resolve();
      });
    });
  }
  var UX = class _UX {
    _coordinator;
    reactive = reactive;
    ref = ref;
    computed = computed;
    effect = effect;
    elementBoundEffect = elementBoundEffect;
    watch = watch;
    nextTick = $nextTick;
    id = $id;
    storage = {
      local: reactiveLocalStorage,
      session: reactiveSessionStorage
    };
    predictive = corePredictiveEngine;
    cache = cacheEngine;
    topology = topology;
    selfHeal = { getHistory: getBeaconHistory };
    runInWorker = runInWorker;
    UX = _UX;
    constructor() {
      this._coordinator = new ModuleCoordinator();
      registerScopeProvider("$el", (el) => el);
      registerScopeProvider("$dispatch", (el) => (eventName, detail) => {
        if (!(el instanceof Element))
          return;
        el.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true, cancelable: true }));
      });
      registerScopeProvider("$global", (_el, runtime) => runtime.globalSignals());
      registerScopeProvider("$actions", (_el, runtime) => runtime.globalActions());
      this._coordinator.registerActionModule("$id", {
        name: "$id",
        handle: (_el, ...args) => $id(...args)
      });
      this._coordinator.registerActionModule("$nextTick", {
        name: "$nextTick",
        handle: (_el, ...args) => $nextTick(...args)
      });
      this.registerFromManifest();
      this._coordinator.finishBooting();
      this._coordinator.runtimeContext.setGlobalSignal("$predictive", corePredictiveEngine);
      this._coordinator.registerUtilityModule("fetch", fetchModule);
      initSelfHeal(this._coordinator.runtimeContext, {
        enabled: true,
        emitToConsole: this._coordinator.runtimeContext.isDevMode ?? false,
        emitToPlatform: false
      });
      this.init();
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux:ready", { bubbles: true }));
        document.dispatchEvent(new CustomEvent("nexus-ready", { bubbles: true }));
      }
    }
    registerFromManifest() {
      autoAttributes.forEach(({ name, module }) => {
        this._coordinator.registerAttributeModule(name, module.default || module);
      });
      autoSprites.forEach(({ name, module }) => {
        const spriteMod = module.default || Object.values(module).find((m) => m && typeof m.sprites === "function");
        if (spriteMod && typeof spriteMod.sprites === "function") {
          this._coordinator.registerSpriteModule(spriteMod.name || name, spriteMod);
        }
      });
      autoScopes.forEach(({ name, module }) => {
        const scopeMod = module.default || Object.values(module)[0];
        if (scopeMod) {
          this._coordinator.registerScopeModule(scopeMod.name || name, scopeMod);
        }
      });
      autoModifiers.forEach(({ name, module }) => {
        this._coordinator.registerModifierModule(name, module.default || module);
      });
      autoObservers.forEach(({ name, module }) => {
        const obsMod = module.default || Object.values(module)[0];
        if (obsMod) {
          this._coordinator.registerObserverModule(obsMod.name || name, obsMod);
        }
      });
      autoListeners.forEach(({ name, module }) => {
        const listenerMod = module.default || Object.values(module)[0];
        if (listenerMod) {
          this._coordinator.registerListenerModule(listenerMod.name || name, listenerMod);
        }
      });
    }
    init() {
      if (typeof window === "undefined")
        return;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => this.scan());
      } else {
        this.scan();
      }
    }
    scan() {
      const rawRoots = Array.from(document.querySelectorAll(ROOT_SELECTOR)).filter((n) => n instanceof HTMLElement);
      const topLevelRoots = rawRoots.filter(
        (candidate) => !rawRoots.some((other) => other !== candidate && other.contains(candidate))
      );
      topLevelRoots.forEach((root) => {
        this._coordinator.initializeModules(root);
      });
    }
    get coordinator() {
      return this._coordinator;
    }
    get coordinate() {
      return this._coordinator;
    }
    get runtime() {
      return this._coordinator.runtimeContext;
    }
    get signals() {
      return this._coordinator.runtimeContext.globalSignals();
    }
    get sprites() {
      return this._coordinator.runtimeContext.sprites;
    }
    get idb() {
      return getIndexedDBProxy();
    }
    getSignal(key) {
      return this._coordinator.runtimeContext.globalSignals()[key];
    }
    setSignal(key, value) {
      this._coordinator.runtimeContext.setGlobalSignal(key, value);
    }
    scope(el, extras) {
      return getElementScope(el, this._coordinator.runtimeContext, extras);
    }
    localSignals(el) {
      return this._coordinator.runtimeContext.localSignals(el);
    }
    evaluate(el, expr, extras) {
      return this._coordinator.runtimeContext.evaluate(el, expr, extras);
    }
    process(el, forceReWalk = false) {
      return this._coordinator.processElement(el, forceReWalk);
    }
    teardown(el, includeRoot = true) {
      return teardownSubtree(el, includeRoot);
    }
    morph(el, htmlOrNode, options) {
      return morphDOM(el, htmlOrNode, options);
    }
    action(name, fn) {
      this._coordinator.registerActionModule(name, {
        name,
        handle: (_el, ...args) => fn(...args)
      });
    }
    register(type, name, module) {
      const c = this._coordinator;
      switch (type) {
        case "attribute":
          c.registerAttributeModule(name, module);
          break;
        case "action":
          c.registerActionModule(name, module);
          break;
        case "modifier":
          c.registerModifierModule(name, module);
          break;
        case "listener":
          c.registerListenerModule(name, module);
          break;
        case "observer":
          c.registerObserverModule(name, module);
          break;
        case "utility":
          c.registerUtilityModule(name, module);
          break;
      }
    }
  };
  var uxInstance = typeof document !== "undefined" ? new UX() : null;
  var Nexus = uxInstance;
  var src_default = uxInstance;
  if (typeof document !== "undefined") {
    topology.start();
  }
  var elementUxBridgeCache = /* @__PURE__ */ new WeakMap();
  if (typeof Element !== "undefined" && !Object.getOwnPropertyDescriptor(Element.prototype, "ux")) {
    Object.defineProperty(Element.prototype, "ux", {
      configurable: true,
      get() {
        let bridge = elementUxBridgeCache.get(this);
        if (!bridge && uxInstance) {
          const el = this;
          bridge = {
            get state() {
              return el instanceof HTMLElement ? uxInstance.localSignals(el) : {};
            },
            get scope() {
              return uxInstance.scope(el);
            },
            evaluate: (expr, extras) => uxInstance.evaluate(el, expr, extras),
            morph: (htmlOrNode, options) => uxInstance.morph(el, htmlOrNode, options),
            process: (forceReWalk = false) => {
              if (el instanceof HTMLElement)
                uxInstance.process(el, forceReWalk);
            },
            teardown: (includeRoot = true) => uxInstance.teardown(el, includeRoot)
          };
          elementUxBridgeCache.set(el, bridge);
        }
        return bridge;
      }
    });
  }
  if (typeof window !== "undefined" && uxInstance) {
    globalThis.UX = uxInstance;
    globalThis.Nexus = uxInstance;
    if (globalThis.NexusHighlights && !uxInstance.Highlights) {
      uxInstance.Highlights = globalThis.NexusHighlights;
    }
    globalThis._UX_RUNTIME = uxInstance.runtime;
    globalThis._NEXUS_RUNTIME = uxInstance.runtime;
  }
})();
