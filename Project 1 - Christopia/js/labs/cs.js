// Pure, bounded, deterministic, worker-compatible CS simulation labs.
// No DOM, no Node-only APIs, no arbitrary code execution.

const MAX_INPUT_CHARS = 8000;
const MAX_STEPS = 120;

// ---------------------------------------------------------------------------
// Shared deterministic helpers
// ---------------------------------------------------------------------------

/**
 * Normalize a seed to an unsigned 32-bit integer.
 * @param {unknown} seed
 * @returns {number}
 */
function normalizeSeed(seed) {
  const n = Number(seed);
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n) >>> 0;
}

/**
 * Deterministic Mulberry32 PRNG.
 * @param {unknown} seed
 * @returns {() => number}
 */
function createRng(seed) {
  let state = normalizeSeed(seed);
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundNum(value, decimals = 4) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function sanitizePoint(pt) {
  if (!Array.isArray(pt) || (pt.length !== 2 && pt.length !== 3)) return null;
  const out = pt.map((v) => roundNum(v));
  return out.every((v) => Number.isFinite(v)) ? out : null;
}

function makeFrame({ title, detail, points, lines, table }) {
  const frame = {
    title: String(title || "Step"),
    detail: String(detail || ""),
  };
  if (Array.isArray(points)) {
    frame.points = points.map(sanitizePoint).filter(Boolean);
  }
  if (Array.isArray(lines)) {
    frame.lines = lines
      .map((poly) => (Array.isArray(poly) ? poly.map(sanitizePoint).filter(Boolean) : []))
      .filter((poly) => poly.length >= 2);
  }
  if (Array.isArray(table)) {
    frame.table = table.map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [String(row ?? "")],
    );
  }
  return frame;
}

function errorFrames(title, detail) {
  return [
    makeFrame({
      title,
      detail,
      table: [
        ["Status", "Message"],
        ["Error", detail],
      ],
    }),
  ];
}

function validateInputString(input) {
  if (typeof input !== "string") {
    return "Input must be a string.";
  }
  if (input.trim().length === 0) {
    return "Input is empty.";
  }
  if (input.length > MAX_INPUT_CHARS) {
    return `Input exceeds ${MAX_INPUT_CHARS} character limit.`;
  }
  return null;
}

function nonEmptyLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("//"));
}

function circlePositions(labels, radius = 4) {
  const map = new Map();
  const n = Math.max(1, labels.length);
  for (let i = 0; i < labels.length; i++) {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2;
    map.set(labels[i], [roundNum(radius * Math.cos(angle), 3), roundNum(radius * Math.sin(angle), 3)]);
  }
  return map;
}

function isEps(sym) {
  return sym === "eps" || sym === "ε" || sym === "EPS";
}

// ---------------------------------------------------------------------------
// 1. Finite Automata (DFA / NFA with epsilon transitions)
// ---------------------------------------------------------------------------

function parseFiniteAutomaton(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let states = null;
  let start = null;
  let accept = new Set();
  let hasAccept = false;
  let tape = "";
  let hasInput = false;
  let inTransitions = false;
  const transitions = [];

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
      if (key === "states") {
        states = val
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (key === "start") {
        start = val;
      } else if (key === "accept") {
        hasAccept = true;
        accept = new Set(
          val
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        );
      } else if (key === "input") {
        hasInput = true;
        tape = val;
      } else {
        return { error: `Unknown key '${key}' in automaton specification.` };
      }
      continue;
    }
    if (inTransitions || line.includes("->")) {
      const m = line.match(/^([^,]+),\s*([^\s->]+)\s*->\s*(.+)$/);
      if (!m) {
        return { error: `Invalid transition syntax: '${line}'. Expected 'q0, a -> q1'.` };
      }
      const from = m[1].trim();
      const symbol = m[2].trim();
      const targets = m[3]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (targets.length === 0) {
        return { error: `Transition '${line}' has no target states.` };
      }
      transitions.push({ from, symbol, targets });
    } else {
      return { error: `Unrecognized line: '${line}'.` };
    }
  }

  if (!states || states.length === 0) return { error: "Missing 'states:' declaration." };
  if (states.length > 24) return { error: "Too many states (max 24)." };
  const stateSet = new Set(states);
  if (!start || !stateSet.has(start)) return { error: `Invalid or missing start state '${start ?? ""}'.` };
  if (!hasAccept) return { error: "Missing 'accept:' declaration." };
  for (const a of accept) {
    if (!stateSet.has(a)) return { error: `Accept state '${a}' is not in states.` };
  }
  for (const tr of transitions) {
    if (!stateSet.has(tr.from)) return { error: `Transition source '${tr.from}' is not in states.` };
    for (const t of tr.targets) {
      if (!stateSet.has(t)) return { error: `Transition target '${t}' is not in states.` };
    }
  }
  if (!hasInput) return { error: "Missing 'input:' declaration." };
  if (tape.length > MAX_STEPS) return { error: `Input string exceeds ${MAX_STEPS} symbols.` };

  return { states, start, accept, transitions, tape };
}

function runFiniteAutomaton(input) {
  const parsed = parseFiniteAutomaton(input);
  if (parsed.error) return errorFrames("Finite Automata Error", parsed.error);

  const { states, start, accept, transitions, tape } = parsed;
  const posMap = circlePositions(states, 4);
  const baseLines = transitions.flatMap((tr) =>
    tr.targets.map((t) => [posMap.get(tr.from), posMap.get(t)]),
  );

  function epsClosure(seedSet) {
    const closure = new Set(seedSet);
    const queue = [...seedSet];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const tr of transitions) {
        if (tr.from === cur && isEps(tr.symbol)) {
          for (const nxt of tr.targets) {
            if (!closure.has(nxt)) {
              closure.add(nxt);
              queue.push(nxt);
            }
          }
        }
      }
    }
    return closure;
  }

  let active = epsClosure(new Set([start]));
  const frames = [];

  const activePoints = () => [...active].map((s) => posMap.get(s));
  const transTable = [
    ["From", "Symbol", "To"],
    ...transitions.map((t) => [t.from, t.symbol, t.targets.join(", ")]),
  ];

  frames.push(
    makeFrame({
      title: "Initial State",
      detail: `Start=${start}; active={${[...active].join(", ")}}; remaining='${tape}'`,
      points: activePoints(),
      lines: baseLines,
      table: [
        ["Step", "Read", "Active States", "Remaining"],
        ["0", "-", `{${[...active].join(", ")}}`, tape || "(empty)"],
        ...transTable.slice(0, 10),
      ],
    }),
  );

  for (let i = 0; i < tape.length; i++) {
    const ch = tape[i];
    const nextRaw = new Set();
    const fired = [];
    for (const s of active) {
      for (const tr of transitions) {
        if (tr.from === s && tr.symbol === ch) {
          for (const t of tr.targets) {
            nextRaw.add(t);
            fired.push(`${s}-(${ch})->${t}`);
          }
        }
      }
    }
    active = epsClosure(nextRaw);
    const remaining = tape.slice(i + 1);
    frames.push(
      makeFrame({
        title: `Step ${i + 1}: read '${ch}'`,
        detail:
          fired.length > 0
            ? `Transitions: ${fired.join(", ")}. Active={${[...active].join(", ") || "∅"}}`
            : `No transitions on '${ch}' from active states. Active=∅`,
        points: activePoints(),
        lines: baseLines,
        table: [
          ["Step", "Read", "Active States", "Remaining"],
          [String(i + 1), ch, `{${[...active].join(", ") || "∅"}}`, remaining || "(empty)"],
        ],
      }),
    );
  }

  const accepted = [...active].some((s) => accept.has(s));
  frames.push(
    makeFrame({
      title: accepted ? "Accepted" : "Rejected",
      detail: accepted
        ? `Accepted: active={${[...active].join(", ")}} intersects accept={${[...accept].join(", ")}}.`
        : `Rejected: active={${[...active].join(", ") || "∅"}} does not intersect accept={${[...accept].join(", ")}}.`,
      points: activePoints(),
      lines: baseLines,
      table: [
        ["Verdict", "Final Active", "Accept Set", "Input"],
        [
          accepted ? "ACCEPT" : "REJECT",
          `{${[...active].join(", ") || "∅"}}`,
          `{${[...accept].join(", ")}}`,
          tape || "(empty)",
        ],
      ],
    }),
  );

  return frames;
}

const finiteAutomataLab = {
  id: "finite-automata",
  title: "Finite Automata (DFA / NFA)",
  description: "Simulate editable DFAs and NFAs (with epsilon transitions) step-by-step on an input string.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "transitions:",
        "q0, a -> q1",
        "q0, b -> q0",
        "q1, b -> q2",
        "q1, a -> q1",
        "q2, a -> q2",
        "q2, b -> q2",
        "input: aabba",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "transitions:",
        "q0, 0 -> q0, q1",
        "q0, 1 -> q0",
        "q1, 1 -> q2",
        "input: 1001",
      ].join("\n");
    }
    return [
      "states: q0, q1, q2",
      "start: q0",
      "accept: q0",
      "transitions:",
      "q0, 0 -> q0",
      "q0, 1 -> q1",
      "q1, 0 -> q2",
      "q1, 1 -> q0",
      "q2, 0 -> q1",
      "q2, 1 -> q2",
      "input: 110",
    ].join("\n");
  },
  run(input) {
    return runFiniteAutomaton(input);
  },
};

