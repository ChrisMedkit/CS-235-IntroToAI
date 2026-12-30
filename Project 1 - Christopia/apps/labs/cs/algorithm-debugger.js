import { MAX_STEPS, makeFrame, errorFrames, validateInputString } from "./helpers.js";

function lexAlgo(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\n") {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
      tokens.push({ type: "OP", value: two, line });
      i += 2;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let num = "";
      while (i < source.length && /[0-9.]/.test(source[i])) num += source[i++];
      tokens.push({ type: "NUMBER", value: Number(num), line });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = "";
      while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) id += source[i++];
      tokens.push({ type: "IDENT", value: id, line });
      continue;
    }
    if ("+-*/%<>=!(){}[],;".includes(ch)) {
      tokens.push({ type: "SYM", value: ch, line });
      i++;
      continue;
    }
    throw new Error(`Unexpected character '${ch}' on line ${line}.`);
  }
  tokens.push({ type: "EOF", value: "", line });
  return tokens;
}

function parseAlgo(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = (val) => {
    const t = peek();
    if (t.value !== val) throw new Error(`Expected '${val}' on line ${t.line}, got '${t.value}'.`);
    pos++;
    return t;
  };

  function parsePrimary() {
    const t = peek();
    if (t.type === "NUMBER") {
      pos++;
      return { kind: "Lit", value: t.value };
    }
    if (t.value === "[") {
      pos++;
      const items = [];
      while (peek().value !== "]") {
        items.push(parseOr());
        if (peek().value === ",") pos++;
        else break;
      }
      eat("]");
      return { kind: "ArrayLit", items };
    }
    if (t.value === "(") {
      pos++;
      const e = parseOr();
      eat(")");
      return e;
    }
    if (t.type === "IDENT") {
      pos++;
      if (peek().value === "(") {
        pos++;
        const args = [];
        while (peek().value !== ")") {
          args.push(parseOr());
          if (peek().value === ",") pos++;
          else break;
        }
        eat(")");
        return { kind: "Call", name: t.value, args };
      }
      if (peek().value === "[") {
        pos++;
        const index = parseOr();
        eat("]");
        return { kind: "Index", name: t.value, index };
      }
      return { kind: "Var", name: t.value };
    }
    throw new Error(`Unexpected token '${t.value}' on line ${t.line}.`);
  }

  function parseUnary() {
    if (peek().value === "-" || peek().value === "!") {
      const op = tokens[pos++].value;
      return { kind: "Unary", op, arg: parseUnary() };
    }
    return parsePrimary();
  }

  function parseBin(nextFn, ops) {
    let left = nextFn();
    while (ops.includes(peek().value)) {
      const op = tokens[pos++].value;
      left = { kind: "Binary", op, left, right: nextFn() };
    }
    return left;
  }

  const parseMul = () => parseBin(parseUnary, ["*", "/", "%"]);
  const parseAdd = () => parseBin(parseMul, ["+", "-"]);
  const parseRel = () => parseBin(parseAdd, ["<", "<=", ">", ">="]);
  const parseEq = () => parseBin(parseRel, ["==", "!="]);
  const parseAnd = () => parseBin(parseEq, ["&&"]);
  const parseOr = () => parseBin(parseAnd, ["||"]);

  function parseBlock() {
    eat("{");
    const body = [];
    while (peek().value !== "}" && peek().type !== "EOF") {
      body.push(parseStmt());
    }
    eat("}");
    return body;
  }

  function parseStmt() {
    const t = peek();
    if (t.type === "IDENT" && t.value === "let") {
      pos++;
      const name = peek();
      if (name.type !== "IDENT") throw new Error(`Expected variable name on line ${t.line}.`);
      pos++;
      eat("=");
      const expr = parseOr();
      eat(";");
      return { kind: "Let", name: name.value, expr, line: t.line };
    }
    if (t.type === "IDENT" && t.value === "while") {
      pos++;
      eat("(");
      const cond = parseOr();
      eat(")");
      return { kind: "While", cond, body: parseBlock(), line: t.line };
    }
    if (t.type === "IDENT" && t.value === "if") {
      pos++;
      eat("(");
      const cond = parseOr();
      eat(")");
      const thenBody = parseBlock();
      let elseBody = [];
      if (peek().type === "IDENT" && peek().value === "else") {
        pos++;
        if (peek().type === "IDENT" && peek().value === "if") {
          elseBody = [parseStmt()];
        } else {
          elseBody = parseBlock();
        }
      }
      return { kind: "If", cond, thenBody, elseBody, line: t.line };
    }
    if (t.type === "IDENT" && t.value === "assert") {
      pos++;
      eat("(");
      const cond = parseOr();
      eat(")");
      eat(";");
      return { kind: "Assert", cond, line: t.line };
    }
    if (t.type === "IDENT" && t.value === "break") {
      pos++;
      eat(";");
      return { kind: "Break", line: t.line };
    }
    if (t.type === "IDENT" && t.value === "return") {
      pos++;
      const expr = parseOr();
      eat(";");
      return { kind: "Return", expr, line: t.line };
    }
    if (t.type === "IDENT") {
      const name = t.value;
      pos++;
      if (peek().value === "[") {
        pos++;
        const index = parseOr();
        eat("]");
        eat("=");
        const expr = parseOr();
        eat(";");
        return { kind: "SetIndex", name, index, expr, line: t.line };
      }
      eat("=");
      const expr = parseOr();
      eat(";");
      return { kind: "Assign", name, expr, line: t.line };
    }
    throw new Error(`Unexpected statement '${t.value}' on line ${t.line}.`);
  }

  const stmts = [];
  while (peek().type !== "EOF") {
    stmts.push(parseStmt());
  }
  return stmts;
}

