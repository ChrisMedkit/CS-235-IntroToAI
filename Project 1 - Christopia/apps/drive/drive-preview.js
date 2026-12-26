// Rich, compact, Win98-styled previews for Christopia Drive items.
// Pure DOM construction via document.createElement / createElementNS.
import {
  validateRecord,
  RECORD_TYPES,
  SOCIAL_APP_IDS,
  EXPERIMENT_APP_IDS,
} from "../../shared/contracts/records.js";
import { parseMatrix } from "../../shared/utilities/utils.js";
import { TOOLS } from "../../shared/contracts/tools.js";
import { el } from "../../shared/components/dom.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const RASTER_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,([A-Za-z0-9+/]+={0,2})$/i;

const ALLOWED_TYPES = new Set(RECORD_TYPES);
const FORBIDDEN_TYPES = new Set(["social", "journal", "forum", "events", "friends", "vault"]);
const SOCIAL_IDS = new Set([...SOCIAL_APP_IDS, ...FORBIDDEN_TYPES]);
const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));

const TYPE_INFO = {
  folder: { label: "Folder", tag: "[DIR]", icon: "assets/images/icons/folder.svg" },
  matrix: { label: "Matrix", tag: "[MAT]", icon: "assets/images/icons/matrix.svg" },
  function: { label: "Function Plot", tag: "[PLT]", icon: "assets/images/icons/plotter.svg" },
  table: { label: "Table", tag: "[TBL]", icon: "assets/images/icons/matrix.svg" },
  note: { label: "Note", tag: "[TXT]", icon: "assets/images/icons/latex.svg" },
  image: { label: "Image", tag: "[IMG]", icon: "assets/images/icons/scanner.svg" },
  experiment: { label: "Experiment", tag: "[EXP]", icon: "assets/images/icons/math-lab.svg" },
};

const LIMITS = Object.freeze({
  folderEntries: 8,
  entryNameChars: 48,
  matrixRows: 6,
  matrixCols: 6,
  tableRows: 8,
  tableCols: 6,
  expressions: 8,
  expressionChars: 120,
  plotPoints: 180,
  noteLines: 14,
  noteChars: 800,
  experimentKeys: 6,
  experimentValueChars: 140,
});

const assetUrl = (relPath) => new URL(`../../${relPath}`, import.meta.url).href;

function ensureStylesheet() {
  if (typeof document === "undefined" || !document.head) return null;
  const href = assetUrl("apps/drive/drive-preview.css");
  const links = typeof document.head.querySelectorAll === "function"
    ? [...document.head.querySelectorAll('link[rel="stylesheet"]')]
    : [];
  const existing = links.find(
    (link) =>
      link.dataset?.drivePreviewCss === "true" ||
      link.href === href ||
      link.getAttribute?.("href")?.endsWith("/apps/drive/drive-preview.css") ||
      link.getAttribute?.("href") === "apps/drive/drive-preview.css",
  );
  if (existing) return existing;
  const link = el("link", { rel: "stylesheet", href });
  if (link.dataset) link.dataset.drivePreviewCss = "true";
  document.head.append(link);
  return link;
}

function truncateText(value, maxChars) {
  const str = String(value ?? "");
  if (str.length <= maxChars) return str;
  return `${str.slice(0, Math.max(0, maxChars - 3))}...`;
}

function formatNumber(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (Object.is(value, -0)) return "0";
  if (Number.isInteger(value)) return String(value);
  const abs = Math.abs(value);
  if (abs >= 1e6 || (abs > 0 && abs < 1e-4)) {
    return value.toExponential(2);
  }
  return String(Number(value.toFixed(4)));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isSafeValidRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return false;
  if (FORBIDDEN_TYPES.has(record.type) || !ALLOWED_TYPES.has(record.type)) return false;
  if (record.type === "experiment") {
    const appId = record.data?.appId;
    if (typeof appId !== "string" || SOCIAL_IDS.has(appId) || !EXPERIMENT_APP_IDS.includes(appId)) {
      return false;
    }
  }
  try {
    validateRecord(record);
    return true;
  } catch {
    return false;
  }
}