// ---------------------------------------------------------------------------
// 2. Pushdown Automata (PDA)
// ---------------------------------------------------------------------------

function parsePDA(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let states = null;
  let start = null;
  let accept = new Set();
  let hasAccept = false;
  let stackBottom = "$";
  let tape = "";
  let hasInput = false;
  let inTransitions = false;
  const transitions = [];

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
      if (key === "states") {
        states = val
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      } else if (key === "start") {
        start = val;
      } else if (key === "accept") {
        hasAccept = true;
        accept = new Set(
          val
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        );
      } else if (key === "stack_bottom") {
        stackBottom = val || "$";
      } else if (key === "input") {
        hasInput = true;
        tape = val;
      } else {
        return { error: `Unknown key '${key}' in PDA specification.` };
      }
      continue;
    }
    if (inTransitions || line.includes("->")) {
      const m = line.match(/^([^,]+),\s*([^,]+),\s*([^\s->]+)\s*->\s*([^,]+),\s*(\S+)$/);
      if (!m) {
        return { error: `Invalid PDA transition: '${line}'. Expected 'q0, a, $ -> q0, A$'.` };
      }
      transitions.push({
        from: m[1].trim(),
        sym: m[2].trim(),
        pop: m[3].trim(),
        to: m[4].trim(),
        push: m[5].trim(),
      });
    } else {
      return { error: `Unrecognized line: '${line}'.` };
    }
  }

  if (!states || states.length === 0) return { error: "Missing 'states:' declaration." };
  const stateSet = new Set(states);
  if (!start || !stateSet.has(start)) return { error: `Invalid or missing start state '${start ?? ""}'.` };
  if (!hasAccept) return { error: "Missing 'accept:' declaration." };
  for (const a of accept) {
    if (!stateSet.has(a)) return { error: `Accept state '${a}' is not in states.` };
  }
  for (const tr of transitions) {
    if (!stateSet.has(tr.from) || !stateSet.has(tr.to)) {
      return { error: `PDA transition references unknown state: '${tr.from}' -> '${tr.to}'.` };
    }
  }
  if (!hasInput) return { error: "Missing 'input:' declaration." };
  if (tape.length > 60) return { error: "PDA input exceeds 60 characters." };

  return { states, start, accept, stackBottom, transitions, tape };
}

function runPDA(input) {
  const parsed = parsePDA(input);
  if (parsed.error) return errorFrames("Pushdown Automata Error", parsed.error);

  const { states, start, accept, stackBottom, transitions, tape } = parsed;
  const posMap = circlePositions(states, 3.5);
  const stateLines = transitions.map((tr) => [posMap.get(tr.from), posMap.get(tr.to)]);

  const MAX_CONFIGS = 500;
  const MAX_STACK = 40;
  const configs = [{ state: start, pos: 0, stack: stackBottom, parent: -1, rule: "init" }];
  const visited = new Set([`${start}|0|${stackBottom}`]);
  let acceptIdx = -1;
  let deepestIdx = 0;

  let head = 0;
  while (head < configs.length && configs.length < MAX_CONFIGS) {
    const cur = configs[head];
    if (cur.pos > configs[deepestIdx].pos) deepestIdx = head;
    if (cur.pos === tape.length && accept.has(cur.state)) {
      acceptIdx = head;
      break;
    }

    for (const tr of transitions) {
      if (tr.from !== cur.state) continue;
      const symMatch = isEps(tr.sym) || (cur.pos < tape.length && tape[cur.pos] === tr.sym);
      if (!symMatch) continue;

      const nextPos = isEps(tr.sym) ? cur.pos : cur.pos + 1;
      let nextStack = cur.stack;
      if (!isEps(tr.pop)) {
        if (!nextStack.startsWith(tr.pop)) continue;
        nextStack = nextStack.slice(tr.pop.length);
      }
      if (!isEps(tr.push)) {
        nextStack = tr.push + nextStack;
      }
      if (nextStack.length > MAX_STACK) continue;

      const key = `${tr.to}|${nextPos}|${nextStack}`;
      if (!visited.has(key)) {
        visited.add(key);
        configs.push({
          state: tr.to,
          pos: nextPos,
          stack: nextStack,
          parent: head,
          rule: `${tr.from},${tr.sym},${tr.pop} -> ${tr.to},${tr.push}`,
        });
      }
    }
    head++;
  }

  const targetIdx = acceptIdx >= 0 ? acceptIdx : deepestIdx;
  const trace = [];
  for (let idx = targetIdx; idx >= 0; idx = configs[idx].parent) {
    trace.push(configs[idx]);
  }
  trace.reverse();

  const frames = trace.map((cfg, step) => {
    const stackPts = cfg.stack.split("").map((_, i) => [6, roundNum(2 - i * 0.6, 2)]);
    const stackBox = [
      [5.5, 2.4],
      [5.5, -2.4],
      [6.5, -2.4],
      [6.5, 2.4],
    ];
    return makeFrame({
      title: step === 0 ? "PDA Initial Configuration" : `Step ${step}: ${cfg.rule}`,
      detail: `State=${cfg.state}, Remaining='${tape.slice(cfg.pos) || "(empty)"}', Stack(top->bottom)='${cfg.stack || "(empty)"}'`,
      points: [posMap.get(cfg.state), ...stackPts],
      lines: [...stateLines, stackBox],
      table: [
        ["Step", "State", "Remaining Input", "Stack (Top->Bottom)", "Rule"],
        [String(step), cfg.state, tape.slice(cfg.pos) || "(empty)", cfg.stack || "(empty)", cfg.rule],
      ],
    });
  });

  const accepted = acceptIdx >= 0;
  frames.push(
    makeFrame({
      title: accepted ? "Accepted" : "Rejected",
      detail: accepted
        ? `Accepted in ${trace.length - 1} transitions.`
        : `Rejected: no accepting path found within ${configs.length} configurations.`,
      points: [posMap.get(trace[trace.length - 1].state)],
      lines: stateLines,
      table: [
        ["Verdict", "Final State", "Input", "Configs Explored"],
        [accepted ? "ACCEPT" : "REJECT", trace[trace.length - 1].state, tape || "(empty)", String(configs.length)],
      ],
    }),
  );

  return frames;
}

const pushdownAutomataLab = {
  id: "pushdown-automata",
  title: "Pushdown Automata (PDA)",
  description: "Simulate editable PDAs with stack push/pop and epsilon transitions.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "stack_bottom: $",
        "transitions:",
        "q0, a, $ -> q0, A$",
        "q0, a, A -> q0, AA",
        "q0, b, A -> q1, eps",
        "q1, b, A -> q1, eps",
        "q1, eps, $ -> q2, $",
        "input: aabb",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "states: q0, q1",
        "start: q0",
        "accept: q1",
        "stack_bottom: $",
        "transitions:",
        "q0, (, $ -> q0, P$",
        "q0, (, P -> q0, PP",
        "q0, ), P -> q0, eps",
        "q0, eps, $ -> q1, $",
        "input: (())()",
      ].join("\n");
    }
    return [
      "states: q0, q1, q2",
      "start: q0",
      "accept: q2",
      "stack_bottom: $",
      "transitions:",
      "q0, a, $ -> q0, a$",
      "q0, b, $ -> q0, b$",
      "q0, a, a -> q0, aa",
      "q0, a, b -> q0, ab",
      "q0, b, a -> q0, ba",
      "q0, b, b -> q0, bb",
      "q0, c, eps -> q1, eps",
      "q1, a, a -> q1, eps",
      "q1, b, b -> q1, eps",
      "q1, eps, $ -> q2, $",
      "input: abcba",
    ].join("\n");
  },
  run(input) {
    return runPDA(input);
  },
};

// ---------------------------------------------------------------------------
// 3. Turing Machine
// ---------------------------------------------------------------------------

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

