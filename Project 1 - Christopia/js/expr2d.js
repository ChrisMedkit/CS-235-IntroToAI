// Fast, zero-dependency, safe recursive-descent mathematical expression compiler.
// Never uses eval() or new Function(). Covers standard 2D/3D expressions (sin, cos,
// polynomials, implicit multiplication like 2x or 3sin(x), powers, logs, etc.).
// Throws UnsupportedExpressionError for exotic math.js syntax so callers can fall back
// to lazy-loading vendor/mathjs/math.min.js on demand.

export class UnsupportedExpressionError extends Error {
  constructor(message) {
    super(message);
    this.name = "UnsupportedExpressionError";
  }
}

const CONSTANTS = Object.assign(Object.create(null), {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
  Infinity: Infinity,
});

const FUNCS = Object.assign(Object.create(null), {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  atan2: (y, x) => Math.atan2(y, x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  asinh: (x) => Math.asinh(x),
  acosh: (x) => Math.acosh(x),
  atanh: (x) => Math.atanh(x),
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
  cot: (x) => 1 / Math.tan(x),
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  abs: (x) => Math.abs(x),
  exp: (x) => Math.exp(x),
  log: (x, base) => (base === undefined ? Math.log(x) : Math.log(x) / Math.log(base)),
  ln: (x) => Math.log(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  sign: (x) => Math.sign(x),
  pow: (a, b) => Math.pow(a, b),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  mod: (a, b) => ((a % b) + b) % b,
});

const MAX_TOKENS = 512;
const MAX_DEPTH = 64;

function tokenize(source) {
  const tokens = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    if (ch <= " ") {
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && i + 1 < n && source[i + 1] >= "0" && source[i + 1] <= "9")) {
      let start = i;
      while (i < n && source[i] >= "0" && source[i] <= "9") i++;
      if (i < n && source[i] === ".") {
        i++;
        while (i < n && source[i] >= "0" && source[i] <= "9") i++;
      }
      if (i < n && (source[i] === "e" || source[i] === "E")) {
        const expStart = i;
        i++;
        if (i < n && (source[i] === "+" || source[i] === "-")) i++;
        const digitsStart = i;
        while (i < n && source[i] >= "0" && source[i] <= "9") i++;
        if (i === digitsStart) i = expStart;
      }
      tokens.push({ type: "num", value: Number(source.slice(start, i)) });
    } else if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      let start = i;
      while (
        i < n &&
        ((source[i] >= "a" && source[i] <= "z") ||
          (source[i] >= "A" && source[i] <= "Z") ||
          (source[i] >= "0" && source[i] <= "9") ||
          source[i] === "_")
      ) {
        i++;
      }
      tokens.push({ type: "id", value: source.slice(start, i) });
    } else if ("+-*/^%(),".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
    } else {
      throw new UnsupportedExpressionError(`Unsupported character "${ch}"`);
    }
    if (tokens.length > MAX_TOKENS) {
      throw new Error("Expression is too long.");
    }
  }
  return tokens;
}

/**
 * Compile a math expression into `(x, y) => number`.
 * Rejects unknown symbols; throws UnsupportedExpressionError for non-basic functions
 * so the caller can lazily load math.js if needed.
 * @param {string} rawExpr
 * @param {"2d"|"3d"} mode
 * @returns {(x: number, y?: number) => number}
 */
