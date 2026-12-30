import { fmt, requireInputString, clampRange } from "./helpers.js";

function parsePlainMatrix(text) {
  requireInputString(text);
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new Error("Provide a 2x2 or 3x3 matrix with whitespace-separated rows.");
  const rows = lines.map((line, r) =>
    line
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((entry, c) => {
        const parts = entry.split("/");
        const val =
          parts.length === 2
            ? Number(parts[0]) / Number(parts[1])
            : parts.length === 1
              ? Number(entry)
              : NaN;
        if (!Number.isFinite(val) || parts.some((p) => p === "")) {
          throw new Error(`Row ${r + 1}, entry ${c + 1}: "${entry}" is not a finite number.`);
        }
        clampRange(val, -1000, 1000, `Matrix[${r + 1}][${c + 1}]`);
        return val;
      }),
  );
  const cols = rows[0].length;
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].length !== cols) {
      throw new Error(`Row ${r + 1} has ${rows[r].length} entries; expected ${cols}.`);
    }
  }
  if (!((rows.length === 2 && cols === 2) || (rows.length === 3 && cols === 3))) {
    throw new RangeError(`Matrix must be 2x2 or 3x3; got ${rows.length}x${cols}.`);
  }
  return rows;
}

function det3(m) {
  return (
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
    m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
    m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
  );
}

function matVec3(m, v) {
  return [
    m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
    m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
    m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
  ];
}

const CUBE_VERTS = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];

const CUBE_EDGES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

export function run(input, _seed = 0) {
  const raw = parsePlainMatrix(input);
  const dim = raw.length;
  const target =
    dim === 2
      ? [
          [raw[0][0], raw[0][1], 0],
          [raw[1][0], raw[1][1], 0],
          [0, 0, 1],
        ]
      : raw;

  const steps = 12;
  const frames = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const M = [0, 1, 2].map((r) =>
      [0, 1, 2].map((c) => (1 - t) * (r === c ? 1 : 0) + t * target[r][c]),
    );

    const verts = CUBE_VERTS.map((v) => matVec3(M, v));
    const lines = CUBE_EDGES.map(([a, b]) => [verts[a], verts[b]]);
    // Basis vectors from origin
    lines.push([[0, 0, 0], matVec3(M, [1, 0, 0])]);
    lines.push([[0, 0, 0], matVec3(M, [0, 1, 0])]);
    lines.push([[0, 0, 0], matVec3(M, [0, 0, 1])]);

    const d = det3(M);
    const tr = M[0][0] + M[1][1] + M[2][2];

    frames.push({
      title: `Transform t = ${fmt(t, 2)}`,
      detail: `${dim}x${dim} linear interpolation: det = ${fmt(d)}, trace = ${fmt(tr)}`,
      points: verts,
      lines,
      table: [
        ["c1", "c2", "c3"],
        ...M.map((row) => row.map((v) => fmt(v))),
      ],
    });
  }
  return frames;
}