function buildHeader(kind, titleText, badges = [], iconPath = null) {
  const iconSrc = iconPath || TYPE_INFO[kind]?.icon;
  const titleChildren = [];
  if (iconSrc) {
    titleChildren.push(
      el("img", {
        className: "drive-preview-icon",
        src: assetUrl(iconSrc),
        alt: "",
        width: 14,
        height: 14,
      }),
    );
  }
  titleChildren.push(el("span", { textContent: titleText }));

  const badgeNodes = badges
    .filter((b) => b !== null && b !== undefined && b !== "")
    .map((label) => el("span", { className: "drive-preview-badge", textContent: String(label) }));

  return el(
    "div",
    { className: "drive-preview-header" },
    el("div", { className: "drive-preview-title" }, ...titleChildren),
    el("div", { className: "drive-preview-badges" }, ...badgeNodes),
  );
}

function renderFolderPreview(item, items) {
  const list = Array.isArray(items) ? items : [];
  const children = list.filter((other) => {
    if (!other || typeof other !== "object" || other.trashed === true) return false;
    if (other.parentId !== item.id) return false;
    if (other.record === null) return true;
    return isSafeValidRecord(other.record);
  });

  const counts = new Map();
  for (const child of children) {
    const kind = child.record === null ? "folder" : child.record.type;
    counts.set(kind, (counts.get(kind) || 0) + 1);
  }

  const badges = [`${children.length} item${children.length === 1 ? "" : "s"}`];
  for (const kind of ["folder", ...RECORD_TYPES]) {
    const count = counts.get(kind);
    if (count) {
      const label = TYPE_INFO[kind]?.label ?? kind;
      badges.push(`${count} ${label}${count === 1 ? "" : "s"}`);
    }
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--folder" },
    buildHeader("folder", "Folder Contents", badges.slice(0, 4)),
  );
  root.dataset.previewKind = "folder";

  if (children.length === 0) {
    root.append(el("p", { className: "drive-preview-empty", textContent: "Empty folder." }));
    return root;
  }

  const visible = children.slice(0, LIMITS.folderEntries);
  const ul = el(
    "ul",
    { className: "drive-preview-folder-list" },
    ...visible.map((child) => {
      const kind = child.record === null ? "folder" : child.record.type;
      const tag = TYPE_INFO[kind]?.tag ?? "[DOC]";
      const name = truncateText(String(child.name || "Untitled").trim() || "Untitled", LIMITS.entryNameChars);
      return el(
        "li",
        { className: "drive-preview-folder-entry" },
        el("span", { className: "drive-preview-entry-tag", textContent: tag }),
        el("span", { className: "drive-preview-entry-name", textContent: name }),
      );
    }),
  );
  root.append(ul);

  if (children.length > visible.length) {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `+ ${children.length - visible.length} more item${children.length - visible.length === 1 ? "" : "s"}`,
      }),
    );
  }
  return root;
}

function renderMatrixPreview(record) {
  let rows;
  try {
    rows = parseMatrix(record.data.text);
  } catch {
    return null;
  }
  const totalRows = rows.length;
  const totalCols = rows[0]?.length ?? 0;
  const maxR = Math.min(totalRows, LIMITS.matrixRows);
  const maxC = Math.min(totalCols, LIMITS.matrixCols);
  const truncatedRows = totalRows > maxR;
  const truncatedCols = totalCols > maxC;

  const tbody = el("tbody");
  for (let r = 0; r < maxR; r++) {
    const tr = el("tr");
    for (let c = 0; c < maxC; c++) {
      tr.append(el("td", { textContent: formatNumber(rows[r][c]) }));
    }
    if (truncatedCols) {
      tr.append(el("td", { textContent: "..." }));
    }
    tbody.append(tr);
  }
  if (truncatedRows) {
    const tr = el("tr");
    for (let c = 0; c < maxC; c++) {
      tr.append(el("td", { textContent: "..." }));
    }
    if (truncatedCols) tr.append(el("td", { textContent: "..." }));
    tbody.append(tr);
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--matrix" },
    buildHeader("matrix", "Matrix", [
      `${totalRows}×${totalCols}`,
      String(record.data.op || "rref").toUpperCase(),
    ]),
    el(
      "div",
      { className: "drive-preview-matrix-wrap" },
      el("span", { className: "drive-preview-matrix-bracket drive-preview-matrix-bracket--left" }),
      el("table", { className: "drive-preview-matrix-grid" }, tbody),
      el("span", { className: "drive-preview-matrix-bracket drive-preview-matrix-bracket--right" }),
    ),
  );
  root.dataset.previewKind = "matrix";

  if (truncatedRows || truncatedCols) {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `Showing ${maxR}×${maxC} of ${totalRows}×${totalCols} cells`,
      }),
    );
  }
  return root;
}

