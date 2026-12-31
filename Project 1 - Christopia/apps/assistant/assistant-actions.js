// Safe user-confirmed assistant actions panel (Release E).
// No model-driven actions, no journal reads, revalidates selection/access/revision at confirmation.

import { get as getDriveItem, create as createDriveItem } from "../../core/storage/drive-store.js";
import { exampleGraph, compareRuns, previewGraphCopy } from "./assistant-graphs.js";
import { validateCSRecord, writeCS } from "../computer-science/cs-documents.js";
import { validateRecord } from "../../shared/contracts/records.js";

const HEURISTICS = new Set(["manhattan", "euclidean", "zero"]);
const GRAPH_EMBED_URL = "cs/graphs.html?embedded=1";

function isDeniedOrRevoked(item) {
  if (!item || typeof item !== "object") return true;
  if (item.denied === true || item.revoked === true) return true;
  if (item.access === "denied" || item.access === "revoked") return true;
  if (item.permissions && typeof item.permissions === "object") {
    if (item.permissions.read === false || item.permissions.ai === false) return true;
  }
  return false;
}

function normalizeSelectedIds(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((id) => typeof id === "string" && id.trim().length > 0);
}

function formatTracePreview(points, limit = 6) {
  if (!Array.isArray(points) || points.length === 0) return "none";
  const coords = points.slice(0, limit).map(([r, c]) => `(${r},${c})`);
  if (points.length > limit) {
    const last = points[points.length - 1];
    coords.push("…", `(${last[0]},${last[1]})`);
  }
  return coords.join(" -> ");
}

