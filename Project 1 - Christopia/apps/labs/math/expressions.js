const MAX_TOKENS = 256;
const MAX_AST_DEPTH = 64;
// ---------------------------------------------------------------------------
// Safe bounded expression tokenizer & recursive-descent compiler
// ---------------------------------------------------------------------------

const REAL_FUNCS = new Set([
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sinh",
  "cosh",
  "tanh",
  "exp",
  "log",
  "ln",
  "log10",
  "sqrt",
  "abs",
  "floor",
  "ceil",
  "round",
  "min",
  "max",
  "sign",
  "pow",
]);

const COMPLEX_FUNCS = new Set(["sin", "cos", "exp", "log", "ln", "sqrt", "abs", "conj"]);

function tokenizeExpr(expr, knownFuncs) {
  if (typeof expr !== "string" || !expr.trim()) {
    throw new Error("Expression cannot be empty.");
  }
  const raw = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = expr.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!match) throw new Error(`Invalid number at position ${i + 1}.`);
      const num = Number(match[0]);
      if (!Number.isFinite(num)) throw new Error(`Non-finite number "${match[0]}".`);
      raw.push({ type: "num", value: num });
      i += match[0].length;
    } else if (/[a-zA-Z_]/.test(ch)) {
      const match = expr.slice(i).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
      raw.push({ type: "id", value: match[0] });
      i += match[0].length;
    } else if ("+-*/^(),".includes(ch)) {
      raw.push({ type: "op", value: ch });
      i++;
    } else {
      throw new Error(`Unexpected character "${ch}" in expression.`);
    }
    if (raw.length > MAX_TOKENS) {
      throw new Error(`Expression exceeds maximum token limit (${MAX_TOKENS}).`);
    }
  }

  // Insert implicit multiplication where appropriate
  const tokens = [];
  for (let k = 0; k < raw.length; k++) {
    const cur = raw[k];
    tokens.push(cur);
    const next = raw[k + 1];
    if (!next) continue;
    const curIsVal =
      cur.type === "num" ||
      (cur.type === "op" && cur.value === ")") ||
      (cur.type === "id" && !(knownFuncs.has(cur.value.toLowerCase()) && next.type === "op" && next.value === "("));
    const nextIsStart =
      next.type === "num" || next.type === "id" || (next.type === "op" && next.value === "(");
    if (curIsVal && nextIsStart && !(cur.type === "num" && next.type === "num")) {
      tokens.push({ type: "op", value: "*" });
    }
  }
  return tokens;
}

function parseAst(expr, knownFuncs) {
  const tokens = tokenizeExpr(expr, knownFuncs);
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function enter() {
    depth++;
    if (depth > MAX_AST_DEPTH) {
      throw new Error(`Expression nesting exceeds maximum depth (${MAX_AST_DEPTH}).`);
    }
  }
  function leave() {
    depth--;
  }

  function parseAddSub() {
    enter();
    let left = parseMulDiv();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseMulDiv();
      left = { kind: "bin", op, left, right };
    }
    leave();
    return left;
  }

  function parseMulDiv() {
    enter();
    let left = parseUnary();
    while (peek()?.type === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = consume().value;
      const right = parseUnary();
      left = { kind: "bin", op, left, right };
    }
    leave();
    return left;
  }

  function parseUnary() {
    enter();
    if (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const arg = parseUnary();
      leave();
      return op === "-" ? { kind: "neg", arg } : arg;
    }
    const res = parsePow();
    leave();
    return res;
  }

  function parsePow() {
    enter();
    const base = parsePrimary();
    if (peek()?.type === "op" && peek().value === "^") {
      consume();
      const exp = parseUnary();
      leave();
      return { kind: "bin", op: "^", left: base, right: exp };
    }
    leave();
    return base;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error("Unexpected end of expression.");
    if (tok.type === "num") {
      consume();
      return { kind: "num", value: tok.value };
    }
    if (tok.type === "op" && tok.value === "(") {
      consume();
      const inner = parseAddSub();
      if (peek()?.type !== "op" || peek().value !== ")") {
        throw new Error("Missing closing parenthesis ')'.");
      }
      consume();
      return inner;
    }
    if (tok.type === "id") {
      consume();
      const name = tok.value.toLowerCase();
      if (peek()?.type === "op" && peek().value === "(") {
        if (!knownFuncs.has(name)) {
          throw new Error(`Unknown function "${tok.value}".`);
        }
        consume(); // '('
        const args = [];
        if (!(peek()?.type === "op" && peek().value === ")")) {
          args.push(parseAddSub());
          while (peek()?.type === "op" && peek().value === ",") {
            consume();
            args.push(parseAddSub());
          }
        }
        if (peek()?.type !== "op" || peek().value !== ")") {
          throw new Error(`Missing ')' in call to ${tok.value}.`);
        }
        consume();
        return { kind: "call", name, args };
      }
      return { kind: "var", name };
    }
    throw new Error(`Unexpected token "${tok.value}".`);
  }

  const ast = parseAddSub();
  if (pos < tokens.length) {
    throw new Error(`Unexpected token "${tokens[pos].value}" at end of expression.`);
  }
  return ast;
}

/**
 * Compile a real-valued expression into `(vars) => number`.
 * @param {string} expr
 * @returns {(vars: Record<string, number>) => number}
 */
