export const MAX_INPUT_CHARS = 8000;
export const MAX_STEPS = 120;
export function roundNum(value, decimals = 4) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  const factor = 10 ** decimals;
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function sanitizePoint(pt) {
  if (!Array.isArray(pt) || (pt.length !== 2 && pt.length !== 3)) return null;
  const out = pt.map((v) => roundNum(v));
  return out.every((v) => Number.isFinite(v)) ? out : null;
}

export function makeFrame({ title, detail, points, lines, table }) {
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

export function errorFrames(title, detail) {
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

export function validateInputString(input) {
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

export function nonEmptyLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && !line.startsWith("//"));
}

export function circlePositions(labels, radius = 4) {
  const map = new Map();
  const n = Math.max(1, labels.length);
  for (let i = 0; i < labels.length; i++) {
    const angle = (2 * Math.PI * i) / n - Math.PI / 2;
    map.set(labels[i], [roundNum(radius * Math.cos(angle), 3), roundNum(radius * Math.sin(angle), 3)]);
  }
  return map;
}

export function isEps(sym) {
  return sym === "eps" || sym === "ε" || sym === "EPS";
}
