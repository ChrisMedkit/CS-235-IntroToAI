// Pure zero-DOM revision diff engine for Christopia Drive version history.
// Safe for browsers and Node tests; excludes social/forbidden records and redacts credentials.

import {
  ALLOWED_TYPES,
  FORBIDDEN_TYPES,
  SOCIAL_APP_IDS,
  isPlainObject,
} from "../../core/security/drive-import.js";
import { TOOL_MAP } from "./drive-records.js";

const MAX_DIFF_LINES = 200;
const MAX_FIELD_CHANGES = 40;
const MAX_STATE_DEPTH = 16;
const MAX_TEXT_SNIPPET = 240;
const CREDENTIAL_KEY_RE = /token|secret|password|passphrase|apikey|api_key|auth|cookie/i;
const RASTER_DATA_URL_RE = /^data:(image\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=]*)$/i;

function isForbiddenOrUnsupportedRecord(record) {
  if (record === null || record === undefined) return false;
  if (!isPlainObject(record)) return true;
  if (typeof record.type !== "string" || !record.type) return true;
  const lowerType = record.type.trim().toLowerCase();
  if (FORBIDDEN_TYPES.has(lowerType) || !ALLOWED_TYPES.has(record.type)) return true;
  if (!isPlainObject(record.data)) return true;
  if (record.type === "experiment") {
    const appId = typeof record.data.appId === "string" ? record.data.appId.trim().toLowerCase() : "";
    if (!appId || FORBIDDEN_TYPES.has(appId) || SOCIAL_APP_IDS.has(appId)) return true;
    if (isPlainObject(record.data.state)) {
      const stateAppId =
        typeof record.data.state.appId === "string"
          ? record.data.state.appId.trim().toLowerCase()
          : "";
      const stateCategory =
        typeof record.data.state.category === "string"
          ? record.data.state.category.trim().toLowerCase()
          : "";
      if (
        (stateAppId && (FORBIDDEN_TYPES.has(stateAppId) || SOCIAL_APP_IDS.has(stateAppId))) ||
        (stateCategory && (FORBIDDEN_TYPES.has(stateCategory) || SOCIAL_APP_IDS.has(stateCategory)))
      ) {
        return true;
      }
    }
  }
  return false;
}

function formatLocation(parentId, folderLabels) {
  if (parentId === null || parentId === undefined) return "My Drive";
  if (folderLabels instanceof Map) {
    const found = folderLabels.get(parentId);
    if (typeof found === "string" && found.trim()) return found;
  } else if (isPlainObject(folderLabels) && Object.hasOwn(folderLabels, parentId)) {
    const found = folderLabels[parentId];
    if (typeof found === "string" && found.trim()) return found;
  }
  return `Folder (${String(parentId).slice(0, 8)})`;
}

function getRecordKind(record) {
  if (record === null || record === undefined) return "folder";
  if (isPlainObject(record) && typeof record.type === "string") return record.type;
  return "unknown";
}

function deepEqual(a, b, depth = 0) {
  if (Object.is(a, b)) return true;
  if (depth > MAX_STATE_DEPTH) return false;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i], depth + 1)) return false;
    }
    return true;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key)) return false;
    if (!deepEqual(a[key], b[key], depth + 1)) return false;
  }
  return true;
}

function splitLines(text) {
  if (typeof text !== "string" || text.length === 0) return [];
  return text.split(/\r?\n/);
}

