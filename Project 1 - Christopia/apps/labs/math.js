// Pure deterministic bounded simulation engines for Project 1 - Christopia (Release B).
// Runs in Node tests and Web Workers (no DOM, no globals, no eval/Function).

const MAX_TOKENS = 256;
const MAX_AST_DEPTH = 64;
const AUDIO_SAMPLE_RATE = 8000;

/**
 * Normalize an integer seed for deterministic PRNG.
 * @param {number} [seed=0]
 * @returns {number}
 */
function normalizeSeed(seed = 0) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n) >>> 0;
}

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * @param {number} [seed=0]
 * @returns {() => number}
 */
function createRng(seed = 0) {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fmt(n, digits = 4) {
  if (!Number.isFinite(n)) return "NaN";
  const rounded = Math.abs(n) < 1e-12 ? 0 : Number(n.toFixed(digits));
  return String(rounded);
}

function requireInputString(input) {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("Input must be a non-empty string.");
  }
}

function clampRange(value, min, max, name) {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new RangeError(`${name} must be a finite number between ${min} and ${max}.`);
  }
  return value;
}

function clampInt(value, min, max, name) {
  if (!Number.isFinite(value) || Math.floor(value) !== value || value < min || value > max) {
    throw new RangeError(`${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

/**
 * Parse key=value (or key: value) configuration lines.
 * @param {string} input
 * @returns {Record<string, string>}
 */
function parseKeyValues(input) {
  requireInputString(input);
  const out = {};
  const lines = input.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    const colIdx = line.indexOf(":");
    let sep = -1;
    if (eqIdx !== -1 && colIdx !== -1) sep = Math.min(eqIdx, colIdx);
    else sep = eqIdx !== -1 ? eqIdx : colIdx;
    if (sep === -1) {
      if (!out._bare) out._bare = line;
      continue;
    }
    const key = line.slice(0, sep).trim().toLowerCase();
    const val = line.slice(sep + 1).trim();
    if (key) out[key] = val;
  }
  return out;
}

function parseNumberList(str, expectedLen, name) {
  const parts = str
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (expectedLen != null && parts.length !== expectedLen) {
    throw new Error(`${name} requires ${expectedLen} numbers, got ${parts.length}.`);
  }
  if (!parts.length) throw new Error(`${name} cannot be empty.`);
  return parts.map((p) => {
    const v = Number(p);
    if (!Number.isFinite(v)) throw new Error(`${name} has invalid number "${p}".`);
    return v;
  });
}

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
function compileRealExpr(expr) {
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
function compileComplexExpr(expr) {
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

// ---------------------------------------------------------------------------
// 1. 3D Surface Graphing
// ---------------------------------------------------------------------------

const SURFACE_PRESETS = [
  "f(x, y) = sin(x) * cos(y)\nxRange = -3.14, 3.14\nyRange = -3.14, 3.14\ngrid = 14\nframes = 12",
  "f(x, y) = cos(sqrt(x^2 + y^2))\nxRange = -4, 4\nyRange = -4, 4\ngrid = 14\nframes = 12",
  "f(x, y) = (x^2 - y^2) * 0.25\nxRange = -2.5, 2.5\nyRange = -2.5, 2.5\ngrid = 12\nframes = 12",
  "f(x, y) = sin(x + y) * 0.8\nxRange = -3.14, 3.14\nyRange = -3.14, 3.14\ngrid = 14\nframes = 12",
];

const surface3dLab = {
  id: "surface3d",
  title: "3D Surface Graphing",
  description: "Samples z = f(x, y) over a bounded 2D grid and animates a rotating 3D wireframe.",
  example(seed = 0) {
    return SURFACE_PRESETS[normalizeSeed(seed) % SURFACE_PRESETS.length];
  },
  run(input, seed = 0) {
    const kv = parseKeyValues(input);
    const expr = kv["f(x, y)"] || kv["f(x,y)"] || kv.f || kv.z || kv._bare;
    if (!expr) throw new Error("Provide a surface formula like f(x, y) = sin(x) * cos(y).");
    const fn = compileRealExpr(expr);

    const [xMin, xMax] = kv.xrange ? parseNumberList(kv.xrange, 2, "xRange") : [-3, 3];
    const [yMin, yMax] = kv.yrange ? parseNumberList(kv.yrange, 2, "yRange") : [-3, 3];
    clampRange(xMin, -100, 100, "xMin");
    clampRange(xMax, -100, 100, "xMax");
    clampRange(yMin, -100, 100, "yMin");
    clampRange(yMax, -100, 100, "yMax");
    if (!(xMin < xMax) || !(yMin < yMax)) {
      throw new RangeError("xRange and yRange must satisfy min < max.");
    }

    const grid = clampInt(kv.grid ? Number(kv.grid) : 14, 4, 32, "grid");
    const frameCount = clampInt(kv.frames ? Number(kv.frames) : 12, 1, 36, "frames");
    const phaseOffset = (normalizeSeed(seed) % 360) * (Math.PI / 180) * 0; // deterministic; rotation starts at 0

    const xs = Array.from({ length: grid }, (_, i) => xMin + ((xMax - xMin) * i) / (grid - 1));
    const ys = Array.from({ length: grid }, (_, j) => yMin + ((yMax - yMin) * j) / (grid - 1));

    let zMin = Infinity;
    let zMax = -Infinity;
    let zSum = 0;
    let validCount = 0;
    const baseGrid = ys.map((y) =>
      xs.map((x) => {
        const z = fn({ x, y });
        if (typeof z === "number" && Number.isFinite(z) && Math.abs(z) <= 1e6) {
          if (z < zMin) zMin = z;
          if (z > zMax) zMax = z;
          zSum += z;
          validCount++;
          return [x, y, z];
        }
        return null;
      }),
    );

    if (validCount === 0) {
      throw new Error("Surface function produced no finite values on the given domain.");
    }
    const zMean = zSum / validCount;

    const frames = [];
    for (let k = 0; k < frameCount; k++) {
      const angle = phaseOffset + (2 * Math.PI * k) / frameCount;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const rot = (pt) => [pt[0] * ca - pt[1] * sa, pt[0] * sa + pt[1] * ca, pt[2]];

      const points = [];
      const lines = [];
      const rotated = baseGrid.map((row) =>
        row.map((pt) => {
          if (!pt) return null;
          const r = rot(pt);
          points.push(r);
          return r;
        }),
      );

      for (let j = 0; j < grid; j++) {
        let seg = [];
        for (let i = 0; i < grid; i++) {
          if (rotated[j][i]) seg.push(rotated[j][i]);
          else {
            if (seg.length >= 2) lines.push(seg);
            seg = [];
          }
        }
        if (seg.length >= 2) lines.push(seg);
      }
      for (let i = 0; i < grid; i++) {
        let seg = [];
        for (let j = 0; j < grid; j++) {
          if (rotated[j][i]) seg.push(rotated[j][i]);
          else {
            if (seg.length >= 2) lines.push(seg);
            seg = [];
          }
        }
        if (seg.length >= 2) lines.push(seg);
      }

      frames.push({
        title: `Surface Frame ${k + 1}/${frameCount}`,
        detail: `z = ${expr} rotated ${fmt((angle * 180) / Math.PI, 1)}°`,
        points,
        lines,
        table: [
          ["Metric", "Value"],
          ["Grid", `${grid}x${grid}`],
          ["zMin", fmt(zMin)],
          ["zMax", fmt(zMax)],
          ["zMean", fmt(zMean)],
          ["Angle (deg)", fmt((angle * 180) / Math.PI, 1)],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 2. Animated 3D Linear Transformations (id: 'transform')
// ---------------------------------------------------------------------------

const TRANSFORM_PRESETS = [
  "0.866 -0.5 0\n0.5 0.866 0\n0 0 1.25",
  "1 0.4 0\n0 1 0.3\n0 0 1",
  "0 -1\n1 0",
  "1.5 0.5 0\n0 0.8 -0.4\n0 0.4 0.8",
];

function parsePlainMatrix(text) {
  requireInputString(text);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new Error("Provide a 2x2 or 3x3 matrix with whitespace-separated rows.");
  const rows = lines.map((line, r) =>
    line
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((entry, c) => {
        const parts = entry.split("/");
        const val =
          parts.length === 2
            ? Number(parts[0]) / Number(parts[1])
            : parts.length === 1
              ? Number(entry)
              : NaN;
        if (!Number.isFinite(val) || parts.some((p) => p === "")) {
          throw new Error(`Row ${r + 1}, entry ${c + 1}: "${entry}" is not a finite number.`);
        }
        clampRange(val, -1000, 1000, `Matrix[${r + 1}][${c + 1}]`);
        return val;
      }),
  );
  const cols = rows[0].length;
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length !== cols) {
      throw new Error(`Row ${r + 1} has ${rows[r].length} entries; expected ${cols}.`);
    }
  }
  if (!((rows.length === 2 && cols === 2) || (rows.length === 3 && cols === 3))) {
    throw new RangeError(`Matrix must be 2x2 or 3x3; got ${rows.length}x${cols}.`);
  }
  return rows;
}

function det3(m) {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

function matVec3(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

const CUBE_VERTS = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];

const CUBE_EDGES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const transformLab = {
  id: "transform",
  title: "3D Linear Transformations",
  description: "Animates a 2x2 or 3x3 Matrix Lab input from identity I to A in 3D space.",
  example(seed = 0) {
    return TRANSFORM_PRESETS[normalizeSeed(seed) % TRANSFORM_PRESETS.length];
  },
  run(input, _seed = 0) {
    const raw = parsePlainMatrix(input);
    const dim = raw.length;
    const target =
      dim === 2
        ? [
            [raw[0][0], raw[0][1], 0],
            [raw[1][0], raw[1][1], 0],
            [0, 0, 1],
          ]
        : raw;

    const steps = 12;
    const frames = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const M = [0, 1, 2].map((r) =>
        [0, 1, 2].map((c) => (1 - t) * (r === c ? 1 : 0) + t * target[r][c]),
      );

      const verts = CUBE_VERTS.map((v) => matVec3(M, v));
      const lines = CUBE_EDGES.map(([a, b]) => [verts[a], verts[b]]);
      // Basis vectors from origin
      lines.push([[0, 0, 0], matVec3(M, [1, 0, 0])]);
      lines.push([[0, 0, 0], matVec3(M, [0, 1, 0])]);
      lines.push([[0, 0, 0], matVec3(M, [0, 0, 1])]);

      const d = det3(M);
      const tr = M[0][0] + M[1][1] + M[2][2];

      frames.push({
        title: `Transform t = ${fmt(t, 2)}`,
        detail: `${dim}x${dim} linear interpolation: det = ${fmt(d)}, trace = ${fmt(tr)}`,
        points: verts,
        lines,
        table: [
          ["c1", "c2", "c3"],
          ...M.map((row) => row.map((v) => fmt(v))),
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 3. Calculus Lab
// ---------------------------------------------------------------------------

const CALCULUS_PRESETS = [
  "f(x) = x^3 - 3*x + 1\na = -1.5\nb = 2\nx0 = 1\nn = 16",
  "f(x) = sin(x) + 1.2\na = 0\nb = 3.14159\nx0 = 1.2\nn = 16",
  "f(x) = x^2\na = 0\nb = 1\nx0 = 0.5\nn = 12",
];

const calculusLab = {
  id: "calculus",
  title: "Calculus Lab",
  description: "Computes numerical derivatives, tangent lines, and Riemann/Simpson integrals.",
  example(seed = 0) {
    return CALCULUS_PRESETS[normalizeSeed(seed) % CALCULUS_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const expr = kv["f(x)"] || kv.f || kv._bare;
    if (!expr) throw new Error("Provide a function f(x) = ...");
    const fn = compileRealExpr(expr);

    const a = clampRange(kv.a !== undefined ? Number(kv.a) : 0, -100, 100, "a");
    const b = clampRange(kv.b !== undefined ? Number(kv.b) : 2, -100, 100, "b");
    if (!(a < b)) throw new RangeError("Integration bounds must satisfy a < b.");
    const x0 = clampRange(kv.x0 !== undefined ? Number(kv.x0) : (a + b) / 2, -100, 100, "x0");
    const n = clampInt(kv.n !== undefined ? Number(kv.n) : 12, 2, 64, "n");

    const h = 1e-5;
    const f0 = fn({ x: x0 });
    const df0 = (fn({ x: x0 + h }) - fn({ x: x0 - h })) / (2 * h);
    if (!Number.isFinite(f0) || !Number.isFinite(df0)) {
      throw new Error("Function or derivative is non-finite at x0.");
    }

    // Curve polyline
    const curveSamples = 48;
    const curve = [];
    for (let i = 0; i <= curveSamples; i++) {
      const x = a + ((b - a) * i) / curveSamples;
      const y = fn({ x });
      if (Number.isFinite(y)) curve.push([x, y]);
    }
    if (curve.length < 2) throw new Error("Function produced too few finite points on [a, b].");

    // Tangent segment
    const tanSpan = (b - a) * 0.25;
    const tangent = [
      [x0 - tanSpan, f0 - df0 * tanSpan],
      [x0 + tanSpan, f0 + df0 * tanSpan],
    ];

    // Simpson's rule with even M = max(2*n, 24)
    const simpsonN = n % 2 === 0 ? n : n + 1;
    const sH = (b - a) / simpsonN;
    let simpsonSum = fn({ x: a }) + fn({ x: b });
    for (let i = 1; i < simpsonN; i++) {
      const y = fn({ x: a + i * sH });
      simpsonSum += (i % 2 === 0 ? 2 : 4) * y;
    }
    const simpsonApprox = (simpsonSum * sH) / 3;

    // Animate progressive midpoint Riemann sum
    const dx = (b - a) / n;
    const frames = [];
    let runningSum = 0;
    const rects = [];
    for (let i = 0; i < n; i++) {
      const xL = a + i * dx;
      const xR = xL + dx;
      const xMid = (xL + xR) / 2;
      const yMid = fn({ x: xMid });
      if (!Number.isFinite(yMid)) throw new Error(`Non-finite value at x = ${fmt(xMid)}.`);
      runningSum += yMid * dx;
      rects.push([
        [xL, 0],
        [xL, yMid],
        [xR, yMid],
        [xR, 0],
        [xL, 0],
      ]);

      frames.push({
        title: `Riemann Step ${i + 1}/${n}`,
        detail: `Midpoint sum = ${fmt(runningSum, 5)}, Simpson = ${fmt(simpsonApprox, 5)}, f'(${fmt(x0)}) = ${fmt(df0, 5)}`,
        points: [[x0, f0], [xMid, yMid]],
        lines: [curve, tangent, ...rects],
        table: [
          ["Metric", "Value"],
          ["Subinterval", `${i + 1}/${n}`],
          ["xMid", fmt(xMid)],
          ["f(xMid)", fmt(yMid)],
          ["Riemann Sum", fmt(runningSum, 6)],
          ["Simpson Approx", fmt(simpsonApprox, 6)],
          ["f'(x0)", fmt(df0, 6)],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 4. ODE Solver (RK4)
// ---------------------------------------------------------------------------

const ODE_PRESETS = [
  "dx = y\ndy = -x - 0.15*y\nx0 = 2\ny0 = 0\ndt = 0.1\nsteps = 80",
  "dx = 1.1*x - 0.4*x*y\ndy = 0.1*x*y - 0.4*y\nx0 = 4\ny0 = 2\ndt = 0.08\nsteps = 100",
  "dx = y\ndy = (1 - x^2)*y - x\nx0 = 0.5\ny0 = 0.5\ndt = 0.08\nsteps = 100",
];

const odeLab = {
  id: "ode",
  title: "ODE Solver (RK4)",
  description: "Integrates a 2D autonomous ODE system dx/dt = f(x, y), dy/dt = g(x, y) via RK4.",
  example(seed = 0) {
    return ODE_PRESETS[normalizeSeed(seed) % ODE_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const dxExpr = kv.dx || kv["dx/dt"];
    const dyExpr = kv.dy || kv["dy/dt"];
    if (!dxExpr || !dyExpr) throw new Error("Provide both dx = ... and dy = ... equations.");

    const fx = compileRealExpr(dxExpr);
    const fy = compileRealExpr(dyExpr);
    let x = clampRange(kv.x0 !== undefined ? Number(kv.x0) : 1, -100, 100, "x0");
    let y = clampRange(kv.y0 !== undefined ? Number(kv.y0) : 0, -100, 100, "y0");
    const dt = clampRange(kv.dt !== undefined ? Number(kv.dt) : 0.05, 1e-4, 1, "dt");
    const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 60, 4, 400, "steps");

    const traj = [[x, y]];
    const states = [{ t: 0, x, y, vx: fx({ x, y }), vy: fy({ x, y }) }];

    for (let s = 1; s <= steps; s++) {
      const k1x = fx({ x, y });
      const k1y = fy({ x, y });
      const k2x = fx({ x: x + 0.5 * dt * k1x, y: y + 0.5 * dt * k1y });
      const k2y = fy({ x: x + 0.5 * dt * k1x, y: y + 0.5 * dt * k1y });
      const k3x = fx({ x: x + 0.5 * dt * k2x, y: y + 0.5 * dt * k2y });
      const k3y = fy({ x: x + 0.5 * dt * k2x, y: y + 0.5 * dt * k2y });
      const k4x = fx({ x: x + dt * k3x, y: y + dt * k3y });
      const k4y = fy({ x: x + dt * k3x, y: y + dt * k3y });

      x += (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x);
      y += (dt / 6) * (k1y + 2 * k2y + 2 * k3y + k4y);

      if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) {
        throw new RangeError(`ODE trajectory diverged at step ${s}.`);
      }
      traj.push([x, y]);
      states.push({ t: s * dt, x, y, vx: fx({ x, y }), vy: fy({ x, y }) });
    }

    const numFrames = Math.min(16, steps + 1);
    const frames = [];
    for (let f = 0; f < numFrames; f++) {
      const idx = f === numFrames - 1 ? steps : Math.round((f * steps) / (numFrames - 1));
      const st = states[idx];
      const subTraj = traj.slice(0, Math.max(2, idx + 1));
      frames.push({
        title: `ODE Step ${idx}/${steps}`,
        detail: `t = ${fmt(st.t, 3)}, state = (${fmt(st.x)}, ${fmt(st.y)})`,
        points: [[st.x, st.y]],
        lines: [subTraj],
        table: [
          ["Metric", "Value"],
          ["t", fmt(st.t, 4)],
          ["x(t)", fmt(st.x, 5)],
          ["y(t)", fmt(st.y, 5)],
          ["dx/dt", fmt(st.vx, 5)],
          ["dy/dt", fmt(st.vy, 5)],
          ["||state||", fmt(Math.hypot(st.x, st.y), 5)],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 5. Fourier Audio Lab
// ---------------------------------------------------------------------------

const FOURIER_PRESETS = [
  "freq = 220\nharmonics = 1, 0.5, 0.33, 0.25, 0.2\nduration = 0.2",
  "freq = 261.63\nharmonics = 1, 0, 0.33, 0, 0.2, 0, 0.14\nduration = 0.2",
  "freq = 196\nharmonics = 1, 0.7, 0.4, 0.2, 0.1\nduration = 0.25",
];

const fourierAudioLab = {
  id: "fourier-audio",
  title: "Fourier Audio Lab",
  description: "Synthesizes normalized 8000 Hz PCM audio from harmonic partials.",
  example(seed = 0) {
    return FOURIER_PRESETS[normalizeSeed(seed) % FOURIER_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const freq = clampRange(kv.freq !== undefined ? Number(kv.freq) : 220, 20, 3999, "freq");
    const duration = clampRange(kv.duration !== undefined ? Number(kv.duration) : 0.2, 0.02, 2.0, "duration");
    const harmonics = kv.harmonics ? parseNumberList(kv.harmonics, null, "harmonics") : [1, 0.5, 0.33];
    if (harmonics.length > 16) throw new RangeError("harmonics supports at most 16 partials.");
    harmonics.forEach((h, i) => clampRange(h, -100, 100, `harmonics[${i}]`));

    const nSamples = Math.round(duration * AUDIO_SAMPLE_RATE);
    const accum = new Float64Array(nSamples);
    const waveSamples = Math.min(128, nSamples);
    const frames = [];

    for (let m = 0; m < harmonics.length; m++) {
      const amp = harmonics[m];
      const k = m + 1;
      const omega = (2 * Math.PI * k * freq) / AUDIO_SAMPLE_RATE;
      for (let n = 0; n < nSamples; n++) {
        accum[n] += amp * Math.sin(omega * n);
      }

      let peak = 0;
      for (let n = 0; n < nSamples; n++) {
        const a = Math.abs(accum[n]);
        if (a > peak) peak = a;
      }
      const scale = peak > 0 ? 1 / peak : 1;
      const audio = Array.from({ length: nSamples }, (_, n) => accum[n] * scale);
      const waveLine = Array.from({ length: waveSamples }, (_, n) => [n / AUDIO_SAMPLE_RATE, audio[n]]);
      const spectrumPts = harmonics.slice(0, k).map((w, idx) => [(idx + 1) * freq, Math.abs(w)]);

      frames.push({
        title: `Fourier Harmonics 1..${k}`,
        detail: `f0 = ${fmt(freq, 2)} Hz, ${nSamples} samples @ ${AUDIO_SAMPLE_RATE} Hz`,
        points: spectrumPts,
        lines: [waveLine],
        audio,
        table: [
          ["Partial", "Freq (Hz)", "Weight"],
          ...harmonics.slice(0, k).map((w, idx) => [String(idx + 1), fmt((idx + 1) * freq, 2), fmt(w, 4)]),
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 6. Complex Mapping Lab
// ---------------------------------------------------------------------------

const COMPLEX_PRESETS = [
  "w = z^2\nxRange = -1.5, 1.5\nyRange = -1.5, 1.5\ngrid = 9\nframes = 10",
  "w = z^3 - 0.5*z\nxRange = -1.2, 1.2\nyRange = -1.2, 1.2\ngrid = 9\nframes = 10",
  "w = exp(0.6*z)\nxRange = -1.5, 1.5\nyRange = -2.0, 2.0\ngrid = 9\nframes = 10",
  "w = sin(z)\nxRange = -1.5, 1.5\nyRange = -1.2, 1.2\ngrid = 9\nframes = 10",
];

const complexMapLab = {
  id: "complex-map",
  title: "Complex Mapping Lab",
  description: "Animates a conformal homotopy from z to w = f(z) on a complex coordinate grid.",
  example(seed = 0) {
    return COMPLEX_PRESETS[normalizeSeed(seed) % COMPLEX_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const expr = kv.w || kv["f(z)"] || kv._bare;
    if (!expr) throw new Error("Provide a complex mapping like w = z^2.");
    const fn = compileComplexExpr(expr);

    const [xMin, xMax] = kv.xrange ? parseNumberList(kv.xrange, 2, "xRange") : [-1.5, 1.5];
    const [yMin, yMax] = kv.yrange ? parseNumberList(kv.yrange, 2, "yRange") : [-1.5, 1.5];
    if (!(xMin < xMax) || !(yMin < yMax)) throw new RangeError("xRange and yRange must satisfy min < max.");
    const grid = clampInt(kv.grid ? Number(kv.grid) : 9, 3, 20, "grid");
    const frameCount = clampInt(kv.frames ? Number(kv.frames) : 10, 2, 24, "frames");

    const zGrid = [];
    const wGrid = [];
    for (let j = 0; j < grid; j++) {
      const y = yMin + ((yMax - yMin) * j) / (grid - 1);
      const zRow = [];
      const wRow = [];
      for (let i = 0; i < grid; i++) {
        const x = xMin + ((xMax - xMin) * i) / (grid - 1);
        const z = { re: x, im: y };
        const w = fn(z);
        zRow.push(z);
        wRow.push(
          Number.isFinite(w.re) && Number.isFinite(w.im) && Math.hypot(w.re, w.im) <= 50 ? w : null,
        );
      }
      zGrid.push(zRow);
      wGrid.push(wRow);
    }

    const frames = [];
    for (let k = 0; k < frameCount; k++) {
      const t = k / (frameCount - 1);
      const points = [];
      const mapped = zGrid.map((row, j) =>
        row.map((z, i) => {
          const w = wGrid[j][i];
          if (!w) return null;
          const pt = [(1 - t) * z.re + t * w.re, (1 - t) * z.im + t * w.im];
          points.push(pt);
          return pt;
        }),
      );
      if (!points.length) throw new Error("Complex mapping produced no finite bounded points.");

      const lines = [];
      for (let j = 0; j < grid; j++) {
        let seg = [];
        for (let i = 0; i < grid; i++) {
          if (mapped[j][i]) seg.push(mapped[j][i]);
          else {
            if (seg.length >= 2) lines.push(seg);
            seg = [];
          }
        }
        if (seg.length >= 2) lines.push(seg);
      }
      for (let i = 0; i < grid; i++) {
        let seg = [];
        for (let j = 0; j < grid; j++) {
          if (mapped[j][i]) seg.push(mapped[j][i]);
          else {
            if (seg.length >= 2) lines.push(seg);
            seg = [];
          }
        }
        if (seg.length >= 2) lines.push(seg);
      }

      const center = fn({ re: (xMin + xMax) / 2, im: (yMin + yMax) / 2 });
      frames.push({
        title: `Complex Morph t = ${fmt(t, 2)}`,
        detail: `w = (1 - t)z + t(${expr})`,
        points,
        lines,
        table: [
          ["Metric", "Value"],
          ["t", fmt(t, 2)],
          ["Points", String(points.length)],
          ["Center f(z0)", `${fmt(center.re)} + ${fmt(center.im)}i`],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 7. Fractals Lab (Mandelbrot / Julia)
// ---------------------------------------------------------------------------

const FRACTAL_PRESETS = [
  "type = julia\ncRe = -0.7\ncIm = 0.27015\nsize = 20\nmaxIter = 32",
  "type = mandelbrot\ncRe = 0\ncIm = 0\nsize = 20\nmaxIter = 32",
  "type = julia\ncRe = -0.8\ncIm = 0.156\nsize = 20\nmaxIter = 32",
];

const fractalsLab = {
  id: "fractals",
  title: "Fractal Explorer",
  description: "Computes bounded Mandelbrot and Julia escape-time sets and orbit trajectories.",
  example(seed = 0) {
    return FRACTAL_PRESETS[normalizeSeed(seed) % FRACTAL_PRESETS.length];
  },
  run(input, seed = 0) {
    const kv = parseKeyValues(input);
    const type = (kv.type || "julia").toLowerCase();
    if (type !== "mandelbrot" && type !== "julia") {
      throw new Error('Fractal type must be "mandelbrot" or "julia".');
    }
    const cRe = clampRange(kv.cre !== undefined ? Number(kv.cre) : -0.7, -4, 4, "cRe");
    const cIm = clampRange(kv.cim !== undefined ? Number(kv.cim) : 0.27015, -4, 4, "cIm");
    const size = clampInt(kv.size !== undefined ? Number(kv.size) : 20, 8, 48, "size");
    const maxIter = clampInt(kv.maxiter !== undefined ? Number(kv.maxiter) : 32, 4, 128, "maxIter");

    const rng = createRng(seed);
    const probeRe = -0.5 + rng() * 0.6;
    const probeIm = -0.3 + rng() * 0.6;

    const escapeGrid = [];
    for (let j = 0; j < size; j++) {
      const y = -1.5 + (3 * j) / (size - 1);
      for (let i = 0; i < size; i++) {
        const x = -1.8 + (3.6 * i) / (size - 1);
        let zr = type === "mandelbrot" ? 0 : x;
        let zi = type === "mandelbrot" ? 0 : y;
        const kr = type === "mandelbrot" ? x : cRe;
        const ki = type === "mandelbrot" ? y : cIm;
        let iter = 0;
        while (zr * zr + zi * zi <= 4 && iter < maxIter) {
          const nr = zr * zr - zi * zi + kr;
          zi = 2 * zr * zi + ki;
          zr = nr;
          iter++;
        }
        escapeGrid.push({ x, y, iter });
      }
    }

    // Probe orbit
    const orbit = [];
    let ozr = type === "mandelbrot" ? 0 : probeRe;
    let ozi = type === "mandelbrot" ? 0 : probeIm;
    const okr = type === "mandelbrot" ? probeRe : cRe;
    const oki = type === "mandelbrot" ? probeIm : cIm;
    orbit.push([ozr, ozi, 0]);
    for (let k = 1; k <= Math.min(20, maxIter); k++) {
      const nr = ozr * ozr - ozi * ozi + okr;
      ozi = 2 * ozr * ozi + oki;
      ozr = nr;
      if (!Number.isFinite(ozr) || !Number.isFinite(ozi) || ozr * ozr + ozi * ozi > 16) break;
      orbit.push([ozr, ozi, k / maxIter]);
    }

    const frameCount = Math.min(8, maxIter);
    const frames = [];
    for (let f = 1; f <= frameCount; f++) {
      const limit = Math.max(1, Math.round((f * maxIter) / frameCount));
      let escaped = 0;
      const points = escapeGrid.map((cell) => {
        const eff = Math.min(cell.iter, limit);
        if (cell.iter < limit) escaped++;
        return [cell.x, cell.y, eff / limit];
      });
      const bounded = escapeGrid.length - escaped;
      frames.push({
        title: `${type === "mandelbrot" ? "Mandelbrot" : "Julia"} Depth ${limit}/${maxIter}`,
        detail: `${bounded}/${escapeGrid.length} bounded points`,
        points,
        lines: orbit.length >= 2 ? [orbit] : [],
        table: [
          ["Metric", "Value"],
          ["Type", type],
          ["Iter Limit", String(limit)],
          ["Bounded", String(bounded)],
          ["Escaped", String(escaped)],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 8. L-Systems Lab
// ---------------------------------------------------------------------------

const LSYSTEM_PRESETS = [
  "axiom = F\nrules = F -> F+F-F-F+F\nangle = 90\niterations = 3",
  "axiom = F-G-G\nrules = F -> F-G+F+G-F; G -> GG\nangle = 120\niterations = 3",
  "axiom = X\nrules = X -> F+[[X]-X]-F[-FX]+X; F -> FF\nangle = 25\niterations = 3",
];

const MAX_LSYSTEM_LEN = 12000;
const MAX_LSYSTEM_SEGMENTS = 6000;

const lsystemLab = {
  id: "lsystem",
  title: "L-System Growth",
  description: "Expands a deterministic L-system grammar and renders turtle geometry per generation.",
  example(seed = 0) {
    return LSYSTEM_PRESETS[normalizeSeed(seed) % LSYSTEM_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const axiom = kv.axiom;
    if (!axiom) throw new Error("Provide an axiom (e.g. axiom = F).");
    const angleDeg = clampRange(kv.angle !== undefined ? Number(kv.angle) : 90, -360, 360, "angle");
    const iterations = clampInt(kv.iterations !== undefined ? Number(kv.iterations) : 3, 0, 6, "iterations");

    const rules = {};
    if (kv.rules) {
      for (const part of kv.rules.split(";")) {
        const trimmed = part.trim();
        if (!trimmed) continue;
        const arrow = trimmed.indexOf("->");
        if (arrow === -1) throw new Error(`Invalid rule "${trimmed}". Use A -> B.`);
        const lhs = trimmed.slice(0, arrow).trim();
        const rhs = trimmed.slice(arrow + 2).trim();
        if (lhs.length !== 1) throw new Error(`Rule LHS "${lhs}" must be a single character.`);
        rules[lhs] = rhs;
      }
    }

    const angleRad = (angleDeg * Math.PI) / 180;
    const frames = [];
    let current = axiom;

    for (let gen = 0; gen <= iterations; gen++) {
      let x = 0;
      let y = 0;
      let heading = Math.PI / 2;
      const stack = [];
      const lines = [];
      const points = [[0, 0]];
      let minX = 0;
      let maxX = 0;
      let minY = 0;
      let maxY = 0;

      for (const ch of current) {
        if (ch === "F" || ch === "G") {
          const nx = x + Math.cos(heading);
          const ny = y + Math.sin(heading);
          if (lines.length >= MAX_LSYSTEM_SEGMENTS) {
            throw new RangeError(`L-system segment count exceeds bound (${MAX_LSYSTEM_SEGMENTS}).`);
          }
          lines.push([
            [x, y],
            [nx, ny],
          ]);
          x = nx;
          y = ny;
          points.push([x, y]);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        } else if (ch === "f") {
          x += Math.cos(heading);
          y += Math.sin(heading);
        } else if (ch === "+") {
          heading += angleRad;
        } else if (ch === "-") {
          heading -= angleRad;
        } else if (ch === "[") {
          stack.push({ x, y, heading });
        } else if (ch === "]") {
          const top = stack.pop();
          if (top) {
            x = top.x;
            y = top.y;
            heading = top.heading;
          }
        }
      }

      frames.push({
        title: `L-System Gen ${gen}/${iterations}`,
        detail: `Length ${current.length}, ${lines.length} segments`,
        points,
        lines,
        table: [
          ["Metric", "Value"],
          ["Generation", String(gen)],
          ["String Length", String(current.length)],
          ["Segments", String(lines.length)],
          ["Width", fmt(maxX - minX)],
          ["Height", fmt(maxY - minY)],
        ],
      });

      if (gen < iterations) {
        let next = "";
        for (const ch of current) {
          next += Object.hasOwn(rules, ch) ? rules[ch] : ch;
          if (next.length > MAX_LSYSTEM_LEN) {
            throw new RangeError(`L-system string length exceeds bound (${MAX_LSYSTEM_LEN}) at generation ${gen + 1}.`);
          }
        }
        current = next;
      }
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 9. Proofs Lab
// ---------------------------------------------------------------------------

const PROOF_PRESETS = [
  "theorem = sum_integers\nn = 8",
  "theorem = sum_odds\nn = 7",
  "theorem = geometric_half\nn = 6",
  "theorem = pythagorean\na = 3\nb = 4",
];

const proofsLab = {
  id: "proofs",
  title: "Interactive Proof Stepper",
  description: "Verifies mathematical identities step by step with geometric visuals.",
  example(seed = 0) {
    return PROOF_PRESETS[normalizeSeed(seed) % PROOF_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const theorem = (kv.theorem || "sum_integers").toLowerCase();
    const frames = [];

    if (theorem === "sum_integers") {
      const n = clampInt(kv.n !== undefined ? Number(kv.n) : 8, 1, 30, "n");
      let lhs = 0;
      const points = [];
      const rects = [];
      for (let k = 1; k <= n; k++) {
        lhs += k;
        const rhs = (k * (k + 1)) / 2;
        points.push([k, lhs]);
        rects.push([
          [k - 1, 0],
          [k - 1, k],
          [k, k],
          [k, 0],
          [k - 1, 0],
        ]);
        frames.push({
          title: `Induction Step k = ${k}/${n}`,
          detail: `1 + ... + ${k} = ${lhs} = ${k}(${k}+1)/2`,
          points: [...points],
          lines: [...rects],
          table: [
            ["k", "LHS", "RHS", "Verified"],
            [String(k), String(lhs), String(rhs), String(lhs === rhs)],
          ],
        });
      }
      return frames;
    }

    if (theorem === "sum_odds") {
      const n = clampInt(kv.n !== undefined ? Number(kv.n) : 7, 1, 30, "n");
      let lhs = 0;
      const points = [];
      const lines = [];
      for (let k = 1; k <= n; k++) {
        lhs += 2 * k - 1;
        const rhs = k * k;
        points.push([k, lhs]);
        lines.push([
          [0, 0],
          [k, 0],
          [k, k],
          [0, k],
          [0, 0],
        ]);
        frames.push({
          title: `Odd Sum Step k = ${k}/${n}`,
          detail: `Sum of first ${k} odds = ${lhs} = ${k}^2`,
          points: [...points],
          lines: [...lines],
          table: [
            ["k", "LHS", "RHS", "Verified"],
            [String(k), String(lhs), String(rhs), String(lhs === rhs)],
          ],
        });
      }
      return frames;
    }

    if (theorem === "geometric_half") {
      const n = clampInt(kv.n !== undefined ? Number(kv.n) : 6, 1, 20, "n");
      let lhs = 0;
      const points = [];
      const lines = [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
          [0, 0],
        ],
      ];
      for (let k = 1; k <= n; k++) {
        lhs += Math.pow(2, -k);
        const rhs = 1 - Math.pow(2, -k);
        points.push([k, lhs]);
        lines.push([
          [0, 0],
          [lhs, 0],
          [lhs, 1],
          [0, 1],
          [0, 0],
        ]);
        frames.push({
          title: `Geometric Sum k = ${k}/${n}`,
          detail: `Sum(2^-i) = ${fmt(lhs, 6)} = 1 - 2^-${k}`,
          points: [...points],
          lines: [...lines],
          table: [
            ["k", "LHS", "RHS", "Verified"],
            [String(k), fmt(lhs, 6), fmt(rhs, 6), String(Math.abs(lhs - rhs) < 1e-12)],
          ],
        });
      }
      return frames;
    }

    if (theorem === "pythagorean") {
      const a = clampRange(kv.a !== undefined ? Number(kv.a) : 3, 0.1, 100, "a");
      const b = clampRange(kv.b !== undefined ? Number(kv.b) : 4, 0.1, 100, "b");
      const c = Math.hypot(a, b);
      const tri = [
        [0, 0],
        [a, 0],
        [0, b],
        [0, 0],
      ];
      const sqA = [
        [0, 0],
        [a, 0],
        [a, -a],
        [0, -a],
        [0, 0],
      ];
      const sqB = [
        [0, 0],
        [0, b],
        [-b, b],
        [-b, 0],
        [0, 0],
      ];
      const sqC = [
        [a, 0],
        [0, b],
        [b, a + b],
        [a + b, a],
        [a, 0],
      ];
      return [
        {
          title: "Pythagorean Triangle",
          detail: `Right triangle with legs a=${fmt(a)}, b=${fmt(b)}, c=${fmt(c)}`,
          points: tri.slice(0, 3),
          lines: [tri],
          table: [
            ["Side", "Length", "Area"],
            ["a", fmt(a), fmt(a * a)],
            ["b", fmt(b), fmt(b * b)],
          ],
        },
        {
          title: "Pythagorean Area Proof",
          detail: `a^2 + b^2 = ${fmt(a * a + b * b)} = c^2`,
          points: tri.slice(0, 3),
          lines: [tri, sqA, sqB, sqC],
          table: [
            ["Expression", "Value", "Verified"],
            ["a^2 + b^2", fmt(a * a + b * b), "true"],
            ["c^2", fmt(c * c), String(Math.abs(a * a + b * b - c * c) < 1e-10)],
          ],
        },
      ];
    }

    throw new Error(`Unknown theorem "${theorem}". Use sum_integers, sum_odds, geometric_half, or pythagorean.`);
  },
};

// ---------------------------------------------------------------------------
// 10. Statistics Lab
// ---------------------------------------------------------------------------

const STATS_PRESETS = [
  "dist = normal\nsamples = 120\nbins = 10\nmean = 0\nstd = 1",
  "dist = uniform\nsamples = 120\nbins = 10\nmean = 0\nstd = 1",
  "dist = exponential\nsamples = 120\nbins = 10\nmean = 1\nstd = 1",
];

const statisticsLab = {
  id: "statistics",
  title: "Statistics & CLT Lab",
  description: "Draws seeded samples, computes running summary statistics, and builds a histogram.",
  example(seed = 0) {
    return STATS_PRESETS[normalizeSeed(seed) % STATS_PRESETS.length];
  },
  run(input, seed = 0) {
    const kv = parseKeyValues(input);
    const dist = (kv.dist || "normal").toLowerCase();
    if (!["normal", "uniform", "exponential"].includes(dist)) {
      throw new Error('Distribution must be "normal", "uniform", or "exponential".');
    }
    const samplesCount = clampInt(kv.samples !== undefined ? Number(kv.samples) : 120, 10, 1000, "samples");
    const bins = clampInt(kv.bins !== undefined ? Number(kv.bins) : 10, 3, 30, "bins");
    const mean = clampRange(kv.mean !== undefined ? Number(kv.mean) : 0, -1000, 1000, "mean");
    const std = clampRange(kv.std !== undefined ? Number(kv.std) : 1, 1e-4, 1000, "std");

    const rng = createRng(seed);
    const values = [];
    for (let i = 0; i < samplesCount; i++) {
      if (dist === "normal") {
        const u1 = Math.max(1e-12, rng());
        const u2 = rng();
        const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
        values.push(mean + std * z);
      } else if (dist === "uniform") {
        const half = std * Math.sqrt(3);
        values.push(mean + (2 * rng() - 1) * half);
      } else {
        const u = Math.max(1e-12, 1 - rng());
        values.push(-std * Math.log(u) + (mean - std));
      }
    }

    const frameCount = Math.min(8, samplesCount);
    const frames = [];
    for (let f = 1; f <= frameCount; f++) {
      const n = f === frameCount ? samplesCount : Math.max(2, Math.round((f * samplesCount) / frameCount));
      const slice = values.slice(0, n);
      let sum = 0;
      let minV = Infinity;
      let maxV = -Infinity;
      for (const v of slice) {
        sum += v;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
      const sMean = sum / n;
      let varSum = 0;
      for (const v of slice) varSum += (v - sMean) ** 2;
      const sStd = Math.sqrt(varSum / (n - 1));

      const sorted = [...slice].sort((a, b) => a - b);
      const median =
        n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;

      const span = maxV > minV ? maxV - minV : 1;
      const binW = span / bins;
      const counts = new Array(bins).fill(0);
      for (const v of slice) {
        const b = Math.min(bins - 1, Math.floor((v - minV) / binW));
        counts[b]++;
      }

      const lines = counts.map((c, b) => {
        const x0 = minV + b * binW;
        const x1 = x0 + binW;
        const h = c / n;
        return [
          [x0, 0],
          [x0, h],
          [x1, h],
          [x1, 0],
          [x0, 0],
        ];
      });
      const points = counts.map((c, b) => [minV + (b + 0.5) * binW, c / n]);

      frames.push({
        title: `Statistics n = ${n}/${samplesCount}`,
        detail: `${dist}: mean = ${fmt(sMean)}, std = ${fmt(sStd)}`,
        points,
        lines,
        table: [
          ["Metric", "Value"],
          ["n", String(n)],
          ["Mean", fmt(sMean, 5)],
          ["StdDev", fmt(sStd, 5)],
          ["Median", fmt(median, 5)],
          ["Min", fmt(minV, 4)],
          ["Max", fmt(maxV, 4)],
        ],
      });
    }
    return frames;
  },
};

// ---------------------------------------------------------------------------
// 11. Chaos Lab (Lorenz Attractor & Logistic Map)
// ---------------------------------------------------------------------------

const CHAOS_PRESETS = [
  "system = lorenz\nsigma = 10\nrho = 28\nbeta = 2.6667\nsteps = 240\ndt = 0.01",
  "system = logistic\nr = 3.9\nx0 = 0.2\nsteps = 80",
];

const chaosLab = {
  id: "chaos",
  title: "Chaos & Attractors",
  description: "Simulates Lorenz 3D attractor or Logistic map with sensitive dependence on initial conditions.",
  example(seed = 0) {
    return CHAOS_PRESETS[normalizeSeed(seed) % CHAOS_PRESETS.length];
  },
  run(input, _seed = 0) {
    const kv = parseKeyValues(input);
    const system = (kv.system || "lorenz").toLowerCase();

    if (system === "lorenz") {
      const sigma = clampRange(kv.sigma !== undefined ? Number(kv.sigma) : 10, 0.1, 100, "sigma");
      const rho = clampRange(kv.rho !== undefined ? Number(kv.rho) : 28, 0.1, 200, "rho");
      const beta = clampRange(kv.beta !== undefined ? Number(kv.beta) : 8 / 3, 0.1, 50, "beta");
      const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 240, 10, 600, "steps");
      const dt = clampRange(kv.dt !== undefined ? Number(kv.dt) : 0.01, 1e-4, 0.05, "dt");

      let s1 = [1, 1, 1];
      let s2 = [1.0001, 1, 1];
      const t1 = [s1];
      const t2 = [s2];

      const deriv = ([x, y, z]) => [sigma * (y - x), x * (rho - z) - y, x * y - beta * z];
      const stepRk4 = (s) => {
        const k1 = deriv(s);
        const k2 = deriv([s[0] + 0.5 * dt * k1[0], s[1] + 0.5 * dt * k1[1], s[2] + 0.5 * dt * k1[2]]);
        const k3 = deriv([s[0] + 0.5 * dt * k2[0], s[1] + 0.5 * dt * k2[1], s[2] + 0.5 * dt * k2[2]]);
        const k4 = deriv([s[0] + dt * k3[0], s[1] + dt * k3[1], s[2] + dt * k3[2]]);
        return [
          s[0] + (dt / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]),
          s[1] + (dt / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]),
          s[2] + (dt / 6) * (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]),
        ];
      };

      for (let i = 1; i <= steps; i++) {
        s1 = stepRk4(s1);
        s2 = stepRk4(s2);
        if (s1.some((v) => !Number.isFinite(v)) || s2.some((v) => !Number.isFinite(v))) {
          throw new RangeError(`Lorenz integration diverged at step ${i}.`);
        }
        t1.push(s1);
        t2.push(s2);
      }

      const frameCount = Math.min(16, steps);
      const frames = [];
      for (let f = 1; f <= frameCount; f++) {
        const idx = f === frameCount ? steps : Math.max(1, Math.round((f * steps) / frameCount));
        const p1 = t1[idx];
        const p2 = t2[idx];
        const sep = Math.hypot(p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]);
        frames.push({
          title: `Lorenz Step ${idx}/${steps}`,
          detail: `Separation ||dx|| = ${fmt(sep, 5)}`,
          points: [p1, p2],
          lines: [t1.slice(0, idx + 1), t2.slice(0, idx + 1)],
          table: [
            ["Metric", "Value"],
            ["Step", String(idx)],
            ["x1", fmt(p1[0])],
            ["y1", fmt(p1[1])],
            ["z1", fmt(p1[2])],
            ["Separation", fmt(sep, 6)],
          ],
        });
      }
      return frames;
    }

    if (system === "logistic") {
      const r = clampRange(kv.r !== undefined ? Number(kv.r) : 3.9, 0, 4, "r");
      let x1 = clampRange(kv.x0 !== undefined ? Number(kv.x0) : 0.2, 0, 1, "x0");
      let x2 = Math.min(1, x1 + 1e-4);
      const steps = clampInt(kv.steps !== undefined ? Number(kv.steps) : 80, 10, 400, "steps");

      const t1 = [[0, x1]];
      const t2 = [[0, x2]];
      for (let i = 1; i <= steps; i++) {
        x1 = r * x1 * (1 - x1);
        x2 = r * x2 * (1 - x2);
        t1.push([i, x1]);
        t2.push([i, x2]);
      }

      const frameCount = Math.min(12, steps);
      const frames = [];
      for (let f = 1; f <= frameCount; f++) {
        const idx = f === frameCount ? steps : Math.max(1, Math.round((f * steps) / frameCount));
        const sep = Math.abs(t1[idx][1] - t2[idx][1]);
        frames.push({
          title: `Logistic Step ${idx}/${steps}`,
          detail: `r = ${fmt(r)}, separation = ${fmt(sep, 5)}`,
          points: [t1[idx], t2[idx]],
          lines: [t1.slice(0, idx + 1), t2.slice(0, idx + 1)],
          table: [
            ["Metric", "Value"],
            ["Step", String(idx)],
            ["x1", fmt(t1[idx][1], 5)],
            ["x2", fmt(t2[idx][1], 5)],
            ["Separation", fmt(sep, 6)],
          ],
        });
      }
      return frames;
    }

    throw new Error(`Unknown chaos system "${system}". Use "lorenz" or "logistic".`);
  },
};

// ---------------------------------------------------------------------------
// Exported catalog
// ---------------------------------------------------------------------------

export const labs = [
  surface3dLab,
  transformLab,
  calculusLab,
  odeLab,
  fourierAudioLab,
  complexMapLab,
  fractalsLab,
  lsystemLab,
  proofsLab,
  statisticsLab,
  chaosLab,
];