function runAlgorithmDebugger(input) {
  const err = validateInputString(input);
  if (err) return errorFrames("Algorithm Debugger Error", err);

  let stmts;
  try {
    stmts = parseAlgo(lexAlgo(input));
  } catch (e) {
    return errorFrames("Syntax Error", e.message);
  }
  if (stmts.length === 0) return errorFrames("Algorithm Debugger Error", "No statements to execute.");

  const env = new Map();
  const frames = [];
  let steps = 0;
  let returned = false;
  let returnVal = undefined;
  let broken = false;

  function evalExpr(node) {
    if (node.kind === "Lit") return node.value;
    if (node.kind === "ArrayLit") return node.items.map(evalExpr);
    if (node.kind === "Var") {
      if (!env.has(node.name)) throw new Error(`Undefined variable '${node.name}'.`);
      return env.get(node.name);
    }
    if (node.kind === "Index") {
      const arr = env.get(node.name);
      const idx = evalExpr(node.index);
      if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) {
        throw new Error(`Index ${idx} out of bounds for '${node.name}'.`);
      }
      return arr[idx];
    }
    if (node.kind === "Call") {
      const args = node.args.map(evalExpr);
      if (node.name === "floor") return Math.floor(args[0]);
      if (node.name === "len") return Array.isArray(args[0]) ? args[0].length : 0;
      throw new Error(`Unknown built-in '${node.name}'.`);
    }
    if (node.kind === "Unary") {
      const v = evalExpr(node.arg);
      return node.op === "-" ? -v : !v;
    }
    const l = evalExpr(node.left);
    if (node.op === "&&") return Boolean(l && evalExpr(node.right));
    if (node.op === "||") return Boolean(l || evalExpr(node.right));
    const r = evalExpr(node.right);
    if (node.op === "+") return l + r;
    if (node.op === "-") return l - r;
    if (node.op === "*") return l * r;
    if (node.op === "/") {
      if (r === 0) throw new Error("Division by zero.");
      return l / r;
    }
    if (node.op === "%") return l % r;
    if (node.op === "<") return l < r;
    if (node.op === "<=") return l <= r;
    if (node.op === ">") return l > r;
    if (node.op === ">=") return l >= r;
    if (node.op === "==") return l === r;
    if (node.op === "!=") return l !== r;
    return 0;
  }

  function record(line, title, detail) {
    let arr = null;
    for (const v of env.values()) {
      if (Array.isArray(v)) {
        arr = v;
        break;
      }
    }
    const points = arr ? arr.map((v, i) => [i, Number(v) || 0]) : [];
    const lines = arr
      ? arr.map((v, i) => [
          [i, 0],
          [i, Number(v) || 0],
        ])
      : [];
    const varsTable = [
      ["Variable", "Value"],
      ...[...env.entries()].map(([k, v]) => [k, Array.isArray(v) ? `[${v.join(", ")}]` : String(v)]),
    ];
    frames.push(
      makeFrame({
        title: `Line ${line}: ${title}`,
        detail,
        points,
        lines,
        table: varsTable,
      }),
    );
  }

  function execList(list) {
    for (const stmt of list) {
      if (returned || broken || steps >= MAX_STEPS) return;
      steps += 1;
      if (stmt.kind === "Let" || stmt.kind === "Assign") {
        const val = evalExpr(stmt.expr);
        env.set(stmt.name, val);
        record(stmt.line, `${stmt.name} = ...`, `${stmt.name} = ${Array.isArray(val) ? `[${val.join(", ")}]` : val}`);
      } else if (stmt.kind === "SetIndex") {
        const arr = env.get(stmt.name);
        const idx = evalExpr(stmt.index);
        const val = evalExpr(stmt.expr);
        if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) {
          throw new Error(`Index ${idx} out of bounds for '${stmt.name}'.`);
        }
        arr[idx] = val;
        record(stmt.line, `${stmt.name}[${idx}] = ${val}`, `Updated ${stmt.name}[${idx}] to ${val}`);
      } else if (stmt.kind === "Assert") {
        const ok = Boolean(evalExpr(stmt.cond));
        record(stmt.line, ok ? "assert PASSED" : "assert FAILED", ok ? "Invariant holds." : "Assertion failed!");
        if (!ok) throw new Error(`Assertion failed on line ${stmt.line}.`);
      } else if (stmt.kind === "Break") {
        broken = true;
        record(stmt.line, "break", "Exited loop.");
        return;
      } else if (stmt.kind === "Return") {
        returnVal = evalExpr(stmt.expr);
        returned = true;
        record(stmt.line, `return ${returnVal}`, `Returned ${returnVal}`);
        return;
      } else if (stmt.kind === "If") {
        const cond = Boolean(evalExpr(stmt.cond));
        record(stmt.line, `if (${cond})`, `Branch condition evaluated to ${cond}.`);
        execList(cond ? stmt.thenBody : stmt.elseBody);
      } else if (stmt.kind === "While") {
        while (!returned && !broken && steps < MAX_STEPS && Boolean(evalExpr(stmt.cond))) {
          record(stmt.line, "while (true)", "Entering loop iteration.");
          execList(stmt.body);
        }
        broken = false;
      }
    }
  }

  try {
    execList(stmts);
  } catch (e) {
    return [...frames, ...errorFrames("Debugger Halt", e.message)];
  }

  if (steps >= MAX_STEPS) {
    frames.push(
      makeFrame({
        title: "Step Limit Reached",
        detail: `Halted after ${MAX_STEPS} steps.`,
      }),
    );
  }

  return frames;
}

export function run(input) {
  return runAlgorithmDebugger(input);
}
