import { MAX_STEPS, makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

function parseTuringMachine(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let start = null;
  let accept = null;
  let reject = "qrej";
  let blank = "_";
  let tapeStr = "";
  let hasTape = false;
  let inTransitions = false;
  const rules = new Map();

  for (const line of lines) {
    if (/^transitions\s*:$/i.test(line)) {
      inTransitions = true;
      continue;
    }
    const kv = line.match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (kv && !line.includes("->")) {
      inTransitions = false;
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === "start") start = val;
      else if (key === "accept") accept = val;
      else if (key === "reject") reject = val || "qrej";
      else if (key === "blank") blank = val ? val[0] : "_";
      else if (key === "tape") {
        hasTape = true;
        tapeStr = val;
      } else {
        return { error: `Unknown key '${key}' in Turing machine.` };
      }
      continue;
    }
    if (inTransitions || line.includes("->")) {
      const m = line.match(/^([^,]+),\s*(\S+)\s*->\s*([^,]+),\s*(\S+),\s*([LRS])$/i);
      if (!m) {
        return { error: `Invalid TM rule: '${line}'. Expected 'q0, 1 -> q0, 1, R'.` };
      }
      const from = m[1].trim();
      const read = m[2].trim();
      const to = m[3].trim();
      const write = m[4].trim();
      const dir = m[5].toUpperCase();
      rules.set(`${from}|${read}`, { from, read, to, write, dir });
    } else {
      return { error: `Unrecognized line: '${line}'.` };
    }
  }

  if (!start) return { error: "Missing 'start:' state." };
  if (!accept) return { error: "Missing 'accept:' state." };
  if (!hasTape) return { error: "Missing 'tape:' initial contents." };
  if (tapeStr.length > 80) return { error: "Initial tape exceeds 80 symbols." };

  return { start, accept, reject, blank, tapeStr, rules };
}

function runTuringMachine(input) {
  const parsed = parseTuringMachine(input);
  if (parsed.error) return errorFrames("Turing Machine Error", parsed.error);

  const { start, accept, reject, blank, tapeStr, rules } = parsed;
  const tape = new Map();
  for (let i = 0; i < tapeStr.length; i++) {
    tape.set(i, tapeStr[i]);
  }
  let head = 0;
  let state = start;

  function snapshot(step, ruleText, title) {
    let minIdx = Math.min(0, head - 2);
    let maxIdx = Math.max(tapeStr.length - 1, head + 2);
    for (const k of tape.keys()) {
      if (k < minIdx) minIdx = k;
      if (k > maxIdx) maxIdx = k;
    }
    const indices = [];
    const cells = [];
    const markers = [];
    const points = [];
    const lines = [];
    for (let idx = minIdx; idx <= maxIdx; idx++) {
      const sym = tape.get(idx) ?? blank;
      indices.push(String(idx));
      cells.push(sym);
      markers.push(idx === head ? "^" : "");
      const x = idx;
      points.push([x, 0]);
      lines.push([
        [x - 0.45, -0.45],
        [x + 0.45, -0.45],
        [x + 0.45, 0.45],
        [x - 0.45, 0.45],
        [x - 0.45, -0.45],
      ]);
    }
    points.push([head, 0.9]);
    lines.push([
      [head, 1.1],
      [head, 0.55],
    ]);

    const tapeString = cells.join("");
    return makeFrame({
      title,
      detail: `Step ${step}: state=${state}, head=${head}, tape='${tapeString}'${ruleText ? ` (${ruleText})` : ""}`,
      points,
      lines,
      table: [
        ["Index", ...indices],
        ["Tape", ...cells],
        ["Head", ...markers],
        ["State", state, "Rule", ruleText || "-"],
      ],
    });
  }

  const frames = [snapshot(0, "", "TM Initial State")];
  let step = 0;
  let verdict = "HALTED";

  while (step < MAX_STEPS) {
    if (state === accept) {
      verdict = "ACCEPT";
      break;
    }
    if (state === reject) {
      verdict = "REJECT";
      break;
    }
    const readSym = tape.get(head) ?? blank;
    const rule = rules.get(`${state}|${readSym}`);
    if (!rule) {
      verdict = "NO_RULE_HALT";
      break;
    }
    tape.set(head, rule.write);
    state = rule.to;
    if (rule.dir === "L") head -= 1;
    else if (rule.dir === "R") head += 1;
    step += 1;
    frames.push(
      snapshot(
        step,
        `${rule.from},${rule.read} -> ${rule.to},${rule.write},${rule.dir}`,
        `Step ${step}: ${rule.from} -> ${rule.to}`,
      ),
    );
  }

  if (state === accept) verdict = "ACCEPT";
  else if (state === reject) verdict = "REJECT";
  else if (step >= MAX_STEPS) verdict = "STEP_LIMIT";

  frames.push(
    makeFrame({
      title: `Halted (${verdict})`,
      detail: `TM finished with verdict=${verdict} in ${step} steps at state=${state}.`,
      points: frames[frames.length - 1].points,
      lines: frames[frames.length - 1].lines,
      table: [
        ["Verdict", "Steps", "Final State", "Final Tape"],
        [
          verdict,
          String(step),
          state,
          frames[frames.length - 1].table[1].slice(1).join(""),
        ],
      ],
    }),
  );

  return frames;
}

export function run(input) {
  return runTuringMachine(input);
}
