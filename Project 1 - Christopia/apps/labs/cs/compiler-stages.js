import { roundNum, makeFrame, errorFrames, validateInputString } from "./helpers.js";

function lexCompiler(source) {
  const tokens = [];
  let i = 0;
  let line = 1;
  let col = 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\n") {
      line++;
      col = 1;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      col++;
      i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const startCol = col;
      let numStr = "";
      let dots = 0;
      while (i < source.length && /[0-9.]/.test(source[i])) {
        if (source[i] === ".") dots++;
        numStr += source[i++];
        col++;
      }
      if (dots > 1 || numStr.endsWith(".")) {
        return { error: `Malformed number '${numStr}' at ${line}:${startCol}.` };
      }
      tokens.push({ type: "NUMBER", value: numStr, line, col: startCol });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      const startCol = col;
      let id = "";
      while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) {
        id += source[i++];
        col++;
      }
      const type = id === "let" || id === "return" ? id.toUpperCase() : "IDENT";
      tokens.push({ type, value: id, line, col: startCol });
      continue;
    }
    const single = { "+": "PLUS", "-": "MINUS", "*": "STAR", "/": "SLASH", "=": "EQ", "(": "LPAREN", ")": "RPAREN", ";": "SEMI" };
    if (single[ch]) {
      tokens.push({ type: single[ch], value: ch, line, col });
      i++;
      col++;
      continue;
    }
    return { error: `Unexpected character '${ch}' at ${line}:${col}.` };
  }
  tokens.push({ type: "EOF", value: "", line, col });
  return { tokens };
}

function parseCompiler(tokens) {
  let pos = 0;
  const peek = () => tokens[pos];
  const consume = (type, msg) => {
    const tok = peek();
    if (tok.type !== type) throw new Error(`${msg} (got '${tok.value || tok.type}' at ${tok.line}:${tok.col})`);
    pos++;
    return tok;
  };

  function parsePrimary() {
    const tok = peek();
    if (tok.type === "NUMBER") {
      pos++;
      return { kind: "Number", value: Number(tok.value) };
    }
    if (tok.type === "IDENT") {
      pos++;
      return { kind: "Ident", name: tok.value };
    }
    if (tok.type === "LPAREN") {
      pos++;
      const expr = parseAdd();
      consume("RPAREN", "Expected ')'");
      return expr;
    }
    throw new Error(`Expected expression at ${tok.line}:${tok.col}, got '${tok.value || tok.type}'`);
  }

  function parseUnary() {
    if (peek().type === "MINUS") {
      pos++;
      return { kind: "Unary", op: "-", arg: parseUnary() };
    }
    return parsePrimary();
  }

  function parseMul() {
    let left = parseUnary();
    while (peek().type === "STAR" || peek().type === "SLASH") {
      const op = tokens[pos++].value;
      left = { kind: "Binary", op, left, right: parseUnary() };
    }
    return left;
  }

  function parseAdd() {
    let left = parseMul();
    while (peek().type === "PLUS" || peek().type === "MINUS") {
      const op = tokens[pos++].value;
      left = { kind: "Binary", op, left, right: parseMul() };
    }
    return left;
  }

  const stmts = [];
  while (peek().type !== "EOF") {
    if (peek().type === "LET") {
      pos++;
      const id = consume("IDENT", "Expected identifier after 'let'");
      consume("EQ", "Expected '=' after identifier");
      const expr = parseAdd();
      consume("SEMI", "Expected ';' after statement");
      stmts.push({ kind: "Let", name: id.value, expr });
    } else if (peek().type === "RETURN") {
      pos++;
      const expr = parseAdd();
      consume("SEMI", "Expected ';' after return");
      stmts.push({ kind: "Return", expr });
    } else {
      const tok = peek();
      throw new Error(`Expected 'let' or 'return' at ${tok.line}:${tok.col}`);
    }
  }
  if (stmts.length === 0) throw new Error("Program contains no statements.");
  return { kind: "Program", stmts };
}

function layoutAst(ast) {
  const points = [];
  const lines = [];
  let nextX = 0;

  function childrenOf(node) {
    if (node.kind === "Program") return node.stmts;
    if (node.kind === "Let") return [node.expr];
    if (node.kind === "Return") return [node.expr];
    if (node.kind === "Binary") return [node.left, node.right];
    if (node.kind === "Unary") return [node.arg];
    return [];
  }

  function visit(node, depth) {
    const ch = childrenOf(node);
    if (ch.length === 0) {
      const pt = [nextX++, -depth];
      points.push(pt);
      return pt;
    }
    const childPts = ch.map((c) => visit(c, depth + 1));
    const avgX = childPts.reduce((s, p) => s + p[0], 0) / childPts.length;
    const pt = [roundNum(avgX, 2), -depth];
    points.push(pt);
    for (const cp of childPts) {
      lines.push([pt, cp]);
    }
    return pt;
  }

  visit(ast, 0);
  return { points, lines };
}