const turingMachineLab = {
  id: "turing-machine",
  title: "Turing Machine",
  description: "Simulate an editable single-tape deterministic Turing machine with L/R/S head moves.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "start: q0",
        "accept: qacc",
        "reject: qrej",
        "blank: _",
        "tape: 1011",
        "transitions:",
        "q0, 1 -> q0, 1, R",
        "q0, 0 -> q0, 0, R",
        "q0, _ -> q1, _, L",
        "q1, 1 -> q1, 0, L",
        "q1, 0 -> qacc, 1, S",
        "q1, _ -> qacc, 1, S",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "start: q0",
        "accept: qacc",
        "reject: qrej",
        "blank: _",
        "tape: 11+111",
        "transitions:",
        "q0, 1 -> q0, 1, R",
        "q0, + -> q1, 1, R",
        "q1, 1 -> q1, 1, R",
        "q1, _ -> q2, _, L",
        "q2, 1 -> qacc, _, S",
      ].join("\n");
    }
    return [
      "start: q0",
      "accept: qacc",
      "reject: qrej",
      "blank: _",
      "tape: 0011",
      "transitions:",
      "q0, 0 -> q1, X, R",
      "q0, Y -> q3, Y, R",
      "q0, _ -> qacc, _, S",
      "q1, 0 -> q1, 0, R",
      "q1, Y -> q1, Y, R",
      "q1, 1 -> q2, Y, L",
      "q2, 0 -> q2, 0, L",
      "q2, Y -> q2, Y, L",
      "q2, X -> q0, X, R",
      "q3, Y -> q3, Y, R",
      "q3, _ -> qacc, _, S",
    ].join("\n");
  },
  run(input) {
    return runTuringMachine(input);
  },
};

// ---------------------------------------------------------------------------
// 4. Compiler Stages (Lexer -> Parser -> Semantic -> TAC IR -> Bytecode VM)
// ---------------------------------------------------------------------------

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

const compilerStagesLab = {
  id: "compiler-stages",
  title: "Compiler Pipeline",
  description: "Lex, parse, semantically check, lower to TAC IR, and execute bytecode for a mini expression language.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return "let x = 2 + 3 * 4;\nlet y = (x - 4) / 2;\nreturn y + 1;";
    }
    if (pick === 1) {
      return "let a = 10;\nlet b = a * 2 - 5;\nreturn b + a;";
    }
    return "let base = 6;\nlet height = 4;\nreturn (base * height) / 2;";
  },
  run(input) {
    return runCompilerStages(input);
  },
};

// ---------------------------------------------------------------------------
// 5. CPU Simulation (Fetch-Decode-Execute)
// ---------------------------------------------------------------------------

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

const cpuSimulatorLab = {
  id: "cpu-simulator",
  title: "CPU Fetch-Decode-Execute",
  description: "Simulate an editable register-and-memory CPU with arithmetic, flags, branches, and HALT.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "MOV R0, 5",
        "MOV R1, 1",
        "loop:",
        "MUL R1, R0",
        "SUB R0, 1",
        "CMP R0, 1",
        "JGT loop",
        "STORE R1, [0]",
        "HALT",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "MOV R0, 6",
        "MOV R1, 0",
        "sum:",
        "ADD R1, R0",
        "SUB R0, 1",
        "JNZ sum",
        "STORE R1, [1]",
        "HALT",
      ].join("\n");
    }
    return [
      "MOV R0, 0",
      "MOV R1, 1",
      "MOV R3, 6",
      "fib:",
      "MOV R2, R0",
      "ADD R2, R1",
      "MOV R0, R1",
      "MOV R1, R2",
      "SUB R3, 1",
      "JNZ fib",
      "HALT",
    ].join("\n");
  },
  run(input) {
    return runCpuSimulation(input);
  },
};

// ---------------------------------------------------------------------------
// 6. OS Scheduling (FCFS, SJF, SRTF, PRIORITY, RR)
// ---------------------------------------------------------------------------

function parseOsScheduling(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let algorithm = "FCFS";
  let quantum = 2;
  let inProcs = false;
  const processes = [];

  for (const line of lines) {
    if (/^processes\s*:$/i.test(line)) {
      inProcs = true;
      continue;
    }
    const kv = line.match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (kv && !inProcs) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === "algorithm") algorithm = v.toUpperCase();
      else if (k === "quantum") quantum = Math.max(1, Math.trunc(Number(v) || 2));
      else return { error: `Unknown key '${k}' in OS scheduling.` };
      continue;
    }
    const parts = line.split(",").map((p) => p.trim());
    const pid = parts[0];
    if (!pid) return { error: `Missing process ID in '${line}'.` };
    let arrival = 0;
    let burst = 0;
    let priority = 1;
    for (const part of parts.slice(1)) {
      const m = part.match(/^([a-z_]+)\s*=\s*(-?\d+)$/i);
      if (!m) return { error: `Invalid process attribute '${part}' in '${line}'.` };
      const k = m[1].toLowerCase();
      const val = Number(m[2]);
      if (k === "arrival") arrival = val;
      else if (k === "burst") burst = val;
      else if (k === "priority") priority = val;
      else return { error: `Unknown process attribute '${k}'.` };
    }
    if (arrival < 0 || burst <= 0 || burst > 50) {
      return { error: `Invalid arrival/burst for '${pid}' (arrival>=0, 1<=burst<=50).` };
    }
    processes.push({ pid, arrival, burst, remaining: burst, priority, completion: 0, start: -1 });
  }

  const supported = new Set(["FCFS", "SJF", "SRTF", "PRIORITY", "RR"]);
  if (!supported.has(algorithm)) {
    return { error: `Unsupported algorithm '${algorithm}'. Use FCFS, SJF, SRTF, PRIORITY, or RR.` };
  }
  if (processes.length === 0 || processes.length > 12) {
    return { error: "Provide between 1 and 12 processes." };
  }

  return { algorithm, quantum, processes };
}

function runOsScheduling(input) {
  const parsed = parseOsScheduling(input);
  if (parsed.error) return errorFrames("OS Scheduling Error", parsed.error);

  const { algorithm, quantum, processes } = parsed;
  const procs = processes.map((p, idx) => ({ ...p, idx }));
  const gantt = [];
  const rrQueue = [];
  const arrived = new Set();
  let time = 0;
  let completed = 0;
  let current = null;
  let sliceUsed = 0;

  while (completed < procs.length && time < 250) {
    for (const p of procs) {
      if (p.arrival <= time && !arrived.has(p.pid)) {
        arrived.add(p.pid);
        rrQueue.push(p);
      }
    }

    const ready = procs.filter((p) => p.arrival <= time && p.remaining > 0);
    if (ready.length === 0) {
      gantt.push({ pid: "IDLE", start: time, end: time + 1, row: -1 });
      time++;
      continue;
    }

    if (algorithm === "FCFS") {
      if (!current || current.remaining === 0) {
        ready.sort((a, b) => a.arrival - b.arrival || a.idx - b.idx);
        current = ready[0];
      }
    } else if (algorithm === "SJF") {
      if (!current || current.remaining === 0) {
        ready.sort((a, b) => a.burst - b.burst || a.arrival - b.arrival || a.idx - b.idx);
        current = ready[0];
      }
    } else if (algorithm === "SRTF") {
      ready.sort((a, b) => a.remaining - b.remaining || a.arrival - b.arrival || a.idx - b.idx);
      current = ready[0];
    } else if (algorithm === "PRIORITY") {
      if (!current || current.remaining === 0) {
        ready.sort((a, b) => a.priority - b.priority || a.arrival - b.arrival || a.idx - b.idx);
        current = ready[0];
      }
    } else if (algorithm === "RR") {
      if (current && current.remaining > 0 && sliceUsed >= quantum) {
        rrQueue.push(current);
        current = null;
        sliceUsed = 0;
      }
      while ((!current || current.remaining === 0) && rrQueue.length > 0) {
        const cand = rrQueue.shift();
        if (cand.remaining > 0) {
          current = cand;
          sliceUsed = 0;
          break;
        }
      }
    }

    if (current.start === -1) current.start = time;
    current.remaining -= 1;
    sliceUsed += 1;

    const last = gantt[gantt.length - 1];
    if (last && last.pid === current.pid && last.end === time) {
      last.end += 1;
    } else {
      gantt.push({ pid: current.pid, start: time, end: time + 1, row: current.idx });
    }

    time += 1;
    if (current.remaining === 0) {
      current.completion = time;
      completed += 1;
      current = null;
      sliceUsed = 0;
    }
  }

  const frames = gantt.slice(0, MAX_STEPS).map((seg, idx) => {
    const partialLines = gantt
      .slice(0, idx + 1)
      .filter((g) => g.row >= 0)
      .map((g) => [
        [g.start, g.row],
        [g.end, g.row],
      ]);
    const partialPts = gantt
      .slice(0, idx + 1)
      .filter((g) => g.row >= 0)
      .map((g) => [g.end, g.row]);
    return makeFrame({
      title: `t=${seg.start}..${seg.end}: ${seg.pid}`,
      detail: `${algorithm}${algorithm === "RR" ? ` (q=${quantum})` : ""} ran ${seg.pid} from t=${seg.start} to t=${seg.end}.`,
      points: partialPts,
      lines: partialLines,
      table: [
        ["PID", "Arrival", "Burst", "Priority", "Completion"],
        ...procs.map((p) => [
          p.pid,
          String(p.arrival),
          String(p.burst),
          String(p.priority),
          p.completion > 0 && p.completion <= seg.end ? String(p.completion) : "-",
        ]),
      ],
    });
  });

  const avgWait = roundNum(
    procs.reduce((s, p) => s + (p.completion - p.arrival - p.burst), 0) / procs.length,
    2,
  );
  const avgTurn = roundNum(
    procs.reduce((s, p) => s + (p.completion - p.arrival), 0) / procs.length,
    2,
  );

  frames.push(
    makeFrame({
      title: `Schedule Complete (${algorithm})`,
      detail: `Avg Waiting=${avgWait}, Avg Turnaround=${avgTurn}, Total Time=${time}.`,
      points: gantt.filter((g) => g.row >= 0).map((g) => [g.end, g.row]),
      lines: gantt
        .filter((g) => g.row >= 0)
        .map((g) => [
          [g.start, g.row],
          [g.end, g.row],
        ]),
      table: [
        ["PID", "Arrival", "Burst", "Completion", "Turnaround", "Waiting"],
        ...procs.map((p) => {
          const turn = p.completion - p.arrival;
          const wait = turn - p.burst;
          return [p.pid, String(p.arrival), String(p.burst), String(p.completion), String(turn), String(wait)];
        }),
        ["AVG", "-", "-", "-", String(avgTurn), String(avgWait)],
      ],
    }),
  );

  return frames;
}

