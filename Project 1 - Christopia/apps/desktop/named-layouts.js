import { el } from "../../shared/components/dom.js";
import { TOOLS } from "../../shared/contracts/tools.js";

export const LAYOUT_KEY = "christopia:layouts:v1";
export const MAX_LAYOUT_IMPORT_BYTES = 128 * 1024;
const MAX_LAYOUTS = 12;
const MAX_JSON_DEPTH = 16;
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const catalog = new Map(TOOLS.map(t => [t.id, t]));
const modes = new Set(["normal", "maximized", "left", "right", "top-left", "top-right", "bottom-left", "bottom-right"]);
const validDesk = n => Number.isInteger(n) && n >= 1 && n <= 4;

function assertSafeJsonValue(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) throw Error("Imported layout JSON is nested too deeply.");
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const entry of value) assertSafeJsonValue(entry, depth + 1);
    return;
  }
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) throw Error(`Imported JSON contains forbidden key "${key}".`);
    assertSafeJsonValue(value[key], depth + 1);
  }
}

export function cleanLayout(raw) {
  if (typeof raw?.name !== "string" || !raw.name.trim() || raw.name.length > 48 ||
      !validDesk(raw.workspace) || !Array.isArray(raw.windows) || !raw.windows.length ||
      raw.windows.length > 32) throw Error("Choose a name and open between 1 and 32 windows.");
  const singles = new Set();
  const windows = raw.windows.map(entry => {
    const tool = catalog.get(entry?.appId);
    if (!tool || singles.has(tool.id) || !validDesk(entry.workspace) || !modes.has(entry.mode))
      throw Error("Invalid window in layout.");
    if (tool.instancePolicy === "single") singles.add(tool.id);
    const item = { appId: tool.id, workspace: entry.workspace, mode: entry.mode, minimized: entry.minimized === true };
    if (entry.pinned === true) item.pinned = true;
    if (entry.rect) {
      const { left, top, width, height } = entry.rect;
      if (![left, top, width, height].every(v => Number.isFinite(v) && v >= 0 && v <= 100000))
        throw Error("Invalid layout dimensions.");
      item.rect = { left, top, width, height, moved: entry.rect.moved === true, resized: entry.rect.resized === true };
    }
    return item;
  });
  const active = Number.isInteger(raw.active) && windows[raw.active]?.workspace === raw.workspace ? raw.active : -1;
  return { name: raw.name.trim(), workspace: raw.workspace, windows, active };
}

export function exportLayoutsPayload(layouts) {
  if (!Array.isArray(layouts)) throw Error("Invalid layout library.");
  return { version: 1, layouts: layouts.map(cleanLayout) };
}

