import { makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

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

export function run(input) {
  return runDataStructures(input);
}