function diffLinesBounded(olderLines, newerLines) {
  const truncated = olderLines.length > MAX_DIFF_LINES || newerLines.length > MAX_DIFF_LINES;
  const oldSlice = olderLines.slice(0, MAX_DIFF_LINES);
  const newSlice = newerLines.slice(0, MAX_DIFF_LINES);

  const m = oldSlice.length;
  const n = newSlice.length;
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);

  for (let i = m - 1; i >= 0; i--) {
    const rowOffset = i * stride;
    const nextRowOffset = (i + 1) * stride;
    for (let j = n - 1; j >= 0; j--) {
      if (oldSlice[i] === newSlice[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  const hunks = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldSlice[i] === newSlice[j]) {
      hunks.push({ type: "same", text: oldSlice[i] });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      hunks.push({ type: "del", text: oldSlice[i] });
      removed += 1;
      i += 1;
    } else {
      hunks.push({ type: "add", text: newSlice[j] });
      added += 1;
      j += 1;
    }
  }
  while (i < m) {
    hunks.push({ type: "del", text: oldSlice[i] });
    removed += 1;
    i += 1;
  }
  while (j < n) {
    hunks.push({ type: "add", text: newSlice[j] });
    added += 1;
    j += 1;
  }

  // Account for changes past MAX_DIFF_LINES in O(N) without blowing up hunks or DP memory.
  if (truncated) {
    const tailOld = olderLines.slice(MAX_DIFF_LINES);
    const tailNew = newerLines.slice(MAX_DIFF_LINES);
    const sharedTail = Math.min(tailOld.length, tailNew.length);
    for (let k = 0; k < sharedTail; k++) {
      if (tailOld[k] === tailNew[k]) {
        unchanged += 1;
      } else {
        removed += 1;
        added += 1;
      }
    }
    if (tailOld.length > sharedTail) removed += tailOld.length - sharedTail;
    if (tailNew.length > sharedTail) added += tailNew.length - sharedTail;
  }

  return { added, removed, unchanged, truncated, hunks };
}

function formatLineBadge(added, removed, unitSingular = "line", unitPlural = "lines") {
  if (added > 0 && removed > 0) return `+${added} / -${removed} ${unitPlural}`;
  if (added > 0) return `+${added} ${added === 1 ? unitSingular : unitPlural}`;
  if (removed > 0) return `-${removed} ${removed === 1 ? unitSingular : unitPlural}`;
  return null;
}

function truncateText(text, maxLen = MAX_TEXT_SNIPPET) {
  const str = String(text ?? "");
  if (str.length <= maxLen) return { text: str, truncated: false };
  return { text: `${str.slice(0, maxLen - 1)}…`, truncated: true };
}

function parseMatrixDimensions(text) {
  const rows = splitLines(text)
    .map((line) => line.trim())
    .filter(Boolean);
  if (rows.length === 0) return "0×0";
  const cols = rows[0].split(/[\s,]+/).filter(Boolean).length;
  return `${rows.length}×${cols}`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function summarizeImage(data) {
  const src = typeof data?.src === "string" ? data.src : "";
  const match = src.match(RASTER_DATA_URL_RE);
  const mime = match ? match[1].toLowerCase() : "image";
  const payload = match ? match[2] : "";
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const approxBytes = payload.length > 0 ? Math.max(0, Math.floor((payload.length * 3) / 4) - padding) : 0;
  const fingerprint = src ? `#${fnv1aHex(src)}` : "#00000000";
  return {
    mime,
    approxBytes,
    sizeLabel: formatBytes(approxBytes),
    summary: `${mime} (${formatBytes(approxBytes)}, ${fingerprint})`,
  };
}

function redactValueForDisplay(value, depth = 0) {
  if (depth > 6) return "[…]";
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 12).map((entry) => redactValueForDisplay(entry, depth + 1));
  }
  if (!isPlainObject(value)) return String(value);
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (CREDENTIAL_KEY_RE.test(key)) {
      out[key] = "[redacted]";
    } else {
      out[key] = redactValueForDisplay(value[key], depth + 1);
    }
  }
  return out;
}