export function parseImportedLayouts(jsonText, existingLayouts = []) {
  if (typeof jsonText !== "string") throw Error("Layout import must be a JSON string.");
  const bytes = new TextEncoder().encode(jsonText).byteLength;
  if (bytes > MAX_LAYOUT_IMPORT_BYTES) {
    throw Error(`Layout file exceeds the ${Math.round(MAX_LAYOUT_IMPORT_BYTES / 1024)} KiB limit.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw Error("Invalid JSON layout file.");
  }
  assertSafeJsonValue(parsed, 0);

  let rawList;
  if (Array.isArray(parsed)) {
    rawList = parsed;
  } else if (parsed && typeof parsed === "object") {
    if (parsed.version !== 1 || !Array.isArray(parsed.layouts)) {
      throw Error("Unsupported layout file format or version.");
    }
    rawList = parsed.layouts;
  } else {
    throw Error("Layout file must contain a layout list.");
  }

  if (rawList.length < 1 || rawList.length > MAX_LAYOUTS) {
    throw Error(`Import file must contain between 1 and ${MAX_LAYOUTS} layouts.`);
  }

  const incoming = rawList.map(cleanLayout);
  const dedupedIncoming = [];
  const incomingIndex = new Map();
  for (const layout of incoming) {
    const key = layout.name.toLowerCase();
    if (incomingIndex.has(key)) {
      dedupedIncoming[incomingIndex.get(key)] = layout;
    } else {
      incomingIndex.set(key, dedupedIncoming.length);
      dedupedIncoming.push(layout);
    }
  }

  const merged = Array.isArray(existingLayouts) ? existingLayouts.map(cleanLayout) : [];
  const existingIndex = new Map(merged.map((layout, idx) => [layout.name.toLowerCase(), idx]));
  let replacedCount = 0;
  for (const layout of dedupedIncoming) {
    const key = layout.name.toLowerCase();
    if (existingIndex.has(key)) {
      merged[existingIndex.get(key)] = layout;
      replacedCount += 1;
    } else {
      existingIndex.set(key, merged.length);
      merged.push(layout);
    }
  }

  if (merged.length > MAX_LAYOUTS) {
    throw Error(`Import would exceed the ${MAX_LAYOUTS}-layout limit. Delete a layout first.`);
  }

  return { merged, importedCount: dedupedIncoming.length, replacedCount };
}

export async function applyLayout(shell, raw) {
  const layout = cleanLayout(raw);
  const available = shell.apps();
  const targets = layout.windows.map(({ appId, workspace }) => {
    const index = available.findIndex(w => w.dataset.appId === appId);
    return index >= 0 ? available.splice(index, 1)[0] : shell.open(appId, { workspace });
  });
  let skipped = 0;
  for (const [i, win] of targets.entries()) {
    if (!win || !(await shell.placeWindow(win, layout.windows[i]))) skipped++;
  }
  shell.switchWorkspace(layout.workspace);
  const active = targets[layout.active];
  if (active && !active.hidden) shell.focus(active);
  return skipped;
}

export function showLayouts(shell) {
  const returnFocus = document.activeElement;
  let applied = false;
  const dialog = el("dialog", { className: "window named-layouts" });
  dialog.setAttribute("aria-label", "Workspace layouts");
  const close = el("button", { type: "button", textContent: "Close" });
  close.onclick = () => dialog.close();
  const name = el("input", { type: "text", required: true, maxLength: 48, placeholder: "e.g. Matrix work" });
  name.setAttribute("aria-label", "Layout name");
  const save = el("button", { textContent: "Save layout" });
  const form = el("form", {}, name, save);
  const exportBtn = el("button", { type: "button", textContent: "Export JSON" });
  const importBtn = el("button", { type: "button", textContent: "Import JSON" });
  const importInput = el("input", {
    type: "file",
    accept: "application/json,.json",
    hidden: true,
    ariaLabel: "Import workspace layouts JSON",
  });
  const ioRow = el("div", { className: "named-layouts-io" }, exportBtn, importBtn, importInput);
  const list = el("div");
  const status = el("p", { role: "status" });
  dialog.append(el("div", { className: "title-bar" }, el("strong", {textContent:"Workspace layouts"}), close),
    el("div", {className:"window-body"},
      el("p", {textContent:"Save window positions across all four desktops on this device. Applying a layout reuses open tools in order and opens missing tools. Other windows stay open. Save your files separately."}),
      form, ioRow, status, list));
  let layouts = [];
  let original;
  function run(action) {
    try { action(); } catch (err) { status.textContent = err.message; }
  }
  function write(next) {
    if (next.length > MAX_LAYOUTS) throw Error("Delete a layout first. You can save up to 12.");
    if (localStorage.getItem(LAYOUT_KEY) !== original) throw Error("Layouts changed. Close and reopen this panel.");
    const json = JSON.stringify(next);
    localStorage.setItem(LAYOUT_KEY, json);
    original = json;
    layouts = next;
    draw();
  }
  exportBtn.onclick = () => run(() => {
    if (!layouts.length) {
      status.textContent = "No saved layouts to export.";
      return;
    }
    const payload = exportLayoutsPayload(layouts);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const downloadLink = el("a", { href: url, download: "christopia-layouts.json" });
    document.body.append(downloadLink);
    downloadLink.click();
    downloadLink.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    status.textContent = `Exported ${layouts.length} layout${layouts.length === 1 ? "" : "s"} to christopia-layouts.json.`;
  });
  importBtn.onclick = () => {
    importInput.value = "";
    importInput.click();
  };
  importInput.onchange = async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_LAYOUT_IMPORT_BYTES) {
        throw Error(`Layout file exceeds the ${Math.round(MAX_LAYOUT_IMPORT_BYTES / 1024)} KiB limit.`);
      }
      const text = await file.text();
      const { merged, importedCount, replacedCount } = parseImportedLayouts(text, layouts);
      write(merged);
      const replacedNote = replacedCount ? ` (${replacedCount} replaced)` : "";
      status.textContent = `Imported ${importedCount} layout${importedCount === 1 ? "" : "s"}${replacedNote}.`;
    } catch (err) {
      status.textContent = err.message;
    } finally {
      importInput.value = "";
    }
  };
  function draw() {
    list.replaceChildren();
    for (const layout of layouts) {
      const apply = el("button", {type:"button", textContent:"Apply"});
      const remove = el("button", {type:"button", textContent:"Delete"});
      const row = el("section", {}, el("strong", {textContent:layout.name}),
        el("small", {textContent:layout.windows.map(w => "D" + w.workspace + " · " + catalog.get(w.appId).name).join(" / ")}),
        apply, remove);
      list.append(row);
      remove.onclick = () => run(() => {
        if (!confirm("Delete layout “" + layout.name + "”?")) return;
        write(layouts.filter(l => l !== layout));
        status.textContent = "Layout deleted.";
        name.focus();
      });
      apply.onclick = async () => {
        form.inert = ioRow.inert = list.inert = true;
        try {
          const missed = await applyLayout(shell, layout);
          if (missed) status.textContent = missed + " windows could not be arranged. Check disabled tools.";
          else {
            applied = true;
            dialog.close();
          }
        } catch (err) { status.textContent = err.message; }
        finally { form.inert = ioRow.inert = list.inert = false; }
      };
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    run(() => {
      const wins = shell.apps();
      const layout = cleanLayout({ name: name.value, workspace: shell.workspace(),
        active: wins.indexOf(shell.active()), windows: wins.map(shell.describeWindow) });
      const others = layouts.filter(l => l.name.toLowerCase() !== layout.name.toLowerCase());
      if (others.length < layouts.length && !confirm("Replace layout “" + layout.name + "”?")) return;
      write([layout, ...others]);
      status.textContent = "Saved “" + layout.name + "”.";
      name.value = "";
    });
  };
  document.body.append(dialog);
  dialog.onclose = () => {
    dialog.remove();
    if (!applied && returnFocus && returnFocus.isConnected !== false) {
      returnFocus.focus?.();
    }
  };
  dialog.showModal();
  name.focus();
  run(() => {
    save.disabled = exportBtn.disabled = importBtn.disabled = true;
    original = localStorage.getItem(LAYOUT_KEY);
    const data = JSON.parse(original ?? "[]");
    if (!Array.isArray(data) || data.length > MAX_LAYOUTS) throw Error("Invalid layout library.");
    layouts = data.map(cleanLayout);
    save.disabled = exportBtn.disabled = importBtn.disabled = false;
    draw();
  });
}