function renderTablePreview(record) {
  const rows = record.data.rows;
  const totalRows = rows.length;
  const totalCols = rows[0]?.length ?? 0;
  const maxR = Math.min(totalRows, LIMITS.tableRows);
  const maxC = Math.min(totalCols, LIMITS.tableCols);
  const truncatedRows = totalRows > maxR;
  const truncatedCols = totalCols > maxC;

  const headRow = el("tr", {}, el("th", { className: "drive-preview-row-head", textContent: "#" }));
  for (let c = 0; c < maxC; c++) {
    headRow.append(el("th", { textContent: `C${c + 1}` }));
  }
  if (truncatedCols) headRow.append(el("th", { textContent: "..." }));

  const tbody = el("tbody");
  for (let r = 0; r < maxR; r++) {
    const tr = el("tr", {}, el("th", { className: "drive-preview-row-head", textContent: String(r + 1) }));
    for (let c = 0; c < maxC; c++) {
      tr.append(el("td", { textContent: formatNumber(rows[r][c]) }));
    }
    if (truncatedCols) tr.append(el("td", { textContent: "..." }));
    tbody.append(tr);
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--table" },
    buildHeader("table", "Data Table", [
      `${totalRows} row${totalRows === 1 ? "" : "s"}`,
      `${totalCols} col${totalCols === 1 ? "" : "s"}`,
    ]),
    el(
      "div",
      { className: "drive-preview-table-wrap" },
      el("table", { className: "drive-preview-table" }, el("thead", {}, headRow), tbody),
    ),
  );
  root.dataset.previewKind = "table";

  if (truncatedRows || truncatedCols) {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `Showing ${maxR}×${maxC} of ${totalRows}×${totalCols}`,
      }),
    );
  }
  return root;
}

function samplePoints(points, maxCount) {
  if (points.length <= maxCount) return points;
  const sampled = [];
  const step = (points.length - 1) / (maxCount - 1);
  for (let i = 0; i < maxCount; i++) {
    sampled.push(points[Math.round(i * step)]);
  }
  return sampled;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    node.setAttribute(key, String(val));
  }
  return node;
}