function formatStateValue(value) {
  if (value === undefined) return "—";
  if (value === null) return "null";
  if (typeof value === "string") {
    return truncateText(value, 160).text;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const safe = redactValueForDisplay(value);
  return truncateText(JSON.stringify(safe), 160).text;
}

function diffExperimentState(oldState, newState, prefix, changes, stateMeta, depth = 0) {
  if (changes.length >= MAX_FIELD_CHANGES) {
    stateMeta.truncated = true;
    return;
  }
  if (depth > MAX_STATE_DEPTH) {
    if (!deepEqual(oldState, newState, 0)) {
      changes.push({
        label: prefix || "state",
        before: "[nested]",
        after: "[nested (updated)]",
      });
      stateMeta.truncated = true;
    }
    return;
  }

  const oldObj = isPlainObject(oldState) ? oldState : {};
  const newObj = isPlainObject(newState) ? newState : {};
  const keys = [...new Set([...Object.keys(oldObj), ...Object.keys(newObj)])].sort();

  for (const key of keys) {
    if (changes.length >= MAX_FIELD_CHANGES) {
      stateMeta.truncated = true;
      return;
    }
    const label = prefix ? `${prefix}.${key}` : key;
    const hasOld = Object.hasOwn(oldObj, key);
    const hasNew = Object.hasOwn(newObj, key);
    const oldVal = hasOld ? oldObj[key] : undefined;
    const newVal = hasNew ? newObj[key] : undefined;

    if (CREDENTIAL_KEY_RE.test(key)) {
      if (hasOld && hasNew && deepEqual(oldVal, newVal)) continue;
      if (!hasOld && hasNew) {
        changes.push({ label, before: "—", after: "[redacted]" });
      } else if (hasOld && !hasNew) {
        changes.push({ label, before: "[redacted]", after: "—" });
      } else {
        changes.push({ label, before: "[redacted]", after: "[redacted (updated)]" });
      }
      continue;
    }

    if (hasOld && hasNew && isPlainObject(oldVal) && isPlainObject(newVal)) {
      diffExperimentState(oldVal, newVal, label, changes, stateMeta, depth + 1);
      continue;
    }

    if (hasOld && hasNew && deepEqual(oldVal, newVal)) continue;

    changes.push({
      label,
      before: hasOld ? formatStateValue(oldVal) : "—",
      after: hasNew ? formatStateValue(newVal) : "—",
    });
  }
}

function formatRanges(ranges) {
  if (!Array.isArray(ranges) || ranges.length !== 4) return "—";
  return `x: [${ranges[0]}, ${ranges[1]}], y: [${ranges[2]}, ${ranges[3]}]`;
}

function formatPoints(points) {
  if (!Array.isArray(points) || points.length === 0) return "0 points";
  const count = points.length;
  const sample = points
    .slice(0, 3)
    .map((pt) => (Array.isArray(pt) ? `(${pt.join(", ")})` : String(pt)))
    .join(", ");
  const suffix = count > 3 ? ", …" : "";
  return `${count} ${count === 1 ? "point" : "points"}: ${sample}${suffix}`;
}

function formatTableRow(row) {
  if (!Array.isArray(row)) return "—";
  return truncateText(row.join(" | "), 140).text;
}

function diffNoteContent(olderRecord, newerRecord) {
  const oldText = typeof olderRecord?.data?.text === "string" ? olderRecord.data.text : "";
  const newText = typeof newerRecord?.data?.text === "string" ? newerRecord.data.text : "";
  if (olderRecord && newerRecord && oldText === newText) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }
  const diff = diffLinesBounded(splitLines(oldText), splitLines(newText));
  const lineBadge = formatLineBadge(diff.added, diff.removed);
  return {
    contentDiff: { kind: "lines", ...diff },
    badges: lineBadge ? [lineBadge] : [],
  };
}

function diffMatrixContent(olderRecord, newerRecord) {
  const oldData = olderRecord?.data ?? {};
  const newData = newerRecord?.data ?? {};
  if (olderRecord && newerRecord && oldData.op === newData.op && oldData.text === newData.text) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }
  const changes = [];
  let truncated = false;
  const badges = [];

  if (!olderRecord || oldData.op !== newData.op) {
    changes.push({
      label: "Operation",
      before: olderRecord ? String(oldData.op ?? "—") : "—",
      after: newerRecord ? String(newData.op ?? "—") : "—",
    });
    if (olderRecord && newerRecord) badges.push("Operation changed");
  }

  const oldDim = olderRecord ? parseMatrixDimensions(oldData.text) : "—";
  const newDim = newerRecord ? parseMatrixDimensions(newData.text) : "—";
  if (!olderRecord || !newerRecord || oldDim !== newDim) {
    changes.push({ label: "Dimensions", before: oldDim, after: newDim });
  }

  if (!olderRecord || !newerRecord || oldData.text !== newData.text) {
    const beforeSnap = olderRecord ? truncateText(oldData.text ?? "") : { text: "—", truncated: false };
    const afterSnap = newerRecord ? truncateText(newData.text ?? "") : { text: "—", truncated: false };
    truncated = truncated || beforeSnap.truncated || afterSnap.truncated;
    changes.push({ label: "Matrix", before: beforeSnap.text, after: afterSnap.text });
    if (olderRecord && newerRecord) badges.push("Matrix updated");
  }

  return {
    contentDiff: changes.length > 0 ? { kind: "fields", changes, truncated } : { kind: "none" },
    badges,
  };
}

