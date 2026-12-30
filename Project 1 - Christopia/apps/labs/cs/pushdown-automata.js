import { roundNum, makeFrame, errorFrames, validateInputString, nonEmptyLines, circlePositions, isEps } from "./helpers.js";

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

export function run(input) {
  return runPDA(input);
}
