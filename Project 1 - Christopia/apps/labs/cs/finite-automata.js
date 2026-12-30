import { MAX_STEPS, makeFrame, errorFrames, validateInputString, nonEmptyLines, circlePositions, isEps } from "./helpers.js";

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

export function run(input) {
  return runFiniteAutomaton(input);
}
