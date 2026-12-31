import { ALLOWED_TYPES, FORBIDDEN_TYPES, SOCIAL_APP_IDS, normalizeTypedRecord } from "../../core/security/drive-import.js";
import { destinations } from "../../shared/contracts/records.js";

import { TOOLS } from "../../shared/contracts/tools.js";

export const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));

/** Safe wrapper around ../../shared/contracts/records.js destinations(record), blocking social/journal apps. */
export function safeDestinations(record) {
  if (!record || FORBIDDEN_TYPES.has(record.type) || !ALLOWED_TYPES.has(record.type)) return [];
  try {
    const ids = destinations(record);
    if (!Array.isArray(ids)) return [];
    return [
      ...new Set(ids.filter((id) => typeof id === "string" && id && !SOCIAL_APP_IDS.has(id))),
    ];
  } catch {
    return [];
  }
}

export function isRecordValid(record) {
  if (!record) return false;
  try {
    normalizeTypedRecord(record);
    return true;
  } catch {
    return false;
  }
}

export function formatRecordPreview(record) {
  if (!record) return "Folder container";
  if (FORBIDDEN_TYPES.has(record.type) || !ALLOWED_TYPES.has(record.type)) {
    return "Unsupported record type.";
  }
  if (!isRecordValid(record)) {
    return "Record failed validation.";
  }
  const data = record.data || {};
  if (record.type === "matrix") {
    return `Operation: ${data.op ?? "—"}\n\n${data.text ?? ""}`;
  }
  if (record.type === "function") {
    const exprs = Array.isArray(data.expressions)
      ? data.expressions.map((e, i) => `f${i + 1}: ${e}`).join("\n")
      : "";
    const ranges = Array.isArray(data.ranges)
      ? `x: [${data.ranges[0]}, ${data.ranges[1]}], y: [${data.ranges[2]}, ${data.ranges[3]}]`
      : "—";
    const pts = Array.isArray(data.points) ? `\nPoints: ${data.points.length} coordinate pairs` : "";
    return `Mode: ${String(data.mode || "2d").toUpperCase()}\nWindow: ${ranges}${pts}\n\n${exprs}`;
  }
  if (record.type === "table") {
    const cols = Array.isArray(data.columns) ? data.columns.join(" | ") : "";
    const rowCount = Array.isArray(data.rows) ? data.rows.length : 0;
    const sample = Array.isArray(data.rows)
      ? data.rows
          .slice(0, 5)
          .map((row) => (Array.isArray(row) ? row.join(" | ") : ""))
          .join("\n")
      : "";
    return `Rows: ${rowCount}${cols ? `\nColumns: ${cols}` : ""}${sample ? `\n\n${sample}` : ""}`;
  }
  if (record.type === "image") {
    const mimeMatch =
      typeof data.src === "string" ? data.src.match(/^data:(image\/[a-z0-9+.-]+);base64,/i) : null;
    const mime = mimeMatch ? mimeMatch[1].toLowerCase() : "image";
    return `Image (${mime})`;
  }
  if (record.type === "experiment") {
    const appName = TOOL_MAP.get(data.appId)?.name ?? data.appId ?? "Unknown app";
    const labLine = typeof data.state?.labId === "string" ? `\nLab: ${data.state.labId}` : "";
    const stateJson = JSON.stringify(data.state ?? {}, null, 2);
    const previewState = stateJson.length > 1500 ? `${stateJson.slice(0, 1497)}...` : stateJson;
    return `App: ${appName}${labLine}\n\n${previewState}`;
  }
  if (record.type === "note") {
    return String(data.text ?? "");
  }
  return JSON.stringify(record, null, 2);
}

export function normalizeHistoryEntry(entry, index, fallbackItem) {
  const snapshot = entry?.snapshot ?? entry?.item ?? entry;
  const revision = entry?.revision ?? entry?.rev ?? snapshot?.revision ?? index + 1;
  const name = entry?.name ?? snapshot?.name ?? fallbackItem.name;
  const record =
    entry?.record !== undefined
      ? entry.record
      : snapshot?.record !== undefined
        ? snapshot.record
        : undefined;
  const parentId =
    entry?.parentId !== undefined
      ? entry.parentId
      : snapshot?.parentId !== undefined
        ? snapshot.parentId
        : undefined;
  const trashed = Boolean(entry?.trashed ?? snapshot?.trashed ?? false);
  const updatedAt =
    entry?.updatedAt ?? entry?.savedAt ?? entry?.timestamp ?? entry?.createdAt ?? entry?.at ?? null;
  return { revision, name, record, parentId, trashed, updatedAt };
}