const osSchedulingLab = {
  id: "os-scheduling",
  title: "OS Process Scheduling",
  description: "Simulate FCFS, SJF, SRTF, Priority, and Round Robin scheduling with Gantt charts and metrics.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "algorithm: RR",
        "quantum: 2",
        "processes:",
        "P1, arrival=0, burst=5, priority=2",
        "P2, arrival=1, burst=3, priority=1",
        "P3, arrival=2, burst=4, priority=3",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "algorithm: SRTF",
        "processes:",
        "P1, arrival=0, burst=6, priority=1",
        "P2, arrival=2, burst=2, priority=2",
        "P3, arrival=3, burst=3, priority=3",
      ].join("\n");
    }
    return [
      "algorithm: PRIORITY",
      "processes:",
      "P1, arrival=0, burst=4, priority=3",
      "P2, arrival=1, burst=3, priority=1",
      "P3, arrival=2, burst=2, priority=2",
    ].join("\n");
  },
  run(input) {
    return runOsScheduling(input);
  },
};

// ---------------------------------------------------------------------------
// 7. SQL Query Engine
// ---------------------------------------------------------------------------

function parseSqlInput(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("--"));

  const tables = new Map();
  let curTable = null;
  let inQuery = false;
  const queryLines = [];

  for (const line of lines) {
    if (/^QUERY\s*:$/i.test(line)) {
      inQuery = true;
      curTable = null;
      continue;
    }
    if (inQuery) {
      queryLines.push(line);
      continue;
    }
    const tblMatch = line.match(/^TABLE\s+([a-z_][a-z0-9_]*)\s*\(([^)]+)\)$/i);
    if (tblMatch) {
      const name = tblMatch[1].toLowerCase();
      const cols = tblMatch[2].split(",").map((c) => c.trim().toLowerCase());
      curTable = { name, cols, rows: [] };
      tables.set(name, curTable);
      continue;
    }
    if (curTable) {
      const vals = line.split(",").map((v) => {
        const s = v.trim();
        if (s !== "" && !Number.isNaN(Number(s))) return Number(s);
        return s;
      });
      if (vals.length !== curTable.cols.length) {
        return { error: `Row '${line}' in table '${curTable.name}' has ${vals.length} values, expected ${curTable.cols.length}.` };
      }
      const rowObj = {};
      curTable.cols.forEach((c, idx) => {
        rowObj[c] = vals[idx];
        rowObj[`${curTable.name}.${c}`] = vals[idx];
      });
      curTable.rows.push(rowObj);
    } else {
      return { error: `Expected TABLE or QUERY:, got '${line}'.` };
    }
  }

  if (tables.size === 0) return { error: "No TABLE definitions found." };
  const sql = queryLines.join(" ").replace(/;+$/, "").trim();
  if (!sql) return { error: "Missing SQL SELECT query after QUERY:." };

  return { tables, sql };
}