export function compileFastExpression(rawExpr, mode = "2d") {
  const cleaned = String(rawExpr).replace(/^\s*[a-z]\s*(\([^)]*\))?\s*=(?!=)/i, "").trim();
  if (!cleaned) throw new Error("Expression is empty.");
  const tokens = tokenize(cleaned);
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos] ?? null;
  const consume = () => tokens[pos++];

  function canImplicitMultiply(prev, next) {
    if (!prev || !next) return false;
    const prevEndsAtom =
      prev.type === "num" || prev.type === "id" || (prev.type === "op" && prev.value === ")");
    const nextStartsAtom =
      next.type === "num" || next.type === "id" || (next.type === "op" && next.value === "(");
    return prevEndsAtom && nextStartsAtom;
  }

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek()?.type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseMulDiv();
      const l = left;
      const r = right;
      left = op === "+" ? (x, y) => l(x, y) + r(x, y) : (x, y) => l(x, y) - r(x, y);
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    while (true) {
      const cur = peek();
      if (cur?.type === "op" && (cur.value === "*" || cur.value === "/" || cur.value === "%")) {
        const op = consume().value;
        const right = parseUnary();
        const l = left;
        const r = right;
        if (op === "*") left = (x, y) => l(x, y) * r(x, y);
        else if (op === "/") left = (x, y) => l(x, y) / r(x, y);
        else left = (x, y) => l(x, y) % r(x, y);
      } else if (cur && canImplicitMultiply(tokens[pos - 1], cur)) {
        const right = parseUnary();
        const l = left;
        const r = right;
        left = (x, y) => l(x, y) * r(x, y);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary() {
    const cur = peek();
    if (cur?.type === "op" && (cur.value === "+" || cur.value === "-")) {
      const op = consume().value;
      const operand = parseUnary();
      return op === "-" ? (x, y) => -operand(x, y) : operand;
    }
    return parsePow();
  }

  function parsePow() {
    const base = parsePrimary();
    if (peek()?.type === "op" && peek().value === "^") {
      consume();
      const exp = parseUnary(); // right-associative, allows x^-2
      return (x, y) => Math.pow(base(x, y), exp(x, y));
    }
    return base;
  }

  function parsePrimary() {
    depth++;
    if (depth > MAX_DEPTH) throw new Error("Expression nesting is too deep.");
    try {
      const cur = peek();
      if (!cur) throw new Error("Unexpected end of expression.");
      if (cur.type === "num") {
        consume();
        const v = cur.value;
        return () => v;
      }
      if (cur.type === "id") {
        consume();
        const name = cur.value;
        if (peek()?.type === "op" && peek().value === "(") {
          consume();
          const args = [];
          if (!(peek()?.type === "op" && peek().value === ")")) {
            args.push(parseAddSub());
            while (peek()?.type === "op" && peek().value === ",") {
              consume();
              args.push(parseAddSub());
            }
          }
          if (!(peek()?.type === "op" && peek().value === ")")) {
            throw new Error(`Missing closing ")" after ${name}(`);
          }
          consume();
          const fn = FUNCS[name];
          if (!fn) {
            throw new UnsupportedExpressionError(`Unsupported function "${name}"`);
          }
          if (args.length === 0) throw new Error(`Function ${name}() requires an argument.`);
          if (args.length === 1) {
            const a0 = args[0];
            return (x, y) => fn(a0(x, y));
          }
          if (args.length === 2) {
            const a0 = args[0];
            const a1 = args[1];
            return (x, y) => fn(a0(x, y), a1(x, y));
          }
          return (x, y) => fn(...args.map((a) => a(x, y)));
        }
        if (name === "x") return (x) => x;
        if (name === "y" && mode === "3d") return (_x, y) => y;
        if (name in CONSTANTS) {
          const c = CONSTANTS[name];
          return () => c;
        }
        throw new Error(`Undefined symbol ${name}`);
      }
      if (cur.type === "op" && cur.value === "(") {
        consume();
        const inner = parseAddSub();
        if (!(peek()?.type === "op" && peek().value === ")")) {
          throw new Error('Missing closing ")".');
        }
        consume();
        return inner;
      }
      throw new Error(`Unexpected token "${cur.value}".`);
    } finally {
      depth--;
    }
  }

  const fn = parseAddSub();
  if (pos < tokens.length) {
    throw new Error(`Unexpected token "${tokens[pos].value}".`);
  }
  fn(0.5, 0.5);
  return fn;
}