export function compileRealExpr(expr) {
  const ast = parseAst(expr, REAL_FUNCS);
  const constants = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

  function evalNode(node, vars) {
    switch (node.kind) {
      case "num":
        return node.value;
      case "var": {
        if (Object.hasOwn(vars, node.name)) return vars[node.name];
        if (Object.hasOwn(constants, node.name)) return constants[node.name];
        throw new Error(`Unknown variable "${node.name}".`);
      }
      case "neg":
        return -evalNode(node.arg, vars);
      case "bin": {
        const a = evalNode(node.left, vars);
        const b = evalNode(node.right, vars);
        switch (node.op) {
          case "+":
            return a + b;
          case "-":
            return a - b;
          case "*":
            return a * b;
          case "/":
            return a / b;
          case "^":
            return Math.pow(a, b);
        }
        break;
      }
      case "call": {
        const args = node.args.map((a) => evalNode(a, vars));
        switch (node.name) {
          case "sin":
            return Math.sin(args[0]);
          case "cos":
            return Math.cos(args[0]);
          case "tan":
            return Math.tan(args[0]);
          case "asin":
            return Math.asin(args[0]);
          case "acos":
            return Math.acos(args[0]);
          case "atan":
            return Math.atan(args[0]);
          case "atan2":
            return Math.atan2(args[0], args[1]);
          case "sinh":
            return Math.sinh(args[0]);
          case "cosh":
            return Math.cosh(args[0]);
          case "tanh":
            return Math.tanh(args[0]);
          case "exp":
            return Math.exp(args[0]);
          case "log":
          case "ln":
            return Math.log(args[0]);
          case "log10":
            return Math.log10(args[0]);
          case "sqrt":
            return Math.sqrt(args[0]);
          case "abs":
            return Math.abs(args[0]);
          case "floor":
            return Math.floor(args[0]);
          case "ceil":
            return Math.ceil(args[0]);
          case "round":
            return Math.round(args[0]);
          case "min":
            return Math.min(...args);
          case "max":
            return Math.max(...args);
          case "sign":
            return Math.sign(args[0]);
          case "pow":
            return Math.pow(args[0], args[1]);
        }
      }
    }
    throw new Error("Unsupported AST node.");
  }

  return (vars = {}) => evalNode(ast, vars);
}

/**
 * Compile a complex-valued expression into `(z: {re: number, im: number}) => {re: number, im: number}`.
 * @param {string} expr
 */
export function compileComplexExpr(expr) {
  const ast = parseAst(expr, COMPLEX_FUNCS);

  const cAdd = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
  const cSub = (a, b) => ({ re: a.re - b.re, im: a.im - b.im });
  const cMul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
  const cDiv = (a, b) => {
    const den = b.re * b.re + b.im * b.im;
    if (den === 0) return { re: NaN, im: NaN };
    return { re: (a.re * b.re + a.im * b.im) / den, im: (a.im * b.re - a.re * b.im) / den };
  };
  const cExp = (a) => {
    const r = Math.exp(a.re);
    return { re: r * Math.cos(a.im), im: r * Math.sin(a.im) };
  };
  const cLog = (a) => {
    const r = Math.hypot(a.re, a.im);
    if (r === 0) return { re: NaN, im: NaN };
    return { re: Math.log(r), im: Math.atan2(a.im, a.re) };
  };
  const cPow = (a, b) => {
    if (b.im === 0 && Number.isInteger(b.re) && b.re >= 0 && b.re <= 12) {
      let res = { re: 1, im: 0 };
      for (let k = 0; k < b.re; k++) res = cMul(res, a);
      return res;
    }
    if (a.re === 0 && a.im === 0) return { re: 0, im: 0 };
    return cExp(cMul(b, cLog(a)));
  };

  function evalNode(node, z) {
    switch (node.kind) {
      case "num":
        return { re: node.value, im: 0 };
      case "var": {
        if (node.name === "z") return z;
        if (node.name === "i") return { re: 0, im: 1 };
        if (node.name === "pi") return { re: Math.PI, im: 0 };
        if (node.name === "e") return { re: Math.E, im: 0 };
        throw new Error(`Unknown complex variable "${node.name}". Use z, i, pi, e.`);
      }
      case "neg": {
        const v = evalNode(node.arg, z);
        return { re: -v.re, im: -v.im };
      }
      case "bin": {
        const a = evalNode(node.left, z);
        const b = evalNode(node.right, z);
        switch (node.op) {
          case "+":
            return cAdd(a, b);
          case "-":
            return cSub(a, b);
          case "*":
            return cMul(a, b);
          case "/":
            return cDiv(a, b);
          case "^":
            return cPow(a, b);
        }
        break;
      }
      case "call": {
        const a = evalNode(node.args[0], z);
        switch (node.name) {
          case "exp":
            return cExp(a);
          case "log":
          case "ln":
            return cLog(a);
          case "sin":
            return { re: Math.sin(a.re) * Math.cosh(a.im), im: Math.cos(a.re) * Math.sinh(a.im) };
          case "cos":
            return { re: Math.cos(a.re) * Math.cosh(a.im), im: -Math.sin(a.re) * Math.sinh(a.im) };
          case "sqrt": {
            const r = Math.hypot(a.re, a.im);
            const theta = Math.atan2(a.im, a.re) / 2;
            const sr = Math.sqrt(r);
            return { re: sr * Math.cos(theta), im: sr * Math.sin(theta) };
          }
          case "abs":
            return { re: Math.hypot(a.re, a.im), im: 0 };
          case "conj":
            return { re: a.re, im: -a.im };
        }
      }
    }
    throw new Error("Unsupported complex AST node.");
  }

  return (z) => evalNode(ast, z);
}