function diffTableContent(olderRecord, newerRecord) {
  const oldRows = Array.isArray(olderRecord?.data?.rows) ? olderRecord.data.rows : [];
  const newRows = Array.isArray(newerRecord?.data?.rows) ? newerRecord.data.rows : [];
  const oldCols = Array.isArray(olderRecord?.data?.columns) ? olderRecord.data.columns : null;
  const newCols = Array.isArray(newerRecord?.data?.columns) ? newerRecord.data.columns : null;

  if (olderRecord && newerRecord && deepEqual(oldRows, newRows) && deepEqual(oldCols, newCols)) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }

  const changes = [];
  let truncated = false;

  if (!deepEqual(oldCols, newCols) && (oldCols || newCols)) {
    changes.push({
      label: "Columns",
      before: oldCols ? oldCols.join(" | ") : "—",
      after: newCols ? newCols.join(" | ") : "—",
    });
  }

  const oldShape = olderRecord
    ? `${oldRows.length} × ${Array.isArray(oldRows[0]) ? oldRows[0].length : 0}`
    : "—";
  const newShape = newerRecord
    ? `${newRows.length} × ${Array.isArray(newRows[0]) ? newRows[0].length : 0}`
    : "—";
  if (!olderRecord || !newerRecord || oldShape !== newShape) {
    changes.push({ label: "Dimensions", before: oldShape, after: newShape });
  }

  const maxRows = Math.max(oldRows.length, newRows.length);
  for (let r = 0; r < maxRows; r++) {
    const hasOld = r < oldRows.length;
    const hasNew = r < newRows.length;
    if (hasOld && hasNew && deepEqual(oldRows[r], newRows[r])) continue;
    if (changes.length >= MAX_FIELD_CHANGES) {
      truncated = true;
      break;
    }
    changes.push({
      label: `Row ${r + 1}`,
      before: hasOld ? formatTableRow(oldRows[r]) : "—",
      after: hasNew ? formatTableRow(newRows[r]) : "—",
    });
  }

  return {
    contentDiff: changes.length > 0 ? { kind: "fields", changes, truncated } : { kind: "none" },
    badges: olderRecord && newerRecord && changes.length > 0 ? ["Table updated"] : [],
  };
}

function diffImageContent(olderRecord, newerRecord) {
  const oldSrc = typeof olderRecord?.data?.src === "string" ? olderRecord.data.src : "";
  const newSrc = typeof newerRecord?.data?.src === "string" ? newerRecord.data.src : "";
  if (olderRecord && newerRecord && oldSrc === newSrc) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }

  const oldInfo = olderRecord ? summarizeImage(olderRecord.data) : null;
  const newInfo = newerRecord ? summarizeImage(newerRecord.data) : null;
  const changes = [];

  if (!oldInfo || !newInfo || oldInfo.mime !== newInfo.mime) {
    changes.push({
      label: "Format",
      before: oldInfo ? oldInfo.mime : "—",
      after: newInfo ? newInfo.mime : "—",
    });
  }
  if (!oldInfo || !newInfo || oldInfo.approxBytes !== newInfo.approxBytes) {
    changes.push({
      label: "Size",
      before: oldInfo ? oldInfo.sizeLabel : "—",
      after: newInfo ? newInfo.sizeLabel : "—",
    });
  }
  changes.push({
    label: "Image",
    before: oldInfo ? oldInfo.summary : "—",
    after: newInfo ? newInfo.summary : "—",
  });

  return {
    contentDiff: { kind: "fields", changes, truncated: false },
    badges: olderRecord && newerRecord ? ["Image updated"] : [],
  };
}