function parseSqlSelect(sql) {
  const m = sql.match(
    /^SELECT\s+(.+?)\s+FROM\s+([a-z_][a-z0-9_]*)(?:\s+(?:INNER\s+)?JOIN\s+([a-z_][a-z0-9_]*)\s+ON\s+([^\s]+)\s*=\s*([^\s]+))?(?:\s+WHERE\s+(.+?))?(?:\s+GROUP\s+BY\s+([a-z0-9_.,\s]+?))?(?:\s+ORDER\s+BY\s+([a-z0-9_.]+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i,
  );
  if (!m) return { error: `Unsupported or malformed SQL query: '${sql}'.` };
  return {
    selectRaw: m[1].trim(),
    fromTable: m[2].toLowerCase(),
    joinTable: m[3] ? m[3].toLowerCase() : null,
    joinLeft: m[4] ? m[4].toLowerCase() : null,
    joinRight: m[5] ? m[5].toLowerCase() : null,
    whereRaw: m[6] ? m[6].trim() : null,
    groupByRaw: m[7] ? m[7].split(",").map((s) => s.trim().toLowerCase()) : null,
    orderCol: m[8] ? m[8].toLowerCase() : null,
    orderDir: (m[9] || "ASC").toUpperCase(),
    limit: m[10] ? Number(m[10]) : null,
  };
}

function evalWhereExpr(row, whereRaw) {
  const orParts = whereRaw.split(/\s+OR\s+/i);
  return orParts.some((orPart) => {
    const andParts = orPart.split(/\s+AND\s+/i);
    return andParts.every((cond) => {
      const m = cond.trim().match(/^([a-z0-9_.]+)\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/i);
      if (!m) throw new Error(`Invalid WHERE condition '${cond}'.`);
      const col = m[1].toLowerCase();
      const op = m[2];
      let rhs = m[3].trim();
      if ((rhs.startsWith("'") && rhs.endsWith("'")) || (rhs.startsWith('"') && rhs.endsWith('"'))) {
        rhs = rhs.slice(1, -1);
      } else if (!Number.isNaN(Number(rhs))) {
        rhs = Number(rhs);
      }
      const lhs = row[col];
      if (lhs === undefined) throw new Error(`Unknown column '${col}' in WHERE.`);
      if (op === "=") return lhs === rhs;
      if (op === "!=" || op === "<>") return lhs !== rhs;
      if (op === "<") return lhs < rhs;
      if (op === "<=") return lhs <= rhs;
      if (op === ">") return lhs > rhs;
      if (op === ">=") return lhs >= rhs;
      return false;
    });
  });
}

function rowsToTable(cols, rows) {
  return [cols, ...rows.slice(0, 20).map((r) => cols.map((c) => String(r[c] ?? "")))];
}

function runSqlEngine(input) {
  const parsed = parseSqlInput(input);
  if (parsed.error) return errorFrames("SQL Parse Error", parsed.error);

  const q = parseSqlSelect(parsed.sql);
  if (q.error) return errorFrames("SQL Syntax Error", q.error);

  const fromTbl = parsed.tables.get(q.fromTable);
  if (!fromTbl) return errorFrames("SQL Error", `Unknown table '${q.fromTable}'.`);

  const frames = [];
  const counts = [];
  const addFunnel = (stageIdx, name, detail, cols, rows) => {
    counts.push([stageIdx, rows.length]);
    frames.push(
      makeFrame({
        title: name,
        detail,
        points: counts.slice(),
        lines: counts.length >= 2 ? [counts.slice()] : [],
        table: rowsToTable(cols, rows),
      }),
    );
  };

  let currentRows = fromTbl.rows.map((r) => ({ ...r }));
  let currentCols = fromTbl.cols.map((c) => `${fromTbl.name}.${c}`);
  addFunnel(0, "Stage 1: Table Scan", `Scanned ${currentRows.length} rows from '${fromTbl.name}'.`, currentCols, currentRows);

  if (q.joinTable) {
    const joinTbl = parsed.tables.get(q.joinTable);
    if (!joinTbl) return [...frames, ...errorFrames("SQL Error", `Unknown JOIN table '${q.joinTable}'.`)];
    const joined = [];
    for (const lr of currentRows) {
      for (const rr of joinTbl.rows) {
        const merged = { ...lr, ...rr };
        if (merged[q.joinLeft] !== undefined && merged[q.joinLeft] === merged[q.joinRight]) {
          joined.push(merged);
        }
      }
    }
    currentRows = joined;
    currentCols = [...currentCols, ...joinTbl.cols.map((c) => `${joinTbl.name}.${c}`)];
    addFunnel(1, "Stage 2: Inner Join", `Joined with '${joinTbl.name}' -> ${currentRows.length} rows.`, currentCols, currentRows);
  }

  if (q.whereRaw) {
    try {
      currentRows = currentRows.filter((r) => evalWhereExpr(r, q.whereRaw));
    } catch (e) {
      return [...frames, ...errorFrames("SQL WHERE Error", e.message)];
    }
    addFunnel(frames.length, "Stage 3: Filter (WHERE)", `Filtered by '${q.whereRaw}' -> ${currentRows.length} rows.`, currentCols, currentRows);
  }

  const selectItems = q.selectRaw.split(",").map((s) => s.trim());
  const hasAgg = selectItems.some((item) => /^(COUNT|SUM|AVG|MIN|MAX)\(/i.test(item));

  let resultCols = [];
  let resultRows = [];

  if (q.groupByRaw || hasAgg) {
    const groups = new Map();
    for (const row of currentRows) {
      const key = q.groupByRaw ? q.groupByRaw.map((c) => String(row[c] ?? "")).join("|") : "__ALL__";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }

    for (const item of selectItems) {
      const aliasM = item.match(/^(.+?)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
      const expr = (aliasM ? aliasM[1] : item).trim();
      const label = (aliasM ? aliasM[2] : expr).toLowerCase();
      resultCols.push(label);
    }

    for (const groupRows of groups.values()) {
      const out = {};
      for (const item of selectItems) {
        const aliasM = item.match(/^(.+?)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
        const expr = (aliasM ? aliasM[1] : item).trim();
        const label = (aliasM ? aliasM[2] : expr).toLowerCase();
        const aggM = expr.match(/^(COUNT|SUM|AVG|MIN|MAX)\(([^)]+)\)$/i);
        if (aggM) {
          const fn = aggM[1].toUpperCase();
          const arg = aggM[2].trim().toLowerCase();
          if (fn === "COUNT") {
            out[label] = groupRows.length;
          } else {
            const nums = groupRows.map((r) => Number(r[arg])).filter((n) => Number.isFinite(n));
            if (fn === "SUM") out[label] = roundNum(nums.reduce((a, b) => a + b, 0));
            else if (fn === "AVG") out[label] = nums.length ? roundNum(nums.reduce((a, b) => a + b, 0) / nums.length, 2) : 0;
            else if (fn === "MIN") out[label] = nums.length ? Math.min(...nums) : 0;
            else if (fn === "MAX") out[label] = nums.length ? Math.max(...nums) : 0;
          }
        } else {
          out[label] = groupRows[0][expr.toLowerCase()];
        }
      }
      resultRows.push(out);
    }
    addFunnel(frames.length, "Stage 4: Group & Aggregate", `Produced ${resultRows.length} grouped row(s).`, resultCols, resultRows);
  } else {
    if (selectItems.length === 1 && selectItems[0] === "*") {
      resultCols = currentCols;
      resultRows = currentRows;
    } else {
      for (const item of selectItems) {
        const aliasM = item.match(/^([a-z0-9_.]+)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
        const col = (aliasM ? aliasM[1] : item).toLowerCase();
        const label = (aliasM ? aliasM[2] : col).toLowerCase();
        resultCols.push(label);
        for (const r of currentRows) {
          if (r[col] === undefined) {
            return [...frames, ...errorFrames("SQL Error", `Unknown column '${col}' in SELECT.`)];
          }
        }
      }
      resultRows = currentRows.map((r) => {
        const out = {};
        for (const item of selectItems) {
          const aliasM = item.match(/^([a-z0-9_.]+)\s+AS\s+([a-z_][a-z0-9_]*)$/i);
          const col = (aliasM ? aliasM[1] : item).toLowerCase();
          const label = (aliasM ? aliasM[2] : col).toLowerCase();
          out[label] = r[col];
        }
        return out;
      });
    }
  }

  if (q.orderCol) {
    const dir = q.orderDir === "DESC" ? -1 : 1;
    resultRows.sort((a, b) => {
      const av = a[q.orderCol];
      const bv = b[q.orderCol];
      if (av === bv) return 0;
      return av < bv ? -dir : dir;
    });
  }
  if (q.limit !== null) {
    resultRows = resultRows.slice(0, q.limit);
  }

  addFunnel(
    frames.length,
    "Final Result (Project / Sort / Limit)",
    `Returned ${resultRows.length} row(s).`,
    resultCols,
    resultRows,
  );

  return frames;
}

const sqlEngineLab = {
  id: "sql-engine",
  title: "SQL Query Execution",
  description: "Execute editable SQL SELECT queries with JOIN, WHERE, GROUP BY, aggregates, ORDER BY, and LIMIT.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "TABLE users (id, name, dept_id, salary)",
        "1, Alice, 10, 95000",
        "2, Bob, 20, 72000",
        "3, Carol, 10, 88000",
        "4, Dave, 20, 65000",
        "",
        "TABLE depts (id, dept_name)",
        "10, Engineering",
        "20, Design",
        "",
        "QUERY:",
        "SELECT users.name, depts.dept_name, users.salary",
        "FROM users",
        "JOIN depts ON users.dept_id = depts.id",
        "WHERE users.salary >= 70000",
        "ORDER BY users.salary DESC",
        "LIMIT 3",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "TABLE scores (student, subject, points)",
        "Ada, CS, 98",
        "Grace, CS, 94",
        "Alan, Math, 91",
        "Emmy, Math, 97",
        "",
        "QUERY:",
        "SELECT subject, COUNT(*) AS n, AVG(points) AS avg_pts",
        "FROM scores",
        "GROUP BY subject",
        "ORDER BY avg_pts DESC",
      ].join("\n");
    }
    return [
      "TABLE items (id, category, price)",
      "1, book, 18",
      "2, pen, 4",
      "3, lamp, 35",
      "4, notebook, 12",
      "",
      "QUERY:",
      "SELECT id, category, price",
      "FROM items",
      "WHERE price >= 10 AND price <= 30",
      "ORDER BY price ASC",
    ].join("\n");
  },
  run(input) {
    return runSqlEngine(input);
  },
};

// ---------------------------------------------------------------------------
// 8. Git DAG & Commands
// ---------------------------------------------------------------------------

function runGitDag(input, seed = 0) {
  const err = validateInputString(input);
  if (err) return errorFrames("Git DAG Error", err);

  const lines = nonEmptyLines(input);
  if (lines.length > MAX_STEPS) return errorFrames("Git DAG Error", `Too many commands (max ${MAX_STEPS}).`);

  const rng = createRng(seed);
  const commits = new Map();
  const branches = new Map();
  const tags = new Map();
  let headBranch = "main";
  let detachedHead = null;
  let seq = 0;

  function makeId(msg) {
    seq += 1;
    const r = Math.floor(rng() * 0xffff);
    return ((seq * 257 + r + msg.length * 17) & 0xffff).toString(16).padStart(4, "0");
  }

  function currentCommitId() {
    return detachedHead ?? branches.get(headBranch) ?? null;
  }

  function resolveRef(ref) {
    if (ref === "HEAD") return currentCommitId();
    if (branches.has(ref)) return branches.get(ref);
    if (tags.has(ref)) return tags.get(ref);
    if (commits.has(ref)) return ref;
    return null;
  }

  function isAncestor(ancId, descId) {
    const queue = [descId];
    const seen = new Set();
    while (queue.length > 0) {
      const cur = queue.shift();
      if (cur === ancId) return true;
      if (seen.has(cur)) continue;
      seen.add(cur);
      const c = commits.get(cur);
      if (c) queue.push(...c.parents);
    }
    return false;
  }

  function findLca(aId, bId) {
    const ancA = new Set();
    const qA = [aId];
    while (qA.length > 0) {
      const cur = qA.shift();
      if (ancA.has(cur)) continue;
      ancA.add(cur);
      const c = commits.get(cur);
      if (c) qA.push(...c.parents);
    }
    const qB = [bId];
    const seenB = new Set();
    while (qB.length > 0) {
      const cur = qB.shift();
      if (ancA.has(cur)) return cur;
      if (seenB.has(cur)) continue;
      seenB.add(cur);
      const c = commits.get(cur);
      if (c) qB.push(...c.parents);
    }
    return null;
  }

  function layoutDag() {
    const coords = new Map();
    const ordered = [...commits.values()];
    const laneMap = new Map();
    let nextLane = 0;

    for (const c of ordered) {
      if (c.parents.length === 0) {
        c.depth = 0;
        c.lane = 0;
      } else {
        const p0 = commits.get(c.parents[0]);
        c.depth = p0.depth + 1;
        const key = c.parents[0];
        if (!laneMap.has(key)) {
          laneMap.set(key, p0.lane);
          c.lane = p0.lane;
        } else {
          nextLane += 1;
          c.lane = nextLane;
        }
      }
      coords.set(c.id, [c.depth, c.lane]);
    }

    const points = ordered.map((c) => coords.get(c.id));
    const edgeLines = [];
    for (const c of ordered) {
      for (const pid of c.parents) {
        edgeLines.push([coords.get(pid), coords.get(c.id)]);
      }
    }
    return { points, lines: edgeLines };
  }

  function buildTable() {
    const rows = [["ID", "Parents", "Refs", "Message"]];
    for (const c of commits.values()) {
      const refs = [];
      for (const [b, cid] of branches.entries()) {
        if (cid === c.id) refs.push(headBranch === b && !detachedHead ? `HEAD->${b}` : b);
      }
      if (detachedHead === c.id) refs.push("HEAD(detached)");
      for (const [t, cid] of tags.entries()) {
        if (cid === c.id) refs.push(`tag:${t}`);
      }
      rows.push([c.id, c.parents.join(",") || "-", refs.join(", ") || "-", c.message]);
    }
    return rows;
  }

  // Root commit
  const rootId = makeId("root");
  commits.set(rootId, { id: rootId, parents: [], message: "root", depth: 0, lane: 0 });
  branches.set("main", rootId);

  const frames = [];
  for (const raw of lines) {
    const parts = raw.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const arg = parts.slice(1).join(" ").trim();

    if (cmd === "commit") {
      if (!arg) return [...frames, ...errorFrames("Git Error", "commit requires a message.")];
      const parent = currentCommitId();
      const id = makeId(arg);
      commits.set(id, { id, parents: parent ? [parent] : [], message: arg, depth: 0, lane: 0 });
      if (detachedHead) detachedHead = id;
      else branches.set(headBranch, id);
    } else if (cmd === "branch") {
      if (!arg) return [...frames, ...errorFrames("Git Error", "branch requires a name.")];
      branches.set(arg, currentCommitId());
    } else if (cmd === "checkout" || cmd === "switch") {
      if (!arg) return [...frames, ...errorFrames("Git Error", `${cmd} requires a ref.`)];
      if (branches.has(arg)) {
        headBranch = arg;
        detachedHead = null;
      } else {
        const cid = resolveRef(arg);
        if (!cid) return [...frames, ...errorFrames("Git Error", `Unknown ref '${arg}'.`)];
        detachedHead = cid;
      }
    } else if (cmd === "merge") {
      const targetId = resolveRef(arg);
      if (!targetId) return [...frames, ...errorFrames("Git Error", `Unknown branch/ref '${arg}' for merge.`)];
      const curId = currentCommitId();
      if (isAncestor(targetId, curId)) {
        // Already up to date
      } else if (isAncestor(curId, targetId)) {
        if (detachedHead) detachedHead = targetId;
        else branches.set(headBranch, targetId);
      } else {
        const mid = makeId(`merge ${arg}`);
        commits.set(mid, { id: mid, parents: [curId, targetId], message: `Merge ${arg}`, depth: 0, lane: 0 });
        if (detachedHead) detachedHead = mid;
        else branches.set(headBranch, mid);
      }
    } else if (cmd === "rebase") {
      const targetId = resolveRef(arg);
      if (!targetId) return [...frames, ...errorFrames("Git Error", `Unknown ref '${arg}' for rebase.`)];
      const curId = currentCommitId();
      const lca = findLca(curId, targetId);
      const replay = [];
      let walk = curId;
      while (walk && walk !== lca) {
        const c = commits.get(walk);
        replay.push(c);
        walk = c.parents[0] ?? null;
      }
      replay.reverse();
      let tip = targetId;
      for (const orig of replay) {
        const nid = makeId(orig.message);
        commits.set(nid, { id: nid, parents: [tip], message: orig.message, depth: 0, lane: 0 });
        tip = nid;
      }
      if (detachedHead) detachedHead = tip;
      else branches.set(headBranch, tip);
    } else if (cmd === "cherry-pick") {
      const srcId = resolveRef(arg);
      if (!srcId) return [...frames, ...errorFrames("Git Error", `Unknown commit '${arg}' for cherry-pick.`)];
      const src = commits.get(srcId);
      const nid = makeId(src.message);
      commits.set(nid, { id: nid, parents: [currentCommitId()], message: src.message, depth: 0, lane: 0 });
      if (detachedHead) detachedHead = nid;
      else branches.set(headBranch, nid);
    } else if (cmd === "tag") {
      if (!arg) return [...frames, ...errorFrames("Git Error", "tag requires a name.")];
      tags.set(arg, currentCommitId());
    } else if (cmd === "reset") {
      const m = arg.match(/^--hard\s+(\S+)$/);
      const ref = m ? m[1] : arg;
      const cid = resolveRef(ref);
      if (!cid) return [...frames, ...errorFrames("Git Error", `Unknown ref '${ref}' for reset.`)];
      if (detachedHead) detachedHead = cid;
      else branches.set(headBranch, cid);
    } else {
      return [...frames, ...errorFrames("Git Error", `Unsupported Git command '${cmd}'.`)];
    }

    const geom = layoutDag();
    frames.push(
      makeFrame({
        title: `git ${raw}`,
        detail: `HEAD=${detachedHead ? `detached@${detachedHead}` : `${headBranch}@${branches.get(headBranch)}`}; total commits=${commits.size}.`,
        points: geom.points,
        lines: geom.lines,
        table: buildTable(),
      }),
    );
  }

  return frames;
}

const gitDagLab = {
  id: "git-dag",
  title: "Git DAG & Commands",
  description: "Simulate commit, branch, checkout, merge, rebase, cherry-pick, tag, and reset on a real commit DAG.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "commit init app",
        "branch feature",
        "checkout feature",
        "commit add login",
        "commit add tests",
        "checkout main",
        "commit update readme",
        "merge feature",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "commit base",
        "branch topic",
        "checkout topic",
        "commit topic work",
        "checkout main",
        "commit main fix",
        "checkout topic",
        "rebase main",
      ].join("\n");
    }
    return [
      "commit v1",
      "tag v1.0",
      "branch hotfix",
      "checkout hotfix",
      "commit patch bug",
      "checkout main",
      "commit next feature",
    ].join("\n");
  },
  run(input, seed = 0) {
    return runGitDag(input, seed);
  },
};