function buildSvgPointPlot(points, ranges, mode) {
  if (typeof document.createElementNS !== "function") return null;
  const sampled = samplePoints(points, LIMITS.plotPoints);
  const w = 240;
  const h = 120;
  const pad = 12;

  let [xMin, xMax, yMin, yMax] = ranges;
  for (const pt of sampled) {
    if (pt[0] < xMin) xMin = pt[0];
    if (pt[0] > xMax) xMax = pt[0];
    if (pt[1] < yMin) yMin = pt[1];
    if (pt[1] > yMax) yMax = pt[1];
  }
  const xSpan = xMax - xMin || 1;
  const ySpan = yMax - yMin || 1;

  const mapX = (x) => pad + ((x - xMin) / xSpan) * (w - pad * 2);
  const mapY = (y) => h - pad - ((y - yMin) / ySpan) * (h - pad * 2);

  const svg = svgEl("svg", {
    class: "drive-preview-plot-svg",
    viewBox: `0 0 ${w} ${h}`,
    role: "img",
    "aria-label": `${mode.toUpperCase()} plotted points preview`,
  });

  if (xMin <= 0 && xMax >= 0) {
    const x0 = mapX(0).toFixed(1);
    svg.append(svgEl("line", { class: "drive-preview-plot-axis", x1: x0, y1: pad, x2: x0, y2: h - pad }));
  }
  if (yMin <= 0 && yMax >= 0) {
    const y0 = mapY(0).toFixed(1);
    svg.append(svgEl("line", { class: "drive-preview-plot-axis", x1: pad, y1: y0, x2: w - pad, y2: y0 }));
  }

  let monotonicX = mode === "2d" && sampled.length > 1;
  for (let i = 1; i < sampled.length && monotonicX; i++) {
    if (sampled[i][0] < sampled[i - 1][0]) monotonicX = false;
  }

  if (monotonicX) {
    const polyPts = sampled.map((pt) => `${mapX(pt[0]).toFixed(1)},${mapY(pt[1]).toFixed(1)}`).join(" ");
    svg.append(svgEl("polyline", { class: "drive-preview-plot-line", points: polyPts }));
  }

  const radius = sampled.length > 60 ? 2 : 3;
  for (const pt of sampled) {
    svg.append(
      svgEl("circle", {
        class: "drive-preview-plot-point",
        cx: mapX(pt[0]).toFixed(1),
        cy: mapY(pt[1]).toFixed(1),
        r: radius,
      }),
    );
  }

  return el(
    "div",
    { className: "drive-preview-plot-frame" },
    svg,
    el(
      "div",
      { className: "drive-preview-plot-bounds" },
      el("span", { textContent: `x: [${formatNumber(xMin)}, ${formatNumber(xMax)}]` }),
      el("span", { textContent: `y: [${formatNumber(yMin)}, ${formatNumber(yMax)}]` }),
    ),
  );
}

function renderFunctionPreview(record) {
  const { mode, expressions, ranges, points } = record.data;
  const hasPoints = Array.isArray(points) && points.length > 0;
  const badges = [String(mode || "2d").toUpperCase()];
  if (expressions.length > 0) {
    badges.push(`${expressions.length} formula${expressions.length === 1 ? "" : "s"}`);
  }
  if (hasPoints) {
    badges.push(`${points.length} pt${points.length === 1 ? "" : "s"}`);
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--function" },
    buildHeader("function", "Function Plot", badges),
  );
  root.dataset.previewKind = "function";

  if (hasPoints) {
    const plotNode = buildSvgPointPlot(points, ranges, mode);
    if (plotNode) root.append(plotNode);
    if (points.length > LIMITS.plotPoints) {
      root.append(
        el("div", {
          className: "drive-preview-meta",
          textContent: `Sampled ${LIMITS.plotPoints} of ${points.length} points${mode === "3d" ? " (XY projection)" : ""}`,
        }),
      );
    } else if (mode === "3d") {
      root.append(
        el("div", { className: "drive-preview-meta", textContent: "3D coordinates projected to XY plane" }),
      );
    }
  } else {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `Window x: [${formatNumber(ranges[0])}, ${formatNumber(ranges[1])}], y: [${formatNumber(ranges[2])}, ${formatNumber(ranges[3])}]`,
      }),
    );
  }

  if (expressions.length > 0) {
    const visibleExprs = expressions.slice(0, LIMITS.expressions);
    const listNode = el(
      "ul",
      { className: "drive-preview-formula-list" },
      ...visibleExprs.map((expr, i) =>
        el(
          "li",
          { className: "drive-preview-formula-item" },
          el("span", { className: "drive-preview-formula-label", textContent: `f${i + 1}:` }),
          el("span", { textContent: truncateText(expr.trim(), LIMITS.expressionChars) }),
        ),
      ),
    );
    root.append(listNode);
    if (expressions.length > visibleExprs.length) {
      root.append(
        el("div", {
          className: "drive-preview-meta",
          textContent: `+ ${expressions.length - visibleExprs.length} more formula${expressions.length - visibleExprs.length === 1 ? "" : "s"}`,
        }),
      );
    }
  }

  return root;
}