function defaultNoteTitle() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `Assistant Note ${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
}

async function hasTrashedOrDeniedAncestor(item) {
  const seen = new Set([item.id]);
  let parentId = item.parentId;
  while (typeof parentId === "string" && parentId.length > 0) {
    if (seen.has(parentId)) break;
    seen.add(parentId);
    const parent = await getDriveItem(parentId);
    if (!parent || parent.trashed || isDeniedOrRevoked(parent)) {
      return true;
    }
    parentId = parent.parentId;
  }
  return false;
}

/**
 * Initialize the Assistant Actions panel inside `root`.
 * @param {{
 *   root: HTMLElement,
 *   notify?: (message: string) => void,
 *   getSelectedIds?: () => string[],
 *   getLastAnswer?: () => string
 * }} options
 * @returns {{ destroy: () => void }}
 */
export function initAssistantActions(options) {
  if (!options || typeof options !== "object" || !options.root) {
    throw new TypeError("initAssistantActions requires { root }.");
  }
  const { root } = options;
  if (typeof root.appendChild !== "function" || typeof root.replaceChildren !== "function") {
    throw new TypeError("initAssistantActions requires a valid DOM root element.");
  }

  const notify = typeof options.notify === "function" ? options.notify : () => {};
  const getSelectedIds =
    typeof options.getSelectedIds === "function" ? options.getSelectedIds : () => [];
  const getLastAnswer =
    typeof options.getLastAnswer === "function" ? options.getLastAnswer : () => "";

  const doc = root.ownerDocument || document;
  let destroyed = false;
  let pendingAction = null;
  let activeFrame = null;
  let activeFrameCleanup = null;
  const listeners = [];

  function on(target, type, handler) {
    target.addEventListener(type, handler);
    listeners.push([target, type, handler]);
  }

  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Build responsive glass-blue Win98 panel DOM.
  const panel = el("section", "window aa-panel");
  panel.setAttribute("aria-label", "Assistant Actions");

  const titleBar = el("div", "title-bar");
  const titleText = el("h2", "title-bar-text", "Assistant Actions");
  titleBar.appendChild(titleText);

  const body = el("div", "window-body aa-body");

  const statusBar = el("p", "aa-status");
  statusBar.setAttribute("role", "status");
  statusBar.setAttribute("aria-live", "polite");
  statusBar.textContent = "Ready. Actions require your explicit preview and confirmation.";

  // --- Graph comparison & heuristic copy section ---
  const graphGroup = el("fieldset", "aa-section");
  const graphLegend = el("legend", "", "Graphs: Dijkstra vs A*");

  const graphControls = el("div", "aa-controls");

  const sourceLabel = el("label", "aa-field");
  sourceLabel.appendChild(el("span", "aa-label", "Graph source"));
  const sourceSelect = el("select", "aa-select");
  sourceSelect.dataset.role = "source-select";
  const optExample = el("option", "", "Example graph");
  optExample.value = "example";
  const optDrive = el("option", "", "Selected Drive graph");
  optDrive.value = "drive";
  sourceSelect.append(optExample, optDrive);
  sourceLabel.appendChild(sourceSelect);

  const heuristicLabel = el("label", "aa-field");
  heuristicLabel.appendChild(el("span", "aa-label", "A* heuristic copy"));
  const heuristicSelect = el("select", "aa-select");
  heuristicSelect.dataset.role = "heuristic-select";
  for (const [val, label] of [
    ["manhattan", "Manhattan"],
    ["euclidean", "Euclidean"],
    ["zero", "Zero (Dijkstra-like)"],
  ]) {
    const opt = el("option", "", label);
    opt.value = val;
    heuristicSelect.appendChild(opt);
  }
  heuristicLabel.appendChild(heuristicSelect);

  const graphButtons = el("div", "aa-button-row");
  const compareBtn = el("button", "button aa-btn", "Compare Dijkstra / A*");
  compareBtn.type = "button";
  compareBtn.dataset.action = "compare";

  const previewGraphBtn = el("button", "button aa-btn", "Preview heuristic copy");
  previewGraphBtn.type = "button";
  previewGraphBtn.dataset.action = "preview-graph";

  graphButtons.append(compareBtn, previewGraphBtn);
  graphControls.append(sourceLabel, heuristicLabel, graphButtons);

  const compareOutput = el("div", "aa-compare-output");
  compareOutput.dataset.role = "compare-output";
  compareOutput.hidden = true;

  graphGroup.append(graphLegend, graphControls, compareOutput);

  // --- Save assistant answer as Drive note section ---
  const noteGroup = el("fieldset", "aa-section");
  const noteLegend = el("legend", "", "Save Answer as Local Drive Note");
  const noteControls = el("div", "aa-controls");

  const titleLabel = el("label", "aa-field aa-field-grow");
  titleLabel.appendChild(el("span", "aa-label", "Note title"));
  const noteTitleInput = el("input", "aa-input");
  noteTitleInput.type = "text";
  noteTitleInput.placeholder = "Leave blank for timestamped title";
  noteTitleInput.dataset.role = "note-title";
  titleLabel.appendChild(noteTitleInput);

  const previewNoteBtn = el("button", "button aa-btn", "Preview save note");
  previewNoteBtn.type = "button";
  previewNoteBtn.dataset.action = "preview-note";

  noteControls.append(titleLabel, previewNoteBtn);
  noteGroup.append(noteLegend, noteControls);

  // --- Preview & confirmation box ---
  const previewBox = el("div", "aa-preview-box");
  previewBox.dataset.role = "preview-box";
  previewBox.hidden = true;

  // --- Embedded interactive graphs iframe container ---
  const iframePanel = el("div", "aa-iframe-panel");
  iframePanel.dataset.role = "iframe-panel";
  iframePanel.hidden = true;

  body.append(statusBar, graphGroup, noteGroup, previewBox, iframePanel);
  panel.append(titleBar, body);
  root.replaceChildren(panel);

  function setStatus(message, isError = false) {
    if (destroyed) return;
    statusBar.textContent = message;
    if (isError) statusBar.classList.add("is-error");
    else statusBar.classList.remove("is-error");
    notify(message);
  }

  function clearPreview(reasonMessage = null) {
    pendingAction = null;
    previewBox.replaceChildren();
    previewBox.hidden = true;
    if (reasonMessage) setStatus(reasonMessage, false);
  }

  function closeIframe() {
    if (activeFrameCleanup) {
      activeFrameCleanup();
      activeFrameCleanup = null;
    }
    try {
      activeFrame?.contentWindow?.christopiaClose?.();
    } catch {
      /* ignore cross-origin or unloading frame cleanup errors */
    }
    activeFrame = null;
    iframePanel.replaceChildren();
    iframePanel.hidden = true;
  }

  async function resolveSelectedDriveGraph() {
    const ids = normalizeSelectedIds(getSelectedIds());
    if (ids.length === 0) {
      throw new Error("No Drive item selected. Select a Drive graph or choose Example graph.");
    }
    if (ids.length > 1) {
      throw new Error("Select a single Drive graph item.");
    }
    const itemId = ids[0];
    const item = await getDriveItem(itemId);
    if (!item) {
      throw new Error("Selected Drive item was not found.");
    }
    if (isDeniedOrRevoked(item) || item.trashed || (await hasTrashedOrDeniedAncestor(item))) {
      throw new Error("Selected Drive item is trashed, denied, or revoked.");
    }
    if (item.record === null) {
      throw new Error("Selected Drive item is a folder, not a graph.");
    }
    if (item.record?.type === "journal") {
      throw new Error("Journal records are private and cannot be read by assistant actions.");
    }
    if (item.record?.type !== "experiment" || item.record?.data?.appId !== "graphs") {
      throw new Error("Selected Drive item is not a Graphs experiment.");
    }
    const validatedRecord = validateCSRecord("graphs", item.record);
    return { item, record: validatedRecord };
  }

  async function resolveGraphSource() {
    const mode = sourceSelect.value === "drive" ? "drive" : "example";
    if (mode === "example") {
      return {
        sourceMode: "example",
        item: null,
        label: "Example graph",
        record: exampleGraph(),
      };
    }
    const { item, record } = await resolveSelectedDriveGraph();
    return {
      sourceMode: "drive",
      item,
      label: `Drive: ${item.name} (rev ${item.revision})`,
      record,
    };
  }

  function renderCompareResult(sourceLabel, record, result) {
    compareOutput.replaceChildren();
    const header = el("p", "aa-compare-summary", `${sourceLabel}: ${result.summary}`);
    const list = el("ul", "aa-trace-list");

    const dItem = el(
      "li",
      "aa-trace-item",
      `Dijkstra — visited ${result.dijkstra.visited.length} cells (${formatTracePreview(result.dijkstra.visited)}), path ${result.dijkstra.path.length ? `${result.dijkstra.path.length - 1} moves, cost ${result.dijkstra.cost}` : "unreachable"} (${formatTracePreview(result.dijkstra.path)})`,
    );

    const h = record.data.state.heuristic;
    const aItem = el(
      "li",
      "aa-trace-item",
      `A* (${h}) — visited ${result.astar.visited.length} cells (${formatTracePreview(result.astar.visited)}), path ${result.astar.path.length ? `${result.astar.path.length - 1} moves, cost ${result.astar.cost}` : "unreachable"} (${formatTracePreview(result.astar.path)})`,
    );

    list.append(dItem, aItem);
    compareOutput.append(header, list);
    compareOutput.hidden = false;
  }

  function renderPreviewBox({ heading, details, bodyText, confirmLabel }) {
    previewBox.replaceChildren();
    const title = el("h3", "aa-preview-title", heading);
    const meta = el("p", "aa-preview-meta", details);
    previewBox.append(title, meta);

    if (bodyText !== undefined) {
      const pre = el("pre", "aa-preview-text", bodyText);
      previewBox.appendChild(pre);
    }

    const actions = el("div", "aa-button-row");
    const confirmBtn = el("button", "button primary aa-btn", confirmLabel);
    confirmBtn.type = "button";
    confirmBtn.dataset.action = "confirm-preview";

    const cancelBtn = el("button", "button aa-btn", "Cancel");
    cancelBtn.type = "button";
    cancelBtn.dataset.action = "cancel-preview";

    actions.append(confirmBtn, cancelBtn);
    previewBox.appendChild(actions);
    previewBox.hidden = false;
  }

  async function handleCompare() {
    try {
      const resolved = await resolveGraphSource();
      if (destroyed) return;
      const result = compareRuns(resolved.record);
      renderCompareResult(resolved.label, resolved.record, result);
      setStatus(result.summary);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  async function handlePreviewGraph() {
    try {
      const heuristic = heuristicSelect.value;
      if (!HEURISTICS.has(heuristic)) {
        throw new RangeError(`Unsupported heuristic: ${heuristic}`);
      }
      const resolved = await resolveGraphSource();
      if (destroyed) return;

      const preview = previewGraphCopy(resolved.record, heuristic);
      const copyComparison = compareRuns(preview.record);

      pendingAction = {
        kind: "open-graph",
        sourceMode: resolved.sourceMode,
        sourceId: resolved.item ? resolved.item.id : null,
        sourceName: resolved.item ? resolved.item.name : "Example graph",
        sourceRevision: resolved.item ? resolved.item.revision : null,
        selectedIdsSnapshot: normalizeSelectedIds(getSelectedIds()),
        heuristic,
        copyRecord: preview.record,
        summary: preview.summary,
      };

      renderPreviewBox({
        heading: "Preview: Open Independent Graph Copy",
        details: `${preview.summary} Source: ${resolved.label} (original preserved).`,
        bodyText: copyComparison.summary,
        confirmLabel: "Confirm & Open Interactive Graph",
      });
      setStatus(preview.summary);
    } catch (err) {
      clearPreview();
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  function handlePreviewNote() {
    try {
      const answer = String(getLastAnswer() ?? "");
      if (!answer.trim()) {
        throw new Error("No assistant answer available to preview.");
      }
      const title = noteTitleInput.value.trim() || defaultNoteTitle();
      if (title.includes("/") || title.includes("\\")) {
        throw new Error("Note title cannot contain / or \\.");
      }

      const record = validateRecord({
        version: 1,
        type: "note",
        data: { text: answer },
      });

      pendingAction = {
        kind: "save-note",
        title,
        answerText: answer,
        record,
      };

      renderPreviewBox({
        heading: "Preview: Save Local Drive Note",
        details: `Title: "${title}" (${answer.length} chars). Not saved yet.`,
        bodyText: answer,
        confirmLabel: "Confirm & Save Note",
      });
      setStatus(`Preview ready to save note "${title}".`);
    } catch (err) {
      clearPreview();
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  function openInteractiveGraphFrame(copyRecord, heuristic) {
    closeIframe();

    const header = el("div", "aa-iframe-header");
    const caption = el(
      "span",
      "aa-iframe-caption",
      `Interactive Copy (A* · ${heuristic}) — Original preserved`,
    );
    const closeBtn = el("button", "button aa-btn", "Close graph");
    closeBtn.type = "button";
    closeBtn.dataset.action = "close-frame";
    header.append(caption, closeBtn);

    const iframe = el("iframe", "aa-graph-frame");
    iframe.title = `Interactive Graphs Copy (${heuristic})`;
    iframe.allow = "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'";
    activeFrame = iframe;

    const onLoad = async () => {
      if (destroyed || activeFrame !== iframe) return;
      if (iframe.contentDocument?.location?.href === "about:blank") return;
      iframe.removeEventListener("load", onLoad);
      iframe.removeEventListener("error", onError);
      try {
        await writeCS("graphs", iframe.contentDocument, copyRecord);
        if (destroyed || activeFrame !== iframe) return;
        setStatus(`Opened interactive graph copy (A* · ${heuristic}). Original preserved.`);
      } catch (err) {
        if (destroyed || activeFrame !== iframe) return;
        setStatus(
          `Failed to load graph copy into iframe: ${err instanceof Error ? err.message : String(err)}`,
          true,
        );
      }
    };

    const onError = () => {
      if (destroyed || activeFrame !== iframe) return;
      iframe.removeEventListener("load", onLoad);
      iframe.removeEventListener("error", onError);
      setStatus("Failed to load interactive graphs frame.", true);
    };

    iframe.addEventListener("load", onLoad);
    iframe.addEventListener("error", onError);
    activeFrameCleanup = () => {
      iframe.removeEventListener("load", onLoad);
      iframe.removeEventListener("error", onError);
    };

    iframe.src = GRAPH_EMBED_URL;
    iframePanel.append(header, iframe);
    iframePanel.hidden = false;
  }

  async function confirmOpenGraph(action) {
    if (sourceSelect.value !== action.sourceMode || heuristicSelect.value !== action.heuristic) {
      clearPreview();
      setStatus("Graph options changed since preview. Please preview again.", true);
      return;
    }

    if (action.sourceMode === "drive") {
      const currentIds = normalizeSelectedIds(getSelectedIds());
      if (currentIds.length !== 1 || currentIds[0] !== action.sourceId) {
        clearPreview();
        setStatus("Drive selection changed since preview. Please preview again.", true);
        return;
      }

      const fresh = await resolveSelectedDriveGraph();
      if (destroyed) return;

      if (fresh.item.revision !== action.sourceRevision) {
        clearPreview();
        setStatus(
          `Graph "${fresh.item.name}" changed since preview (rev ${action.sourceRevision} -> ${fresh.item.revision}). Please preview again.`,
          true,
        );
        return;
      }
    }

    const validatedCopy = validateCSRecord("graphs", action.copyRecord);
    clearPreview();
    openInteractiveGraphFrame(validatedCopy, action.heuristic);
  }

  async function confirmSaveNote(action) {
    const currentAnswer = String(getLastAnswer() ?? "");
    if (currentAnswer !== action.answerText) {
      clearPreview();
      setStatus("Assistant answer changed since preview. Please preview again.", true);
      return;
    }

    const typedTitle = noteTitleInput.value.trim();
    if (typedTitle && typedTitle !== action.title) {
      clearPreview();
      setStatus("Note title changed since preview. Please preview again.", true);
      return;
    }

    const validated = validateRecord(action.record);
    const saved = await createDriveItem({
      name: action.title,
      parentId: null,
      record: validated,
    });
    if (destroyed) return;

    clearPreview();
    setStatus(`Saved local Drive note "${saved.name}" (rev ${saved.revision}).`);
  }

  async function handleConfirm() {
    if (!pendingAction) return;
    const action = pendingAction;
    try {
      if (action.kind === "open-graph") {
        await confirmOpenGraph(action);
      } else if (action.kind === "save-note") {
        await confirmSaveNote(action);
      }
    } catch (err) {
      clearPreview();
      setStatus(err instanceof Error ? err.message : String(err), true);
    }
  }

  function handlePanelClick(event) {
    if (destroyed) return;
    const btn = event.target?.closest?.("button[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === "compare") {
      void handleCompare();
    } else if (action === "preview-graph") {
      void handlePreviewGraph();
    } else if (action === "preview-note") {
      handlePreviewNote();
    } else if (action === "confirm-preview") {
      void handleConfirm();
    } else if (action === "cancel-preview") {
      clearPreview("Action cancelled.");
    } else if (action === "close-frame") {
      closeIframe();
      setStatus("Closed interactive graph copy.");
    }
  }

  on(panel, "click", handlePanelClick);
  on(sourceSelect, "change", () => {
    if (pendingAction?.kind === "open-graph") {
      clearPreview("Preview cleared because graph source changed.");
    }
  });
  on(heuristicSelect, "change", () => {
    if (pendingAction?.kind === "open-graph") {
      clearPreview("Preview cleared because heuristic changed.");
    }
  });
  on(noteTitleInput, "input", () => {
    if (pendingAction?.kind === "save-note") {
      clearPreview("Preview cleared because note title changed.");
    }
  });

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      pendingAction = null;
      closeIframe();
      for (const [target, type, handler] of listeners) {
        target.removeEventListener(type, handler);
      }
      listeners.length = 0;
      root.replaceChildren();
    },
  };
}