function diffExperimentContent(olderRecord, newerRecord) {
  const oldData = olderRecord?.data ?? {};
  const newData = newerRecord?.data ?? {};
  if (
    olderRecord &&
    newerRecord &&
    oldData.appId === newData.appId &&
    deepEqual(oldData.state, newData.state)
  ) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }

  const changes = [];
  const stateMeta = { truncated: false };

  const formatApp = (appId) => {
    if (!appId) return "—";
    return TOOL_MAP.get(appId)?.name ?? String(appId);
  };

  if (!olderRecord || !newerRecord || oldData.appId !== newData.appId) {
    changes.push({
      label: "App",
      before: olderRecord ? formatApp(oldData.appId) : "—",
      after: newerRecord ? formatApp(newData.appId) : "—",
    });
  }

  diffExperimentState(oldData.state, newData.state, "", changes, stateMeta, 0);

  if (changes.length === 0) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }
  const badge =
    olderRecord && newerRecord
      ? `${changes.length} ${changes.length === 1 ? "field" : "fields"} changed`
      : null;
  return {
    contentDiff: { kind: "fields", changes, truncated: stateMeta.truncated },
    badges: badge ? [badge] : [],
  };
}

function diffFunctionContent(olderRecord, newerRecord) {
  const oldData = olderRecord?.data ?? {};
  const newData = newerRecord?.data ?? {};
  const oldExprs = Array.isArray(oldData.expressions) ? oldData.expressions.map(String) : [];
  const newExprs = Array.isArray(newData.expressions) ? newData.expressions.map(String) : [];
  const oldPoints = Array.isArray(oldData.points) ? oldData.points : [];
  const newPoints = Array.isArray(newData.points) ? newData.points : [];

  const fields = [];
  if (!olderRecord || !newerRecord || oldData.mode !== newData.mode) {
    fields.push({
      label: "Mode",
      before: olderRecord ? String(oldData.mode ?? "2d").toUpperCase() : "—",
      after: newerRecord ? String(newData.mode ?? "2d").toUpperCase() : "—",
    });
  }
  if (!olderRecord || !newerRecord || !deepEqual(oldData.ranges, newData.ranges)) {
    fields.push({
      label: "Window",
      before: olderRecord ? formatRanges(oldData.ranges) : "—",
      after: newerRecord ? formatRanges(newData.ranges) : "—",
    });
  }
  if (!deepEqual(oldPoints, newPoints) && (oldPoints.length > 0 || newPoints.length > 0)) {
    fields.push({
      label: "Points",
      before: olderRecord ? formatPoints(oldPoints) : "—",
      after: newerRecord ? formatPoints(newPoints) : "—",
    });
  }

  const lines = diffLinesBounded(oldExprs, newExprs);
  const exprChanged = lines.added > 0 || lines.removed > 0;

  if (olderRecord && newerRecord && fields.length === 0 && !exprChanged) {
    return { contentDiff: { kind: "none" }, badges: [] };
  }

  const badges = [];
  if (olderRecord && newerRecord) {
    if (fields.length > 0) badges.push("Plot settings");
    const exprBadge = formatLineBadge(lines.added, lines.removed, "expression", "expressions");
    if (exprBadge) badges.push(exprBadge);
  }

  return {
    contentDiff: { kind: "mixed", fields, lines },
    badges,
  };
}

function diffRecordsByType(olderRecord, newerRecord) {
  const olderKind = getRecordKind(olderRecord);
  const newerKind = getRecordKind(newerRecord);

  if (olderKind === "folder" && newerKind === "folder") {
    return { contentDiff: { kind: "none" }, badges: [] };
  }

  const targetType = newerRecord ? newerKind : olderKind;
  if (olderRecord && newerRecord && olderKind !== newerKind) {
    return {
      contentDiff: {
        kind: "fields",
        changes: [{ label: "Record type", before: olderKind, after: newerKind }],
        truncated: false,
      },
      badges: [],
    };
  }

  switch (targetType) {
    case "note":
      return diffNoteContent(olderRecord, newerRecord);
    case "matrix":
      return diffMatrixContent(olderRecord, newerRecord);
    case "table":
      return diffTableContent(olderRecord, newerRecord);
    case "image":
      return diffImageContent(olderRecord, newerRecord);
    case "experiment":
      return diffExperimentContent(olderRecord, newerRecord);
    case "function":
      return diffFunctionContent(olderRecord, newerRecord);
    default:
      return { contentDiff: { kind: "none" }, badges: [] };
  }
}