function renderNotePreview(record) {
  const fullText = record.data.text;
  const lines = fullText.split(/\r?\n/);
  const lineCount = lines.length;
  const charCount = fullText.length;

  let clipped = lines.slice(0, LIMITS.noteLines).join("\n");
  let wasTruncated = lines.length > LIMITS.noteLines;
  if (clipped.length > LIMITS.noteChars) {
    clipped = clipped.slice(0, LIMITS.noteChars);
    wasTruncated = true;
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--note" },
    buildHeader("note", "Note Paper", [
      `${lineCount} line${lineCount === 1 ? "" : "s"}`,
      `${charCount} char${charCount === 1 ? "" : "s"}`,
    ]),
    el("pre", { className: "drive-preview-note-paper", textContent: clipped }),
  );
  root.dataset.previewKind = "note";

  if (wasTruncated) {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `Preview clipped at ${clipped.length} of ${charCount} characters`,
      }),
    );
  }
  return root;
}

function formatStateValue(value) {
  if (value === null) return "null";
  if (typeof value === "string") return truncateText(value.replace(/\s+/g, " ").trim() || "(empty)", LIMITS.experimentValueChars);
  if (typeof value === "number") return formatNumber(value);
  if (typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `[${value.length} item${value.length === 1 ? "" : "s"}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value);
    return `{${keys.length} field${keys.length === 1 ? "" : "s"}}`;
  }
  return String(value);
}

function renderExperimentPreview(record) {
  const { appId, state } = record.data;
  const tool = TOOL_MAP.get(appId);
  const appName = tool?.name ?? appId;
  const icon = tool?.icon ?? TYPE_INFO.experiment.icon;

  const badges = [appName];
  if (typeof state.labId === "string" && state.labId.trim()) {
    badges.push(truncateText(state.labId.trim(), 32));
  }
  if (typeof state.seed === "number" && Number.isFinite(state.seed)) {
    badges.push(`seed ${state.seed}`);
  }

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--experiment" },
    buildHeader("experiment", "Experiment", badges, icon),
  );
  root.dataset.previewKind = "experiment";

  const entries = Object.entries(state).filter(([key]) => key !== "labId" && key !== "seed");
  if (entries.length === 0) {
    root.append(el("p", { className: "drive-preview-empty", textContent: "Saved lab configuration." }));
    return root;
  }

  const visible = entries.slice(0, LIMITS.experimentKeys);
  const dl = el("dl", { className: "drive-preview-kv-list" });
  for (const [key, val] of visible) {
    dl.append(
      el("dt", { textContent: truncateText(key, 32) }),
      el("dd", { textContent: formatStateValue(val) }),
    );
  }
  root.append(dl);

  if (entries.length > visible.length) {
    root.append(
      el("div", {
        className: "drive-preview-meta",
        textContent: `+ ${entries.length - visible.length} more state field${entries.length - visible.length === 1 ? "" : "s"}`,
      }),
    );
  }
  return root;
}

function renderImagePreview(record, item) {
  const src = record.data.src;
  const match = typeof src === "string" ? src.match(RASTER_DATA_URL_RE) : null;
  if (!match) return null;

  const mime = match[1].toUpperCase();
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  const altName = truncateText(String(item.name || "Drive image preview"), 80);

  const root = el(
    "div",
    { className: "drive-rich-preview drive-rich-preview--image" },
    buildHeader("image", "Image", [mime, formatBytes(approxBytes)]),
    el(
      "div",
      { className: "drive-preview-image-frame" },
      el("img", { src, alt: altName }),
    ),
  );
  root.dataset.previewKind = "image";
  return root;
}

/**
 * Build a compact, Win98-styled DOM preview for a Drive item (folder or validated record).
 * Returns null for trashed, invalid, unsupported, or private/Journal items.
 * @param {unknown} item
 * @param {unknown[]} [items]
 * @returns {HTMLElement|null}
 */
export function createDrivePreview(item, items = []) {
  if (typeof document === "undefined") return null;
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  if (item.trashed === true) return null;

  ensureStylesheet();

  if (item.record === null) {
    return renderFolderPreview(item, items);
  }

  if (!isSafeValidRecord(item.record)) return null;

  switch (item.record.type) {
    case "matrix":
      return renderMatrixPreview(item.record);
    case "table":
      return renderTablePreview(item.record);
    case "function":
      return renderFunctionPreview(item.record);
    case "note":
      return renderNotePreview(item.record);
    case "experiment":
      return renderExperimentPreview(item.record);
    case "image":
      return renderImagePreview(item.record, item);
    default:
      return null;
  }
}
