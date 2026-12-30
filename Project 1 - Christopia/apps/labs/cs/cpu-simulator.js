import { MAX_STEPS, makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

function parseCpuProgram(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  const program = [];
  const labels = new Map();

  for (const raw of lines) {
    const labelOnly = raw.match(/^([a-z_][a-z0-9_]*)\s*:$/i);
    if (labelOnly) {
      labels.set(labelOnly[1], program.length);
      continue;
    }
    let line = raw;
    const inlineLabel = raw.match(/^([a-z_][a-z0-9_]*)\s*:\s*(.+)$/i);
    if (inlineLabel) {
      labels.set(inlineLabel[1], program.length);
      line = inlineLabel[2].trim();
    }
    const parts = line.split(/[\s,]+/).filter(Boolean);
    const op = parts[0].toUpperCase();
    const args = parts.slice(1);
    const validOps = new Set([
      "MOV",
      "ADD",
      "SUB",
      "MUL",
      "DIV",
      "CMP",
      "LOAD",
      "STORE",
      "JMP",
      "JZ",
      "JNZ",
      "JLT",
      "JGT",
      "HALT",
    ]);
    if (!validOps.has(op)) {
      return { error: `Unknown CPU instruction '${op}' in '${raw}'.` };
    }
    program.push({ op, args, text: line });
  }

  if (program.length === 0) return { error: "Program has no instructions." };
  return { program, labels };
}

function runCpuSimulation(input) {
  const parsed = parseCpuProgram(input);
  if (parsed.error) return errorFrames("CPU Assembly Error", parsed.error);

  const { program, labels } = parsed;
  const regs = { R0: 0, R1: 0, R2: 0, R3: 0 };
  const mem = new Array(16).fill(0);
  let pc = 0;
  let zf = 0;
  let nf = 0;
  const frames = [];

  const isReg = (s) => /^R[0-3]$/i.test(s);
  const getVal = (s) => {
    if (isReg(s)) return regs[s.toUpperCase()];
    const clean = s.startsWith("#") ? s.slice(1) : s;
    const n = Number(clean);
    if (!Number.isFinite(n)) throw new Error(`Invalid operand '${s}'.`);
    return Math.trunc(n);
  };
  const parseAddr = (s) => {
    const m = s.match(/^\[(\d+)\]$/);
    if (!m) throw new Error(`Invalid memory address '${s}', expected [0..15].`);
    const addr = Number(m[1]);
    if (addr < 0 || addr >= 16) throw new Error(`Memory address ${addr} out of bounds [0..15].`);
    return addr;
  };
  const regGeometry = () => {
    const vals = [regs.R0, regs.R1, regs.R2, regs.R3];
    const points = vals.map((v, i) => [i, v]);
    const lines = vals.map((v, i) => [
      [i, 0],
      [i, v],
    ]);
    return { points, lines };
  };

  let cycles = 0;
  let halted = false;

  try {
    while (cycles < MAX_STEPS && pc >= 0 && pc < program.length && !halted) {
      const instr = program[pc];
      const curPc = pc;
      pc += 1;
      cycles += 1;

      const { op, args } = instr;
      if (op === "HALT") {
        halted = true;
      } else if (op === "MOV") {
        if (args.length !== 2 || !isReg(args[0])) throw new Error(`Invalid MOV: '${instr.text}'`);
        regs[args[0].toUpperCase()] = getVal(args[1]);
      } else if (op === "ADD" || op === "SUB" || op === "MUL" || op === "DIV") {
        if (args.length !== 2 || !isReg(args[0])) throw new Error(`Invalid ${op}: '${instr.text}'`);
        const rd = args[0].toUpperCase();
        const rhs = getVal(args[1]);
        let res = regs[rd];
        if (op === "ADD") res += rhs;
        else if (op === "SUB") res -= rhs;
        else if (op === "MUL") res *= rhs;
        else {
          if (rhs === 0) throw new Error("Division by zero in CPU DIV.");
          res = Math.trunc(res / rhs);
        }
        regs[rd] = res;
        zf = res === 0 ? 1 : 0;
        nf = res < 0 ? 1 : 0;
      } else if (op === "CMP") {
        if (args.length !== 2) throw new Error(`Invalid CMP: '${instr.text}'`);
        const diff = getVal(args[0]) - getVal(args[1]);
        zf = diff === 0 ? 1 : 0;
        nf = diff < 0 ? 1 : 0;
      } else if (op === "LOAD") {
        if (args.length !== 2 || !isReg(args[0])) throw new Error(`Invalid LOAD: '${instr.text}'`);
        regs[args[0].toUpperCase()] = mem[parseAddr(args[1])];
      } else if (op === "STORE") {
        if (args.length !== 2 || !isReg(args[0])) throw new Error(`Invalid STORE: '${instr.text}'`);
        mem[parseAddr(args[1])] = regs[args[0].toUpperCase()];
      } else if (op === "JMP" || op === "JZ" || op === "JNZ" || op === "JLT" || op === "JGT") {
        if (args.length !== 1 || !labels.has(args[0])) {
          throw new Error(`Unknown jump target '${args[0] ?? ""}' in '${instr.text}'`);
        }
        const take =
          op === "JMP" ||
          (op === "JZ" && zf === 1) ||
          (op === "JNZ" && zf === 0) ||
          (op === "JLT" && nf === 1) ||
          (op === "JGT" && zf === 0 && nf === 0);
        if (take) pc = labels.get(args[0]);
      }

      const geom = regGeometry();
      const nonZeroMem = mem
        .map((v, i) => (v !== 0 ? `[${i}]=${v}` : null))
        .filter(Boolean)
        .join(", ");

      frames.push(
        makeFrame({
          title: `Cycle ${cycles}: ${instr.text}`,
          detail: `PC=${curPc}->${pc}, R0=${regs.R0}, R1=${regs.R1}, R2=${regs.R2}, R3=${regs.R3}, ZF=${zf}, NF=${nf}`,
          points: geom.points,
          lines: geom.lines,
          table: [
            ["Cycle", "PC", "Instruction", "R0", "R1", "R2", "R3", "ZF", "NF", "Mem"],
            [
              String(cycles),
              String(curPc),
              instr.text,
              String(regs.R0),
              String(regs.R1),
              String(regs.R2),
              String(regs.R3),
              String(zf),
              String(nf),
              nonZeroMem || "(all 0)",
            ],
          ],
        }),
      );
    }
  } catch (e) {
    return [...frames, ...errorFrames("CPU Runtime Error", e.message)];
  }

  if (!halted && cycles >= MAX_STEPS) {
    frames.push(
      makeFrame({
        title: "Cycle Limit Reached",
        detail: `Stopped after ${MAX_STEPS} cycles to prevent infinite loop.`,
        ...regGeometry(),
      }),
    );
  }

  return frames;
}

export function run(input) {
  return runCpuSimulation(input);
}