// ---------------------------------------------------------------------------
// 9. Neural Networks (MLP Forward + Backprop)
// ---------------------------------------------------------------------------

function parseNeuralInput(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let activation = "sigmoid";
  let lr = 0.8;
  let epochs = 20;
  let hidden = 2;
  let inData = false;
  const data = [];

  for (const line of lines) {
    if (/^data\s*:$/i.test(line)) {
      inData = true;
      continue;
    }
    const kv = line.match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (kv && !line.includes("->")) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === "activation") activation = v.toLowerCase();
      else if (k === "lr") lr = Number(v);
      else if (k === "epochs") epochs = Math.trunc(Number(v));
      else if (k === "hidden") hidden = Math.trunc(Number(v));
      else return { error: `Unknown key '${k}' in neural network.` };
      continue;
    }
    if (inData || line.includes("->")) {
      const m = line.match(/^(.+?)\s*->\s*(-?\d+(?:\.\d+)?)$/);
      if (!m) return { error: `Invalid training sample '${line}'. Expected 'x1, x2 -> y'.` };
      const xs = m[1].split(",").map((s) => Number(s.trim()));
      const y = Number(m[2]);
      if (xs.length === 0 || xs.some((v) => !Number.isFinite(v)) || !Number.isFinite(y)) {
        return { error: `Non-numeric value in sample '${line}'.` };
      }
      data.push({ x: xs, y });
    } else {
      return { error: `Unrecognized line '${line}'.` };
    }
  }

  if (!["sigmoid", "tanh", "relu"].includes(activation)) {
    return { error: `Unsupported activation '${activation}'. Use sigmoid, tanh, or relu.` };
  }
  if (!Number.isFinite(lr) || lr <= 0 || lr > 5) return { error: "Learning rate lr must be in (0, 5]." };
  if (!Number.isFinite(epochs) || epochs < 1 || epochs > 60) return { error: "Epochs must be in [1, 60]." };
  if (!Number.isFinite(hidden) || hidden < 1 || hidden > 8) return { error: "Hidden units must be in [1, 8]." };
  if (data.length === 0) return { error: "No training data provided." };
  const inDim = data[0].x.length;
  if (data.some((d) => d.x.length !== inDim)) return { error: "All training samples must have the same input dimension." };

  return { activation, lr, epochs, hidden, inDim, data };
}

