import { createRng } from "../seed.js";
import { MAX_STEPS, makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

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

export function run(input, seed = 0) {
  return runGitDag(input, seed);
}