/**
 * Compare two normalized Drive revision snapshots (either may be null for rev-1 Created).
 * @param {object|null} olderEntry
 * @param {object|null} newerEntry
 * @param {{folderLabels?: Map<string, string>|Record<string, string>|null}} [options]
 * @returns {{hasChanges: boolean, summary: string, badges: string[], metaChanges: Array<{field: string, before: unknown, after: unknown}>, contentDiff: object}}
 */
export function diffRevisions(olderEntry, newerEntry, { folderLabels = null } = {}) {
  if (!olderEntry && !newerEntry) {
    return {
      hasChanges: false,
      summary: "No changes",
      badges: ["No changes"],
      metaChanges: [],
      contentDiff: { kind: "none" },
    };
  }

  const olderRecord = olderEntry ? (olderEntry.record ?? null) : null;
  const newerRecord = newerEntry ? (newerEntry.record ?? null) : null;

  if (isForbiddenOrUnsupportedRecord(olderRecord) || isForbiddenOrUnsupportedRecord(newerRecord)) {
    return {
      hasChanges: false,
      summary: "Unsupported record",
      badges: ["Unsupported record"],
      metaChanges: [],
      contentDiff: { kind: "none" },
    };
  }

  if (!olderEntry && newerEntry) {
    const { contentDiff } = diffRecordsByType(null, newerRecord);
    const badges = ["Created"];
    return {
      hasChanges: true,
      summary: badges.join(" · "),
      badges,
      metaChanges: [],
      contentDiff,
    };
  }

  if (olderEntry && !newerEntry) {
    const { contentDiff } = diffRecordsByType(olderRecord, null);
    const badges = ["Removed"];
    return {
      hasChanges: true,
      summary: badges.join(" · "),
      badges,
      metaChanges: [],
      contentDiff,
    };
  }

  const metaChanges = [];
  const badges = [];

  const olderName = String(olderEntry.name ?? "");
  const newerName = String(newerEntry.name ?? "");
  if (olderName !== newerName) {
    metaChanges.push({ field: "name", before: olderName, after: newerName });
    badges.push("Renamed");
  }

  const olderParentId = olderEntry.parentId ?? null;
  const newerParentId = newerEntry.parentId ?? null;
  if (olderParentId !== newerParentId) {
    metaChanges.push({
      field: "location",
      before: formatLocation(olderParentId, folderLabels),
      after: formatLocation(newerParentId, folderLabels),
    });
    badges.push("Moved");
  }

  const olderTrashed = Boolean(olderEntry.trashed);
  const newerTrashed = Boolean(newerEntry.trashed);
  if (olderTrashed !== newerTrashed) {
    metaChanges.push({ field: "trashed", before: olderTrashed, after: newerTrashed });
    badges.push(newerTrashed ? "Trashed" : "Restored from Trash");
  }

  const olderKind = getRecordKind(olderRecord);
  const newerKind = getRecordKind(newerRecord);
  if (olderKind !== newerKind) {
    metaChanges.push({ field: "type", before: olderKind, after: newerKind });
    badges.push("Type changed");
  }

  const { contentDiff, badges: contentBadges } = diffRecordsByType(olderRecord, newerRecord);
  for (const badge of contentBadges) {
    if (!badges.includes(badge)) badges.push(badge);
  }

  const hasChanges = metaChanges.length > 0 || contentDiff.kind !== "none";
  if (!hasChanges) {
    return {
      hasChanges: false,
      summary: "No changes",
      badges: ["No changes"],
      metaChanges: [],
      contentDiff: { kind: "none" },
    };
  }

  return {
    hasChanges: true,
    summary: badges.join(" · "),
    badges,
    metaChanges,
    contentDiff,
  };
}