function runNeuralNetwork(input, seed = 0) {
  const parsed = parseNeuralInput(input);
  if (parsed.error) return errorFrames("Neural Network Error", parsed.error);

  const { activation, lr, epochs, hidden, inDim, data } = parsed;
  const rng = createRng(seed);
  const randWeight = () => roundNum((rng() * 2 - 1) * 0.9, 4);

  const W1 = Array.from({ length: hidden }, () => Array.from({ length: inDim }, randWeight));
  const b1 = Array.from({ length: hidden }, randWeight);
  const W2 = Array.from({ length: hidden }, randWeight);
  let b2 = randWeight();

  const act = (z) => {
    if (activation === "tanh") return Math.tanh(z);
    if (activation === "relu") return z > 0 ? z : 0;
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  };
  const dAct = (a, z) => {
    if (activation === "tanh") return 1 - a * a;
    if (activation === "relu") return z > 0 ? 1 : 0;
    return a * (1 - a);
  };

  function forward(x) {
    const z1 = [];
    const h = [];
    for (let j = 0; j < hidden; j++) {
      let sum = b1[j];
      for (let i = 0; i < inDim; i++) sum += W1[j][i] * x[i];
      z1.push(sum);
      h.push(act(sum));
    }
    let z2 = b2;
    for (let j = 0; j < hidden; j++) z2 += W2[j] * h[j];
    const yHat = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z2))));
    return { z1, h, yHat };
  }

  const lossCurve = [];
  const frames = [];

  for (let epoch = 0; epoch <= epochs; epoch++) {
    let totalLoss = 0;
    const preds = [];
    for (const sample of data) {
      const { h, yHat } = forward(sample.x);
      const err = yHat - sample.y;
      totalLoss += 0.5 * err * err;
      preds.push(yHat);
    }
    const mse = roundNum(totalLoss / data.length, 5);
    lossCurve.push([epoch, mse]);

    if (epoch === 0 || epoch === epochs || epoch % Math.max(1, Math.floor(epochs / 8)) === 0) {
      frames.push(
        makeFrame({
          title: epoch === 0 ? "Initial Network (Epoch 0)" : `Epoch ${epoch} (Loss=${mse})`,
          detail: `${inDim}->${hidden}->1 (${activation}, lr=${lr}); MSE=${mse}`,
          points: lossCurve.slice(),
          lines: lossCurve.length >= 2 ? [lossCurve.slice()] : [],
          table: [
            ["Input", "Target", "Prediction", "Error"],
            ...data.map((d, idx) => [
              d.x.join(", "),
              String(d.y),
              String(roundNum(preds[idx], 4)),
              String(roundNum(preds[idx] - d.y, 4)),
            ]),
          ],
        }),
      );
    }

    if (epoch < epochs) {
      for (const sample of data) {
        const { z1, h, yHat } = forward(sample.x);
        const dLoss = yHat - sample.y;
        const dOut = dLoss * yHat * (1 - yHat);
        const dH = [];
        for (let j = 0; j < hidden; j++) {
          dH.push(dOut * W2[j] * dAct(h[j], z1[j]));
        }
        for (let j = 0; j < hidden; j++) {
          W2[j] -= lr * dOut * h[j];
        }
        b2 -= lr * dOut;
        for (let j = 0; j < hidden; j++) {
          for (let i = 0; i < inDim; i++) {
            W1[j][i] -= lr * dH[j] * sample.x[i];
          }
          b1[j] -= lr * dH[j];
        }
      }
    }
  }

  return frames;
}

const neuralNetworkLab = {
  id: "neural-network",
  title: "Neural Network & Backprop",
  description: "Train an editable 2-layer MLP with forward pass, MSE loss, and exact backpropagation.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "activation: sigmoid",
        "lr: 1.5",
        "epochs: 30",
        "hidden: 2",
        "data:",
        "0, 0 -> 0",
        "0, 1 -> 1",
        "1, 0 -> 1",
        "1, 1 -> 0",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "activation: sigmoid",
        "lr: 1.0",
        "epochs: 20",
        "hidden: 2",
        "data:",
        "0, 0 -> 0",
        "0, 1 -> 0",
        "1, 0 -> 0",
        "1, 1 -> 1",
      ].join("\n");
    }
    return [
      "activation: tanh",
      "lr: 0.6",
      "epochs: 20",
      "hidden: 3",
      "data:",
      "0, 0 -> 0",
      "0, 1 -> 1",
      "1, 0 -> 1",
      "1, 1 -> 1",
    ].join("\n");
  },
  run(input, seed = 0) {
    return runNeuralNetwork(input, seed);
  },
};

// ---------------------------------------------------------------------------
// 10. Algorithm Debugging (Safe AST Stepper with Assertions & Array View)
// ---------------------------------------------------------------------------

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

const algorithmDebuggerLab = {
  id: "algorithm-debugger",
  title: "Algorithm Debugger",
  description: "Step through editable pseudocode with arrays, loops, variable watches, and assert invariants.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "let arr = [2, 5, 8, 12, 16, 23];",
        "let target = 16;",
        "let low = 0;",
        "let high = 5;",
        "let found = -1;",
        "while (low <= high) {",
        "  let mid = floor((low + high) / 2);",
        "  assert(mid >= 0 && mid < 6);",
        "  if (arr[mid] == target) {",
        "    found = mid;",
        "    break;",
        "  } else if (arr[mid] < target) {",
        "    low = mid + 1;",
        "  } else {",
        "    high = mid - 1;",
        "  }",
        "}",
        "assert(found == 4);",
        "return found;",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "let arr = [4, 1, 7, 3, 9];",
        "let maxVal = arr[0];",
        "let i = 1;",
        "while (i < len(arr)) {",
        "  if (arr[i] > maxVal) {",
        "    maxVal = arr[i];",
        "  }",
        "  i = i + 1;",
        "}",
        "assert(maxVal == 9);",
        "return maxVal;",
      ].join("\n");
    }
    return [
      "let arr = [1, 3, 5, 7, 9];",
      "let sum = 0;",
      "let i = 0;",
      "while (i < len(arr)) {",
      "  sum = sum + arr[i];",
      "  i = i + 1;",
      "}",
      "assert(sum == 25);",
      "return sum;",
    ].join("\n");
  },
  run(input) {
    return runAlgorithmDebugger(input);
  },
};

// ---------------------------------------------------------------------------
// 11. Editable Data Structures (BST, AVL, MinHeap, Hash, Stack, Queue, LinkedList)
// ---------------------------------------------------------------------------

function parseDsInput(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let structure = null;
  let inOps = false;
  const ops = [];

  for (const line of lines) {
    if (/^ops\s*:$/i.test(line)) {
      inOps = true;
      continue;
    }
    const kv = line.match(/^structure\s*:\s*(\S+)$/i);
    if (kv && !inOps) {
      structure = kv[1].toLowerCase();
      continue;
    }
    const parts = line.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const validCmds = new Set(["insert", "delete", "remove", "search", "find", "push", "pop", "enqueue", "dequeue"]);
    if (!validCmds.has(cmd)) {
      return { error: `Unknown data structure operation '${cmd}'.` };
    }
    let arg = null;
    if (!["pop", "dequeue"].includes(cmd)) {
      if (parts.length < 2 || Number.isNaN(Number(parts[1]))) {
        return { error: `Operation '${line}' requires a numeric argument.` };
      }
      arg = Number(parts[1]);
    }
    ops.push({ cmd, arg, raw: line });
  }

  const validStructures = new Set(["bst", "avl", "minheap", "hash", "stack", "queue", "linkedlist"]);
  if (!structure || !validStructures.has(structure)) {
    return { error: `Unsupported or missing structure '${structure ?? ""}'. Use bst, avl, minheap, hash, stack, queue, or linkedlist.` };
  }
  if (ops.length === 0 || ops.length > 60) {
    return { error: "Provide between 1 and 60 operations." };
  }

  return { structure, ops };
}

function layoutTreeNodes(root) {
  const points = [];
  const lines = [];
  const inorder = [];
  let rank = 0;

  function visit(node, depth) {
    if (!node) return null;
    const leftPt = visit(node.left, depth + 1);
    const pt = [rank++, -depth];
    inorder.push(node.val);
    points.push(pt);
    const rightPt = visit(node.right, depth + 1);
    if (leftPt) lines.push([pt, leftPt]);
    if (rightPt) lines.push([pt, rightPt]);
    return pt;
  }

  visit(root, 0);
  return { points, lines, inorder };
}

