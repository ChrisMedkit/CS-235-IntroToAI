import { normalizeTypedRecord } from "../../core/security/drive-import.js";

export function defaultFormValues(type) {
  if (type === "matrix") {
    return { type, text: "1 0\n0 1", op: "rref" };
  }
  if (type === "function") {
    return {
      type,
      expressionsText: "sin(x)",
      mode: "2d",
      xMin: "-10",
      xMax: "10",
      yMin: "-10",
      yMax: "10",
      pointsText: "",
    };
  }
  return { type: "note", text: "" };
}

export function formValuesFromRecord(record) {
  if (record.type === "matrix") {
    return {
      type: "matrix",
      text: String(record.data?.text ?? ""),
      op: String(record.data?.op ?? "rref"),
    };
  }
  if (record.type === "function") {
    const ranges = Array.isArray(record.data?.ranges) ? record.data.ranges : [-10, 10, -10, 10];
    return {
      type: "function",
      expressionsText: Array.isArray(record.data?.expressions)
        ? record.data.expressions.join("\n")
        : "",
      mode: record.data?.mode === "3d" ? "3d" : "2d",
      xMin: String(ranges[0] ?? -10),
      xMax: String(ranges[1] ?? 10),
      yMin: String(ranges[2] ?? -10),
      yMax: String(ranges[3] ?? 10),
      pointsText: Array.isArray(record.data?.points) ? JSON.stringify(record.data.points) : "",
    };
  }
  return { type: "note", text: String(record.data?.text ?? "") };
}

export function buildRecordFromValues(values) {
  if (values.type === "matrix") {
    return normalizeTypedRecord({
      version: 1,
      type: "matrix",
      data: { text: String(values.text ?? ""), op: String(values.op || "rref") },
    });
  }
  if (values.type === "function") {
    const expressions = String(values.expressionsText ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const ranges = [values.xMin, values.xMax, values.yMin, values.yMax].map((n) => Number(n));
    if (ranges.some((n) => !Number.isFinite(n))) {
      throw new Error("All four plot range bounds must be valid numbers.");
    }
    const data = {
      expressions,
      mode: values.mode === "3d" ? "3d" : "2d",
      ranges,
    };
    const rawPoints = String(values.pointsText ?? "").trim();
    if (rawPoints) {
      let parsedPoints;
      try {
        parsedPoints = JSON.parse(rawPoints);
      } catch {
        throw new Error("Points must be valid JSON like [[0, 1], [2, 3]].");
      }
      data.points = parsedPoints;
    }
    return normalizeTypedRecord({ version: 1, type: "function", data });
  }
  return normalizeTypedRecord({
    version: 1,
    type: "note",
    data: { text: String(values.text ?? "") },
  });
}
