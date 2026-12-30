import { el } from "../../shared/components/dom.js";

const MATRIX_OPS = [
  { value: "rref", label: "RREF (with steps)" },
  { value: "det", label: "Determinant" },
  { value: "inv", label: "Inverse" },
  { value: "eigs", label: "Eigenvalues" },
  { value: "transpose", label: "Transpose" },
];

export function renderRecordFields(values, onChange) {
  const fields = [];
  if (values.type === "matrix") {
    const textInput = el("textarea", {
      id: "drive-doc-matrix-text",
      rows: 5,
      spellcheck: false,
      value: values.text ?? "",
    });
    textInput.addEventListener("input", () => {
      values.text = textInput.value;
      onChange?.();
    });
    const opSelect = el(
      "select",
      { id: "drive-doc-matrix-op" },
      ...MATRIX_OPS.map((op) =>
        el("option", { value: op.value, textContent: op.label, selected: values.op === op.value }),
      ),
    );
    opSelect.addEventListener("change", () => {
      values.op = opSelect.value;
      onChange?.();
    });
    fields.push(
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-matrix-text", textContent: "Matrix rows" }),
        textInput,
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-matrix-op", textContent: "Operation" }),
        opSelect,
      ),
    );
  } else if (values.type === "function") {
    const exprInput = el("textarea", {
      id: "drive-doc-fn-exprs",
      rows: 3,
      spellcheck: false,
      value: values.expressionsText ?? "",
      placeholder: "One expression per line, e.g. sin(x)",
    });
    exprInput.addEventListener("input", () => {
      values.expressionsText = exprInput.value;
      onChange?.();
    });
    const modeSelect = el(
      "select",
      { id: "drive-doc-fn-mode" },
      el("option", { value: "2d", textContent: "2D: y = f(x)", selected: values.mode !== "3d" }),
      el("option", { value: "3d", textContent: "3D: z = f(x, y)", selected: values.mode === "3d" }),
    );
    modeSelect.addEventListener("change", () => {
      values.mode = modeSelect.value;
      onChange?.();
    });
    const rangeInput = (id, label, key) => {
      const input = el("input", {
        id,
        type: "number",
        step: "any",
        value: values[key] ?? "",
      });
      input.addEventListener("input", () => {
        values[key] = input.value;
        onChange?.();
      });
      return el("div", { className: "drive-field" }, el("label", { htmlFor: id, textContent: label }), input);
    };
    const pointsInput = el("textarea", {
      id: "drive-doc-fn-points",
      rows: 2,
      spellcheck: false,
      value: values.pointsText ?? "",
      placeholder: "Optional JSON points, e.g. [[0,1],[2,4]]",
    });
    pointsInput.addEventListener("input", () => {
      values.pointsText = pointsInput.value;
      onChange?.();
    });
    fields.push(
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-fn-exprs", textContent: "Expressions (one per line)" }),
        exprInput,
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-fn-mode", textContent: "Mode" }),
        modeSelect,
      ),
      el(
        "div",
        { className: "drive-ranges" },
        rangeInput("drive-doc-xmin", "x min", "xMin"),
        rangeInput("drive-doc-xmax", "x max", "xMax"),
        rangeInput("drive-doc-ymin", "y min", "yMin"),
        rangeInput("drive-doc-ymax", "y max", "yMax"),
      ),
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-fn-points", textContent: "Points (optional JSON)" }),
        pointsInput,
      ),
    );
  } else {
    const noteInput = el("textarea", {
      id: "drive-doc-note-text",
      rows: 6,
      value: values.text ?? "",
    });
    noteInput.addEventListener("input", () => {
      values.text = noteInput.value;
      onChange?.();
    });
    fields.push(
      el(
        "div",
        { className: "drive-field" },
        el("label", { htmlFor: "drive-doc-note-text", textContent: "Note text" }),
        noteInput,
      ),
    );
  }
  return fields;
}