function runDataStructures(input) {
  const parsed = parseDsInput(input);
  if (parsed.error) return errorFrames("Data Structures Error", parsed.error);

  const { structure, ops } = parsed;
  const frames = [];

  if (structure === "bst" || structure === "avl") {
    let root = null;
    const h = (n) => (n ? n.h : 0);
    const upd = (n) => {
      n.h = 1 + Math.max(h(n.left), h(n.right));
      return n;
    };
    const rotR = (y) => {
      const x = y.left;
      y.left = x.right;
      x.right = y;
      upd(y);
      return upd(x);
    };
    const rotL = (x) => {
      const y = x.right;
      x.right = y.left;
      y.left = x;
      upd(x);
      return upd(y);
    };
    const balance = (n, notes) => {
      upd(n);
      const bf = h(n.left) - h(n.right);
      if (bf > 1) {
        if (h(n.left.left) < h(n.left.right)) {
          n.left = rotL(n.left);
          notes.push("LR rotation");
        } else {
          notes.push("LL rotation");
        }
        return rotR(n);
      }
      if (bf < -1) {
        if (h(n.right.right) < h(n.right.left)) {
          n.right = rotR(n.right);
          notes.push("RL rotation");
        } else {
          notes.push("RR rotation");
        }
        return rotL(n);
      }
      return n;
    };

    const insertNode = (n, val, notes) => {
      if (!n) return { val, left: null, right: null, h: 1 };
      if (val < n.val) n.left = insertNode(n.left, val, notes);
      else if (val > n.val) n.right = insertNode(n.right, val, notes);
      return structure === "avl" ? balance(n, notes) : upd(n);
    };
    const deleteNode = (n, val, notes) => {
      if (!n) return null;
      if (val < n.val) n.left = deleteNode(n.left, val, notes);
      else if (val > n.val) n.right = deleteNode(n.right, val, notes);
      else {
        if (!n.left) return n.right;
        if (!n.right) return n.left;
        let succ = n.right;
        while (succ.left) succ = succ.left;
        n.val = succ.val;
        n.right = deleteNode(n.right, succ.val, notes);
      }
      return structure === "avl" ? balance(n, notes) : upd(n);
    };
    const searchNode = (n, val, path) => {
      if (!n) return false;
      path.push(n.val);
      if (val === n.val) return true;
      return val < n.val ? searchNode(n.left, val, path) : searchNode(n.right, val, path);
    };

    for (const op of ops) {
      const notes = [];
      let outcome = "";
      if (op.cmd === "insert" || op.cmd === "push") {
        root = insertNode(root, op.arg, notes);
        outcome = `Inserted ${op.arg}${notes.length ? ` (${notes.join(", ")})` : ""}`;
      } else if (op.cmd === "delete" || op.cmd === "remove") {
        root = deleteNode(root, op.arg, notes);
        outcome = `Deleted ${op.arg}${notes.length ? ` (${notes.join(", ")})` : ""}`;
      } else if (op.cmd === "search" || op.cmd === "find") {
        const path = [];
        const found = searchNode(root, op.arg, path);
        outcome = `${found ? "Found" : "Not found"} ${op.arg} via [${path.join(" -> ")}]`;
      }
      const geom = layoutTreeNodes(root);
      frames.push(
        makeFrame({
          title: `${structure.toUpperCase()}: ${op.raw}`,
          detail: `${outcome}. In-order: [${geom.inorder.join(", ")}]`,
          points: geom.points,
          lines: geom.lines,
          table: [
            ["Operation", "Outcome", "In-Order Traversal"],
            [op.raw, outcome, geom.inorder.join(", ") || "(empty)"],
          ],
        }),
      );
    }
    return frames;
  }

  if (structure === "minheap") {
    const heap = [];
    for (const op of ops) {
      let outcome = "";
      if (op.cmd === "insert" || op.cmd === "push") {
        heap.push(op.arg);
        let i = heap.length - 1;
        while (i > 0) {
          const p = Math.floor((i - 1) / 2);
          if (heap[p] <= heap[i]) break;
          [heap[p], heap[i]] = [heap[i], heap[p]];
          i = p;
        }
        outcome = `Pushed ${op.arg}`;
      } else if (op.cmd === "pop" || op.cmd === "delete" || op.cmd === "remove") {
        if (heap.length === 0) {
          outcome = "Heap empty";
        } else {
          const min = heap[0];
          const last = heap.pop();
          if (heap.length > 0) {
            heap[0] = last;
            let i = 0;
            while (true) {
              const l = 2 * i + 1;
              const r = 2 * i + 2;
              let small = i;
              if (l < heap.length && heap[l] < heap[small]) small = l;
              if (r < heap.length && heap[r] < heap[small]) small = r;
              if (small === i) break;
              [heap[i], heap[small]] = [heap[small], heap[i]];
              i = small;
            }
          }
          outcome = `Popped min=${min}`;
        }
      }
      const buildHeapTree = (idx) =>
        idx < heap.length ? { val: heap[idx], left: buildHeapTree(2 * idx + 1), right: buildHeapTree(2 * idx + 2) } : null;
      const geom = layoutTreeNodes(buildHeapTree(0));
      frames.push(
        makeFrame({
          title: `MINHEAP: ${op.raw}`,
          detail: `${outcome}. Array: [${heap.join(", ")}]`,
          points: geom.points,
          lines: geom.lines,
          table: [
            ["Operation", "Outcome", "Heap Array"],
            [op.raw, outcome, heap.join(", ") || "(empty)"],
          ],
        }),
      );
    }
    return frames;
  }

  if (structure === "hash") {
    const size = 7;
    const buckets = new Array(size).fill(null);
    for (const op of ops) {
      let outcome = "";
      const startIdx = ((Math.trunc(op.arg) % size) + size) % size;
      const probes = [];
      if (op.cmd === "insert") {
        let placed = false;
        for (let step = 0; step < size; step++) {
          const idx = (startIdx + step) % size;
          probes.push(idx);
          if (buckets[idx] === null || buckets[idx] === "TOMBSTONE" || buckets[idx] === op.arg) {
            buckets[idx] = op.arg;
            placed = true;
            outcome = `Inserted ${op.arg} at bucket ${idx} (probes: ${probes.join("->")})`;
            break;
          }
        }
        if (!placed) outcome = `Hash table full; could not insert ${op.arg}`;
      } else if (op.cmd === "search" || op.cmd === "find") {
        let found = -1;
        for (let step = 0; step < size; step++) {
          const idx = (startIdx + step) % size;
          probes.push(idx);
          if (buckets[idx] === null) break;
          if (buckets[idx] === op.arg) {
            found = idx;
            break;
          }
        }
        outcome = found >= 0 ? `Found ${op.arg} at bucket ${found}` : `Not found ${op.arg}`;
      } else if (op.cmd === "delete" || op.cmd === "remove") {
        let removed = false;
        for (let step = 0; step < size; step++) {
          const idx = (startIdx + step) % size;
          if (buckets[idx] === null) break;
          if (buckets[idx] === op.arg) {
            buckets[idx] = "TOMBSTONE";
            removed = true;
            outcome = `Deleted ${op.arg} from bucket ${idx}`;
            break;
          }
        }
        if (!removed) outcome = `${op.arg} not in table`;
      }
      frames.push(
        makeFrame({
          title: `HASH: ${op.raw}`,
          detail: outcome,
          points: buckets.map((v, idx) => [idx, typeof v === "number" ? 1 : 0]),
          table: [
            ["Bucket", ...buckets.map((_, i) => String(i))],
            ["Value", ...buckets.map((v) => (v === null ? "-" : String(v)))],
          ],
        }),
      );
    }
    return frames;
  }

  // stack, queue, linkedlist
  const seq = [];
  for (const op of ops) {
    let outcome = "";
    if (op.cmd === "push" || op.cmd === "enqueue" || op.cmd === "insert") {
      seq.push(op.arg);
      outcome = `Added ${op.arg}`;
    } else if (op.cmd === "pop") {
      outcome = seq.length ? `Popped ${seq.pop()}` : "Empty";
    } else if (op.cmd === "dequeue") {
      outcome = seq.length ? `Dequeued ${seq.shift()}` : "Empty";
    } else if (op.cmd === "delete" || op.cmd === "remove") {
      const idx = seq.indexOf(op.arg);
      if (idx >= 0) {
        seq.splice(idx, 1);
        outcome = `Removed ${op.arg}`;
      } else {
        outcome = `${op.arg} not found`;
      }
    } else if (op.cmd === "search" || op.cmd === "find") {
      const idx = seq.indexOf(op.arg);
      outcome = idx >= 0 ? `Found ${op.arg} at index ${idx}` : `${op.arg} not found`;
    }
    const pts = seq.map((_, i) => [i, 0]);
    const lines = seq.length >= 2 ? [pts] : [];
    frames.push(
      makeFrame({
        title: `${structure.toUpperCase()}: ${op.raw}`,
        detail: `${outcome}. Elements: [${seq.join(", ")}]`,
        points: pts,
        lines,
        table: [
          ["Operation", "Outcome", "Contents"],
          [op.raw, outcome, seq.join(", ") || "(empty)"],
        ],
      }),
    );
  }
  return frames;
}

const dataStructuresLab = {
  id: "data-structures",
  title: "Editable Data Structures",
  description: "Simulate AVL, BST, Min-Heap, Hash Table, Stack, Queue, and Linked List operations.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "structure: avl",
        "ops:",
        "insert 30",
        "insert 20",
        "insert 10",
        "insert 25",
        "insert 40",
        "delete 20",
        "search 25",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "structure: minheap",
        "ops:",
        "push 15",
        "push 7",
        "push 22",
        "push 3",
        "pop",
        "pop",
      ].join("\n");
    }
    return [
      "structure: hash",
      "ops:",
      "insert 10",
      "insert 17",
      "insert 24",
      "search 17",
      "delete 17",
      "search 24",
    ].join("\n");
  },
  run(input) {
    return runDataStructures(input);
  },
};

// ---------------------------------------------------------------------------
// Exported Labs Catalog
// ---------------------------------------------------------------------------

export const labs = [
  finiteAutomataLab,
  pushdownAutomataLab,
  turingMachineLab,
  compilerStagesLab,
  cpuSimulatorLab,
  osSchedulingLab,
  sqlEngineLab,
  gitDagLab,
  neuralNetworkLab,
  algorithmDebuggerLab,
  dataStructuresLab,
];
