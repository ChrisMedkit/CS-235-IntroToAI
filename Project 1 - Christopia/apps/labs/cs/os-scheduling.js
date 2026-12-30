import { MAX_STEPS, roundNum, makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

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

export function run(input) {
  return runOsScheduling(input);
}