function runCompilerStages(input) {
  const err = validateInputString(input);
  if (err) return errorFrames("Compiler Error", err);

  // Stage 1: Lexer
  const lexRes = lexCompiler(input);
  if (lexRes.error) return errorFrames("Lexical Error", lexRes.error);
  const tokens = lexRes.tokens;
  const frames = [
    makeFrame({
      title: "Stage 1: Lexical Analysis",
      detail: `Tokenized ${tokens.length - 1} tokens.`,
      points: tokens.slice(0, -1).map((_, idx) => [idx, 1]),
      table: [
        ["#", "Type", "Value", "Line:Col"],
        ...tokens.slice(0, 24).map((t, idx) => [String(idx), t.type, t.value || "EOF", `${t.line}:${t.col}`]),
      ],
    }),
  ];

  // Stage 2: Parser
  let ast;
  try {
    ast = parseCompiler(tokens);
  } catch (e) {
    return [...frames, ...errorFrames("Syntax Error", e.message)];
  }
  const astGeom = layoutAst(ast);
  const astRows = [["Statement", "Summary"]];
  ast.stmts.forEach((s, idx) => {
    astRows.push([String(idx + 1), s.kind === "Let" ? `let ${s.name} = ...` : "return ..."]);
  });
  frames.push(
    makeFrame({
      title: "Stage 2: Parsing (AST)",
      detail: `Parsed ${ast.stmts.length} statement(s) into an AST with ${astGeom.points.length} nodes.`,
      points: astGeom.points,
      lines: astGeom.lines,
      table: astRows,
    }),
  );

  // Stage 3: Semantic Analysis
  const declared = new Set();
  const semErrors = [];
  function checkExpr(node) {
    if (node.kind === "Ident" && !declared.has(node.name)) {
      semErrors.push(`Undefined variable '${node.name}'.`);
    } else if (node.kind === "Unary") {
      checkExpr(node.arg);
    } else if (node.kind === "Binary") {
      checkExpr(node.left);
      checkExpr(node.right);
      if (node.op === "/" && node.right.kind === "Number" && node.right.value === 0) {
        semErrors.push("Division by zero literal.");
      }
    }
  }
  for (const s of ast.stmts) {
    checkExpr(s.expr);
    if (s.kind === "Let") declared.add(s.name);
  }
  if (semErrors.length > 0) {
    return [...frames, ...errorFrames("Semantic Error", semErrors.join(" "))];
  }
  frames.push(
    makeFrame({
      title: "Stage 3: Semantic Analysis",
      detail: `All ${declared.size} symbol(s) validated.`,
      table: [
        ["Symbol", "Kind"],
        ...[...declared].map((name) => [name, "number"]),
      ],
    }),
  );

  // Stage 4: Three-Address Code (TAC) IR
  const tac = [];
  let tempId = 0;
  function emitTac(node) {
    if (node.kind === "Number") return String(node.value);
    if (node.kind === "Ident") return node.name;
    if (node.kind === "Unary") {
      const a = emitTac(node.arg);
      const t = `t${tempId++}`;
      tac.push(`${t} = -${a}`);
      return t;
    }
    const l = emitTac(node.left);
    const r = emitTac(node.right);
    const t = `t${tempId++}`;
    tac.push(`${t} = ${l} ${node.op} ${r}`);
    return t;
  }
  for (const s of ast.stmts) {
    const res = emitTac(s.expr);
    if (s.kind === "Let") tac.push(`${s.name} = ${res}`);
    else tac.push(`return ${res}`);
  }
  frames.push(
    makeFrame({
      title: "Stage 4: IR Generation (TAC)",
      detail: `Generated ${tac.length} three-address code instructions.`,
      table: [["Index", "TAC Instruction"], ...tac.map((inst, idx) => [String(idx), inst])],
    }),
  );

  // Stage 5: Stack Bytecode & Execution
  const bytecode = [];
  function emitBytecode(node) {
    if (node.kind === "Number") bytecode.push({ op: "PUSH", arg: node.value });
    else if (node.kind === "Ident") bytecode.push({ op: "LOAD", arg: node.name });
    else if (node.kind === "Unary") {
      emitBytecode(node.arg);
      bytecode.push({ op: "NEG" });
    } else if (node.kind === "Binary") {
      emitBytecode(node.left);
      emitBytecode(node.right);
      const map = { "+": "ADD", "-": "SUB", "*": "MUL", "/": "DIV" };
      bytecode.push({ op: map[node.op] });
    }
  }
  for (const s of ast.stmts) {
    emitBytecode(s.expr);
    if (s.kind === "Let") bytecode.push({ op: "STORE", arg: s.name });
    else bytecode.push({ op: "RET" });
  }

  const env = new Map();
  const stack = [];
  let retVal = null;
  for (const bc of bytecode) {
    if (bc.op === "PUSH") stack.push(bc.arg);
    else if (bc.op === "LOAD") stack.push(env.get(bc.arg));
    else if (bc.op === "STORE") env.set(bc.arg, stack.pop());
    else if (bc.op === "NEG") stack.push(-stack.pop());
    else if (bc.op === "ADD") {
      const b = stack.pop();
      const a = stack.pop();
      stack.push(a + b);
    } else if (bc.op === "SUB") {
      const b = stack.pop();
      const a = stack.pop();
      stack.push(a - b);
    } else if (bc.op === "MUL") {
      const b = stack.pop();
      const a = stack.pop();
      stack.push(a * b);
    } else if (bc.op === "DIV") {
      const b = stack.pop();
      const a = stack.pop();
      if (b === 0) return [...frames, ...errorFrames("Runtime Error", "Division by zero during execution.")];
      stack.push(a / b);
    } else if (bc.op === "RET") {
      retVal = stack.pop();
      break;
    }
  }

  frames.push(
    makeFrame({
      title: "Stage 5: Bytecode & Execution",
      detail: `Executed ${bytecode.length} bytecode ops. Return value = ${retVal ?? "(none)"}`,
      points: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
      ],
      lines: [
        [
          [0, 1],
          [1, 2],
          [2, 3],
          [3, 4],
          [4, 5],
        ],
      ],
      table: [
        ["PC", "Opcode", "Operand"],
        ...bytecode.map((b, idx) => [String(idx), b.op, b.arg !== undefined ? String(b.arg) : "-"]),
        ["RESULT", "return", String(retVal ?? "(none)")],
      ],
    }),
  );

  return frames;
}

export function run(input) {
  return runCompilerStages(input);
}
