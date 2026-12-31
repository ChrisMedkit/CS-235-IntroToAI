// Typed data exchange (A5), shared-state protection (A7), and Drive integration (A8)
// for non-social desktop app windows. Social tools are strictly excluded.
import {
  getTool,
  isAllowedApp,
  getSameOriginDoc,
  waitForFrameLoad,
  waitForWindowDoc,
} from "../../core/security/frame-access.js";
import { el } from "../../shared/components/dom.js";
import { validateRecord, destinations, convertRecord } from "../../shared/contracts/records.js";

let driveStorePromise = null;
function ensureDriveStore() {
  if (!driveStorePromise) {
    driveStorePromise = import("../../core/storage/drive-store.js").catch((err) => {
      driveStorePromise = null;
      throw err;
    });
  }
  return driveStorePromise;
}
const driveGet = (...args) => ensureDriveStore().then((m) => m.get(...args));
const driveCreate = (...args) => ensureDriveStore().then((m) => m.create(...args));
const driveUpdate = (...args) => ensureDriveStore().then((m) => m.update(...args));

let mathDocsMod = null;
let mathDocsPromise = null;
let csDocsMod = null;
let csDocsPromise = null;

function ensureMathDocs() {
  if (mathDocsMod) return Promise.resolve(mathDocsMod);
  if (!mathDocsPromise) {
    mathDocsPromise = import("../mathematics/math-documents.js").then((mod) => {
      mathDocsMod = mod;
      return mod;
    });
  }
  return mathDocsPromise;
}

function ensureCSDocs() {
  if (csDocsMod) return Promise.resolve(csDocsMod);
  if (!csDocsPromise) {
    csDocsPromise = import("../computer-science/cs-documents.js").then((mod) => {
      csDocsMod = mod;
      return mod;
    });
  }
  return csDocsPromise;
}

function preloadDocsForCategory(category) {
  if (category === "math") void ensureMathDocs();
  else if (category === "cs") void ensureCSDocs();
}

const MAX_TRANSFER_BYTES = 2 * 1024 * 1024 + 64 * 1024; // allows max 2 MiB image + envelope
const TRANSFER_MIME = "application/x-christopia-record";
const STYLESHEET_HREF = new URL("./files.css", import.meta.url).href;
const TRANSIENT_LOAD_FAIL_SYM = Symbol.for("christopia.transientLoadFailure");

let cleanupInstall = null;

/** Inject apps/desktop/files.css into document.head once so callers need not edit HTML pages. */
function injectStylesheet() {
  const head = document.head || document.documentElement;
  if (!head) return;
  const existing = [...head.querySelectorAll('link[rel="stylesheet"]')].some(
    (link) => link.href === STYLESHEET_HREF || link.getAttribute("href")?.endsWith("apps/desktop/files.css"),
  );
  if (existing) return;
  head.append(el("link", { rel: "stylesheet", href: STYLESHEET_HREF }));
}

function appName(appId) {
  return getTool(appId)?.name ?? appId;
}

function compatibleDestinations(record) {
  const ids = destinations(record);
  if (!Array.isArray(ids)) return [];
  const seen = new Set();
  const allowed = [];
  for (const id of ids) {
    if (seen.has(id) || !isAllowedApp(id)) continue;
    seen.add(id);
    allowed.push(id);
  }
  return allowed;
}

function formatDestinations(appIds) {
  return appIds.length ? appIds.map(appName).join(", ") : "none";
}

function cloneValue(value) {
  try {
    return structuredClone(value);
  } catch {
    return JSON.parse(JSON.stringify(value));
  }
}

function byteLength(text) {
  return new TextEncoder().encode(text).length;
}

function assertSizeLimit(value, label = "Document") {
  let bytes;
  if (typeof value === "string") {
    bytes = byteLength(value);
  } else {
    let json;
    try {
      json = JSON.stringify(value);
    } catch {
      throw new Error(`${label} cannot be serialized.`);
    }
    if (json === undefined) throw new Error(`${label} is empty or invalid.`);
    bytes = byteLength(json);
  }
  if (bytes > MAX_TRANSFER_BYTES) {
    throw new Error(`${label} exceeds the transfer size limit.`);
  }
}

function readSyncFromDoc(appId, doc) {
  const tool = getTool(appId);
  if (!tool || tool.category === "social") {
    throw new Error("Social documents cannot be accessed.");
  }
  if (tool.category === "math") {
    if (!mathDocsMod) {
      return ensureMathDocs().then((mod) => mod.readMath(appId, doc));
    }
    return mathDocsMod.readMath(appId, doc);
  }
  if (!csDocsMod) {
    return ensureCSDocs().then((mod) => mod.readCS(appId, doc));
  }
  return csDocsMod.readCS(appId, doc);
}

function readWindowRecordSync(win) {
  const appId = win.dataset.appId;
  const doc = getSameOriginDoc(win);
  const raw = readSyncFromDoc(appId, doc);
  if (raw && typeof raw.then === "function") {
    throw new Error("Asynchronous reads are not supported during drag start.");
  }
  const validated = validateRecord(raw);
  assertSizeLimit(validated, appName(appId));
  return validated;
}

function convertAndValidate(record, targetAppId) {
  if (!isAllowedApp(targetAppId)) {
    throw new Error("Social apps cannot receive documents.");
  }
  const validSource = validateRecord(record);
  assertSizeLimit(validSource, "Source record");
  const allowed = compatibleDestinations(validSource);
  if (!allowed.includes(targetAppId)) {
    throw new Error(
      `Incompatible with ${appName(targetAppId)}. Compatible destinations: ${formatDestinations(allowed)}.`,
    );
  }
  const converted = convertRecord(validSource, targetAppId);
  const validTarget = validateRecord(converted);
  assertSizeLimit(validTarget, "Converted record");
  return validTarget;
}

function recordTag(record) {
  return record?.type ?? record?.kind ?? record?.schema ?? record?.format ?? null;
}

function isNativeOpen(record, converted, requestedAppId, targetAppId) {
  if (!requestedAppId) return true;
  if (recordTag(record) !== recordTag(converted)) return false;
  const ownerApp = record?.data?.appId ?? record?.appId;
  if (ownerApp && ownerApp !== targetAppId) return false;
  return true;
}

function isConflictError(err) {
  if (!err) return false;
  return (
    err.name === "ConflictError" ||
    err.code === "CONFLICT" ||
    /conflict|revision|mismatch|stale/i.test(err.message ?? "")
  );
}

function defaultFileName(appId) {
  return `${appName(appId)} document`;
}

/**
 * Install typed data exchange (A5), conflict-safe state tracking (A7), and Drive integration (A8).
 * @param {{apps: () => Element[], open: (appId: string) => Element|null, notify?: (text: string) => void, addUtility?: (label: string, cb: () => void) => void}} shell
 */
export function installFiles(shell) {
  if (!shell || typeof shell.apps !== "function" || typeof shell.open !== "function") {
    throw new TypeError("installFiles(shell) requires shell.apps() and shell.open(appId).");
  }
  cleanupInstall?.();

  const notify = (text) => {
    if (typeof shell.notify === "function") shell.notify(String(text));
  };

  /** @type {WeakMap<Element, {id: string, name: string, revision: number}>} */
  const fileMeta = new WeakMap();
  /** @type {WeakSet<Element>} */
  const mountedWindows = new WeakSet();
  /** @type {WeakSet<Document>} */
  const boundDocs = new WeakSet();
  /** @type {WeakMap<Element, number>} */
  const editGenerations = new WeakMap();
  /** @type {WeakMap<Element, number>} */
  const docGenerations = new WeakMap();
  /** @type {WeakMap<Element, number>} */
  const programmaticWriteDepth = new WeakMap();
  /** @type {WeakMap<Element, Promise<unknown>>} */
  const saveQueues = new WeakMap();
  /** @type {WeakSet<Element>} */
  const replacingWindows = new WeakSet();
  /** @type {Set<MutationObserver>} */
  const observers = new Set();
  /** @type {Map<Element, {ac: AbortController, docAc: AbortController|null, observer: MutationObserver|null}>} */
  const windowCleanups = new Map();
  /** @type {WeakSet<Element>} */
  const observedParents = new WeakSet();
  /** @type {Map<string, string>} instanceId -> appId for known non-social shell windows */
  const knownInstances = new Map();

  let clipboard = null;
  let activeDrag = null;
  let openMenuGroup = null;
  let openDialog = null;

  function listenWithSignal(target, type, handler, options, signal) {
    if (!target?.addEventListener || signal?.aborted) return;
    const opts =
      typeof options === "boolean"
        ? { capture: options, signal }
        : options && typeof options === "object"
          ? { ...options, signal }
          : { signal };
    target.addEventListener(type, handler, opts);
    signal?.addEventListener?.(
      "abort",
      () => {
        target.removeEventListener?.(type, handler, opts);
      },
      { once: true },
    );
  }

  function unmountWindow(win) {
    const entry = windowCleanups.get(win);
    if (!entry) return;
    windowCleanups.delete(win);
    mountedWindows.delete(win);
    entry.docAc?.abort();
    entry.docAc = null;
    entry.ac.abort();
    entry.observer?.disconnect();
    entry.observer = null;
    fileMeta.delete(win);
    editGenerations.delete(win);
    docGenerations.delete(win);
    programmaticWriteDepth.delete(win);
    saveQueues.delete(win);
    replacingWindows.delete(win);
    if (activeDrag?.sourceWin === win) activeDrag = null;
  }

  function pruneDetachedWindows() {
    const liveApps = new Set(shell.apps?.() ?? []);
    for (const win of [...windowCleanups.keys()]) {
      if (win.isConnected === false || !liveApps.has(win)) {
        unmountWindow(win);
      }
    }
  }

  function observeParentContainer(parent) {
    if (!parent || typeof MutationObserver !== "function" || observedParents.has(parent)) return;
    observedParents.add(parent);
    const parentObserver = new MutationObserver(() => pruneDetachedWindows());
    parentObserver.observe(parent, { childList: true });
    observers.add(parentObserver);
  }

  const getEditGen = (win) => editGenerations.get(win) ?? 0;
  const bumpEditGen = (win) => {
    const next = getEditGen(win) + 1;
    editGenerations.set(win, next);
    return next;
  };
  const getDocGen = (win) => docGenerations.get(win) ?? 0;
  const bumpDocGen = (win) => {
    const next = getDocGen(win) + 1;
    docGenerations.set(win, next);
    return next;
  };

  function getKnownRevision(win) {
    const fileId = win?.dataset?.fileId;
    if (!fileId) return null;
    const meta = fileMeta.get(win);
    if (
      meta &&
      meta.id === fileId &&
      typeof meta.revision === "number" &&
      Number.isInteger(meta.revision) &&
      meta.revision >= 0
    ) {
      return meta.revision;
    }
    const raw = win?.dataset?.revision;
    if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
      const num = Number(raw.trim());
      if (Number.isSafeInteger(num)) return num;
    }
    return null;
  }

  function enqueueWindowSave(win, fn) {
    const prev = saveQueues.get(win) ?? Promise.resolve();
    const run = prev.catch(() => {}).then(fn);
    const tail = run.catch(() => {});
    saveQueues.set(win, tail);
    tail.finally(() => {
      if (saveQueues.get(win) === tail) saveQueues.delete(win);
    });
    return run;
  }

  async function readWindowSnapshot(win) {
    const appId = win.dataset.appId;
    const doc = await waitForWindowDoc(win);
    const frame = win.querySelector("iframe.app-frame");
    if (frame) bindFrameDocument(win, frame);
    const editGen = getEditGen(win);
    const docGen = getDocGen(win);
    const raw = await readSyncFromDoc(appId, doc);
    const validated = validateRecord(raw);
    assertSizeLimit(validated, appName(appId));
    return { record: validated, editGen, docGen };
  }

  async function readWindowRecord(win) {
    return (await readWindowSnapshot(win)).record;
  }

  async function writeWindowRecord(win, record, { programmatic = false } = {}) {
    const appId = win.dataset.appId;
    const tool = getTool(appId);
    if (!tool || tool.category === "social") {
      throw new Error("Social documents cannot be written.");
    }
    const doc = await waitForWindowDoc(win);
    const frame = win.querySelector("iframe.app-frame");
    if (frame) bindFrameDocument(win, frame);
    const validated = validateRecord(record);
    assertSizeLimit(validated, appName(appId));

    const wasDirty = win.dataset.dirty === "true";
    const genBefore = getEditGen(win);
    if (programmatic) {
      programmaticWriteDepth.set(win, (programmaticWriteDepth.get(win) ?? 0) + 1);
    }
    try {
      if (tool.category === "math") {
        const { writeMath } = await ensureMathDocs();
        await writeMath(appId, doc, validated);
      } else {
        const { writeCS } = await ensureCSDocs();
        await writeCS(appId, doc, validated);
      }
    } finally {
      if (programmatic) {
        const nextDepth = Math.max(0, (programmaticWriteDepth.get(win) ?? 1) - 1);
        if (nextDepth === 0) programmaticWriteDepth.delete(win);
        else programmaticWriteDepth.set(win, nextDepth);
        if (!wasDirty && getEditGen(win) === genBefore && win.dataset.dirty === "true") {
          clearDirty(win);
        }
      }
    }
  }

  function registerInstance(win) {
    if (win?.id && isAllowedApp(win.dataset?.appId)) {
      knownInstances.set(win.id, win.dataset.appId);
    }
  }

  function closeMenus({ restoreFocus = false } = {}) {
    if (!openMenuGroup) return;
    const { trigger, dropdown } = openMenuGroup;
    dropdown.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    openMenuGroup = null;
    if (restoreFocus) trigger.focus();
  }

  function updateMenubarStatus(win) {
    const label = win.querySelector(":scope > .app-menubar .menubar-doc");
    if (!label) return;
    const meta = fileMeta.get(win);
    const dirty = win.dataset.dirty === "true";
    const baseName = meta?.name || "Untitled";
    label.textContent = dirty ? `${baseName} *` : baseName;
    label.classList.toggle("is-dirty", dirty);
    label.title = meta?.name
      ? `${meta.name}${dirty ? " (unsaved changes)" : ""}`
      : dirty
        ? "Untitled (unsaved changes)"
        : "Untitled";
  }

  function dispatchReferenceChange(win, extra = {}) {
    const meta = fileMeta.get(win);
    document.dispatchEvent(
      new CustomEvent("astra:change", {
        detail: {
          win,
          instanceId: win.id,
          appId: win.dataset.appId,
          fileId: win.dataset.fileId ?? null,
          revision: meta?.revision ?? null,
          ...extra,
        },
      }),
    );
  }

  function setFileBinding(win, item, { forceChangeEvent = false } = {}) {
    const prevId = win.dataset.fileId ?? null;
    if (win) delete win[TRANSIENT_LOAD_FAIL_SYM];
    if (item) {
      win.dataset.fileId = String(item.id);
      win.dataset.revision = String(item.revision);
      fileMeta.set(win, { id: String(item.id), name: item.name, revision: item.revision });
    } else {
      delete win.dataset.fileId;
      delete win.dataset.revision;
      fileMeta.delete(win);
    }
    updateMenubarStatus(win);
    if ((win.dataset.fileId ?? null) !== prevId || forceChangeEvent) {
      dispatchReferenceChange(win, { clearedFile: !item });
    }
  }

  function markDirty(win) {
    win.dataset.dirty = "true";
    updateMenubarStatus(win);
  }

  function clearDirty(win) {
    delete win.dataset.dirty;
    updateMenubarStatus(win);
  }

  function validateTransferPayload(payload, { requireLiveInstance }) {
    if (!payload || typeof payload !== "object") {
      throw new Error("Rejected input: invalid transfer payload.");
    }
    if (payload.origin !== window.location.origin) {
      throw new Error("Rejected input: untrusted or mismatched origin.");
    }
    if (typeof payload.instanceId !== "string" || !payload.instanceId) {
      throw new Error("Rejected input: missing sending window instance.");
    }
    if (typeof payload.appId !== "string" || !isAllowedApp(payload.appId)) {
      throw new Error("Rejected input: source app is disallowed or unknown.");
    }
    if (requireLiveInstance) {
      const sourceWin = shell
        .apps()
        .find((w) => w.id === payload.instanceId && w.dataset?.appId === payload.appId);
      if (!sourceWin) {
        throw new Error("Rejected input: sending window instance is closed or unknown.");
      }
      getSameOriginDoc(sourceWin);
    } else if (knownInstances.get(payload.instanceId) !== payload.appId) {
      throw new Error("Rejected input: unrecognized sending window instance.");
    }
    assertSizeLimit(payload.record, "Transferred data");
    return validateRecord(payload.record);
  }

  /* ---------------- Modal 98 Dialogs ---------------- */

  function getDialogFocusables(container) {
    if (!container) return [];
    const focusableTags = new Set(["BUTTON", "INPUT", "SELECT", "TEXTAREA", "SUMMARY"]);
    const out = [];
    const walk = (parent) => {
      for (const child of parent.children ?? []) {
        if (!child || child.hidden || child.inert) continue;
        if (child.getAttribute?.("aria-hidden") === "true") continue;
        const tag = child.tagName?.toUpperCase?.() ?? "";
        const disabled = Boolean(child.disabled || child.getAttribute?.("disabled") !== null);
        const tabIndexAttr = child.getAttribute?.("tabindex");
        const isNegativeTab = child.tabIndex === -1 || tabIndexAttr === "-1";
        if (!disabled && !isNegativeTab) {
          if (tag === "INPUT" && child.type === "hidden") {
            /* skip hidden inputs */
          } else if (tag === "A" && (child.href || child.getAttribute?.("href"))) {
            out.push(child);
          } else if (focusableTags.has(tag)) {
            out.push(child);
          } else if (
            (typeof child.tabIndex === "number" && child.tabIndex >= 0) ||
            (tabIndexAttr !== null && tabIndexAttr !== undefined && Number(tabIndexAttr) >= 0)
          ) {
            out.push(child);
          }
        }
        walk(child);
      }
    };
    walk(container);
    return out;
  }

  function dismissDialog(result = null) {
    if (!openDialog) return;
    const { backdrop, returnFocus, resolve } = openDialog;
    openDialog = null;
    backdrop.remove();
    if (returnFocus && returnFocus.isConnected !== false) {
      returnFocus.focus?.();
    }
    resolve(result);
  }

  function showDialog({ title, build }) {
    injectStylesheet();
    dismissDialog(null);
    closeMenus();
    return new Promise((resolve) => {
      const returnFocus =
        typeof HTMLElement !== "undefined" && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : document.activeElement?.focus
            ? document.activeElement
            : null;
      const headingId = `files-dlg-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
      const closeBtn = el("button", {
        type: "button",
        className: "files-dialog-close",
        textContent: "×",
        ariaLabel: `Close ${title}`,
      });
      const body = el("div", { className: "window-body files-dialog-body" });
      const dialog = el(
        "section",
        {
          className: "window files-dialog",
          role: "dialog",
          tabIndex: -1,
        },
        el(
          "div",
          { className: "title-bar" },
          el("h2", { className: "title-bar-text", id: headingId, textContent: title }),
          closeBtn,
        ),
        body,
      );
      dialog.setAttribute("aria-modal", "true");
      dialog.setAttribute("aria-labelledby", headingId);
      const backdrop = el("div", { className: "files-dialog-backdrop" }, dialog);

      const finish = (value) => {
        if (openDialog?.backdrop === backdrop) dismissDialog(value);
      };
      openDialog = { backdrop, returnFocus, resolve };

      dialog.addEventListener("keydown", (e) => {
        if (e.key !== "Tab") return;
        const focusable = getDialogFocusables(dialog);
        if (!focusable.length) {
          e.preventDefault();
          dialog.focus?.();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const inside = Boolean(active && dialog.contains?.(active));
        if (e.shiftKey) {
          if (!inside || active === first || active === dialog) {
            e.preventDefault();
            last.focus?.();
          }
        } else if (!inside || active === last) {
          e.preventDefault();
          first.focus?.();
        }
      });

      closeBtn.addEventListener("click", () => finish(null));
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) finish(null);
      });

      document.body.append(backdrop);
      const focusTarget = build(body, finish);
      (focusTarget ?? dialog).focus();
    });
  }

  async function promptDirtyChoice(win, actionDescription = "starting a new document") {
    const name = fileMeta.get(win)?.name || "Untitled";
    return showDialog({
      title: "Unsaved Changes",
      build(body, finish) {
        body.append(
          el("p", {
            textContent: `"${name}" has unsaved changes. Save before ${actionDescription}?`,
          }),
          el(
            "div",
            { className: "files-dialog-actions" },
            Object.assign(el("button", { type: "button", textContent: "Save" }), {
              onclick: () => finish("save"),
            }),
            Object.assign(el("button", { type: "button", textContent: "Discard" }), {
              onclick: () => finish("discard"),
            }),
            Object.assign(el("button", { type: "button", textContent: "Cancel" }), {
              onclick: () => finish("cancel"),
            }),
          ),
        );
        return body.querySelector("button");
      },
    });
  }

  async function performSaveAsDocument(win, options = {}) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
    let record = options.record;
    let snapshotEditGen = options.editGen ?? getEditGen(win);
    let snapshotDocGen = options.docGen ?? getDocGen(win);
    if (!record) {
      try {
        const snapshot = await readWindowSnapshot(win);
        record = snapshot.record;
        snapshotEditGen = snapshot.editGen;
        snapshotDocGen = snapshot.docGen;
      } catch (err) {
        notify(err?.message || "Could not read document to save.");
        return false;
      }
    } else {
      try {
        record = validateRecord(record);
        assertSizeLimit(record, appName(win.dataset.appId));
      } catch (err) {
        notify(err?.message || "Document failed validation.");
        return false;
      }
    }

    const defaultName =
      options.suggestedName || fileMeta.get(win)?.name || defaultFileName(win.dataset.appId);
    const saved = await showDialog({
      title: options.title || "Save As",
      build(body, finish) {
        const inputId = `save-as-${Math.random().toString(36).slice(2)}`;
        const input = el("input", { id: inputId, type: "text", value: defaultName, required: true });
        const error = el("p", { className: "files-dialog-error" });
        error.setAttribute("role", "alert");
        const submitBtn = el("button", { type: "submit", textContent: "Save" });
        const cancelBtn = el("button", { type: "button", textContent: "Cancel" });
        cancelBtn.addEventListener("click", () => finish(false));

        const form = el(
          "form",
          { className: "files-dialog-body" },
          el("label", { htmlFor: inputId, textContent: "File name" }),
          input,
          error,
          el("div", { className: "files-dialog-actions" }, cancelBtn, submitBtn),
        );

        form.addEventListener("submit", async (e) => {
          e.preventDefault();
          const name = input.value.trim();
          if (!name) {
            error.textContent = "Enter a file name.";
            input.focus();
            return;
          }
          submitBtn.disabled = true;
          error.textContent = "";
          try {
            const created = await driveCreate({ name, parentId: null, record });
            if (win.isConnected && getDocGen(win) === snapshotDocGen) {
              setFileBinding(win, created);
              if (getEditGen(win) === snapshotEditGen) {
                clearDirty(win);
              } else {
                markDirty(win);
              }
            }
            notify(`Saved as "${created.name}".`);
            finish(true);
          } catch (err) {
            const msg = err?.message || "Could not save file.";
            error.textContent = msg;
            notify(msg);
            submitBtn.disabled = false;
            input.focus();
          }
        });

        body.append(form);
        input.select();
        return input;
      },
    });
    return Boolean(saved);
  }

  async function saveAsDocument(win, options = {}) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
    return enqueueWindowSave(win, () => performSaveAsDocument(win, options));
  }

  async function handleSaveConflict(win, latest, localRecord, { snapshot, allowOverwrite = true } = {}) {
    const snap = snapshot ?? { editGen: getEditGen(win), docGen: getDocGen(win) };
    notify(`Save conflict on "${latest.name}" (Drive revision ${latest.revision}).`);
    const choice = await showDialog({
      title: "Save Conflict",
      build(body, finish) {
        const copyBtn = el("button", { type: "button", textContent: "Save as New Copy" });
        const reloadBtn = el("button", { type: "button", textContent: "Reload Drive Version" });
        const overwriteBtn = allowOverwrite
          ? el("button", { type: "button", textContent: "Overwrite Drive" })
          : null;
        const cancelBtn = el("button", { type: "button", textContent: "Cancel" });

        copyBtn.addEventListener("click", () => finish("copy"));
        reloadBtn.addEventListener("click", () => finish("reload"));
        overwriteBtn?.addEventListener("click", () => finish("overwrite"));
        cancelBtn.addEventListener("click", () => finish("cancel"));

        const actions = overwriteBtn
          ? [copyBtn, reloadBtn, overwriteBtn, cancelBtn]
          : [copyBtn, reloadBtn, cancelBtn];
        body.append(
          el("p", {
            textContent: allowOverwrite
              ? `"${latest.name}" was modified elsewhere (revision ${latest.revision}). Choose how to resolve this conflict:`
              : `"${latest.name}" has no known local revision (revision ${latest.revision} is in Drive). Save as a new copy or reload the Drive version:`,
          }),
          el("div", { className: "files-dialog-actions" }, ...actions),
        );
        return copyBtn;
      },
    });

    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;

    if (choice === "copy") {
      return performSaveAsDocument(win, {
        suggestedName: `${latest.name} (copy)`,
        record: localRecord,
        editGen: snap.editGen,
        docGen: snap.docGen,
      });
    }
    if (choice === "reload") {
      if (getDocGen(win) !== snap.docGen) return false;
      try {
        const converted = convertAndValidate(latest.record, win.dataset.appId);
        bumpDocGen(win);
        bumpEditGen(win);
        const genBeforeReload = getEditGen(win);
        await writeWindowRecord(win, converted, { programmatic: true });
        setFileBinding(win, latest);
        if (getEditGen(win) === genBeforeReload) {
          clearDirty(win);
        } else {
          markDirty(win);
        }
        notify(`Reloaded "${latest.name}" (revision ${latest.revision}).`);
        return true;
      } catch (err) {
        notify(err?.message || "Could not reload Drive version.");
        return false;
      }
    }
    if (choice === "overwrite" && allowOverwrite) {
      try {
        const updated = await driveUpdate(latest.id, latest.revision, { record: localRecord });
        const refreshed = updated?.revision !== undefined ? updated : await driveGet(latest.id);
        const nextRev = refreshed?.revision ?? latest.revision;
        const nextName = refreshed?.name ?? latest.name;
        if (win.isConnected && getDocGen(win) === snap.docGen && win.dataset.fileId === latest.id) {
          fileMeta.set(win, { id: String(latest.id), name: nextName, revision: nextRev });
          win.dataset.revision = String(nextRev);
          if (getEditGen(win) === snap.editGen) {
            clearDirty(win);
          } else {
            markDirty(win);
          }
        }
        notify(`Overwrote "${nextName}" (revision ${nextRev}).`);
        return true;
      } catch (err) {
        if (isConflictError(err)) {
          const newer = await driveGet(latest.id).catch(() => null);
          if (newer && !newer.trashed) {
            return handleSaveConflict(win, newer, localRecord, { snapshot: snap, allowOverwrite });
          }
        }
        notify(err?.message || "Overwrite failed; your edits remain in this window.");
        return false;
      }
    }
    return false;
  }

  async function performSaveDocument(win) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
    let snapshot;
    try {
      snapshot = await readWindowSnapshot(win);
    } catch (err) {
      notify(err?.message || "Could not read document to save.");
      return false;
    }

    const fileId = win.dataset.fileId;
    if (!fileId) {
      return performSaveAsDocument(win, {
        record: snapshot.record,
        editGen: snapshot.editGen,
        docGen: snapshot.docGen,
      });
    }

    let current;
    try {
      current = await driveGet(fileId);
    } catch (err) {
      notify(err?.message || "Could not check Drive file; your edits remain in this window.");
      return false;
    }
    if (!current || current.trashed) {
      const reason = !current
        ? "Original file was deleted from Drive."
        : "Original file is in the Recycle Bin.";
      notify(`${reason} Save as a new copy instead.`);
      return performSaveAsDocument(win, {
        title: !current ? "Original File Missing" : "File in Recycle Bin",
        suggestedName: fileMeta.get(win)?.name
          ? `${fileMeta.get(win).name} (recovered)`
          : undefined,
        record: snapshot.record,
        editGen: snapshot.editGen,
        docGen: snapshot.docGen,
      });
    }

    const expectedRevision = getKnownRevision(win);
    if (expectedRevision === null) {
      notify(`"${current.name}" has no known local revision; save as a new copy or reload from Drive.`);
      return handleSaveConflict(win, current, snapshot.record, {
        snapshot,
        allowOverwrite: false,
      });
    }

    if (current.revision !== expectedRevision) {
      return handleSaveConflict(win, current, snapshot.record, {
        snapshot,
        allowOverwrite: true,
      });
    }

    try {
      const updated = await driveUpdate(fileId, expectedRevision, { record: snapshot.record });
      const refreshed = updated?.revision !== undefined ? updated : await driveGet(fileId);
      const nextRev = refreshed?.revision ?? expectedRevision;
      const nextName = refreshed?.name ?? current.name;
      if (win.isConnected && getDocGen(win) === snapshot.docGen && win.dataset.fileId === fileId) {
        fileMeta.set(win, { id: String(fileId), name: nextName, revision: nextRev });
        win.dataset.revision = String(nextRev);
        if (getEditGen(win) === snapshot.editGen) {
          clearDirty(win);
        } else {
          markDirty(win);
        }
      }
      notify(`Saved "${nextName}".`);
      return true;
    } catch (err) {
      let latest = null;
      let lookupFailed = false;
      try {
        latest = await driveGet(fileId);
      } catch {
        lookupFailed = true;
      }
      if (
        !lookupFailed &&
        latest &&
        !latest.trashed &&
        (isConflictError(err) || latest.revision !== expectedRevision)
      ) {
        return handleSaveConflict(win, latest, snapshot.record, {
          snapshot,
          allowOverwrite: true,
        });
      }
      if (!lookupFailed && (!latest || latest.trashed)) {
        notify("File is missing or trashed; save as a new copy.");
        return performSaveAsDocument(win, {
          record: snapshot.record,
          editGen: snapshot.editGen,
          docGen: snapshot.docGen,
        });
      }
      notify(err?.message || "Save failed; your edits remain in this window.");
      return false;
    }
  }

  async function saveDocument(win) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
    return enqueueWindowSave(win, () => performSaveDocument(win));
  }

  async function newDocument(win) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
    let choice = null;
    if (win.dataset.dirty === "true") {
      choice = await promptDirtyChoice(win, "starting a new document");
      if (choice === "cancel" || choice === null || !win.isConnected) return false;
      if (choice === "save") {
        const ok = await saveDocument(win);
        if (!ok || !win.isConnected) return false;
        if (win.dataset.dirty === "true") {
          notify("Document has newer unsaved edits; starting a new document was cancelled.");
          return false;
        }
      }
    }

    if (replacingWindows.has(win)) return false;
    replacingWindows.add(win);
    try {
      const pendingSave = saveQueues.get(win);
      if (pendingSave) await pendingSave.catch(() => {});
      if (!win.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
      if (choice !== "discard" && win.dataset.dirty === "true") {
        notify("Document has unsaved edits; starting a new document was cancelled.");
        return false;
      }

      bumpDocGen(win);
      bumpEditGen(win);
      const genAtStart = getEditGen(win);

      const frame = win.querySelector("iframe.app-frame");
      if (frame) {
        const src = frame.getAttribute("src");
        const loadedRealUrl = /^https?:$|^file:$/i.test(frame.contentWindow?.location?.protocol ?? "");
        const hasSrcdoc = frame.hasAttribute("srcdoc");
        if (hasSrcdoc || (src && loadedRealUrl)) {
          const reloadPromise = waitForFrameLoad(frame, { win });
          reloadPromise.catch(() => {});
          win.ready = reloadPromise;
          if (hasSrcdoc) {
            frame.srcdoc = frame.srcdoc;
          } else {
            try {
              frame.contentWindow.location.reload();
            } catch {
              frame.src = src;
            }
          }
          try {
            await reloadPromise;
          } catch (err) {
            if (win.isConnected) {
              notify(err?.message || "Could not start a new document.");
            }
            return false;
          }
        }
      }

      if (!win.isConnected) return false;
      setFileBinding(win, null, { forceChangeEvent: true });
      if (getEditGen(win) === genAtStart) {
        clearDirty(win);
      } else {
        markDirty(win);
      }
      notify(`Started a new ${appName(win.dataset.appId)} document.`);
      return true;
    } finally {
      replacingWindows.delete(win);
    }
  }

  /* ---------------- Clipboard, Open With, and Drag & Drop ---------------- */

  async function copyFromWindow(win) {
    try {
      const record = await readWindowRecord(win);
      const compat = compatibleDestinations(record);
      clipboard = {
        origin: window.location.origin,
        instanceId: win.id,
        appId: win.dataset.appId,
        record: cloneValue(record),
      };
      notify(
        `Copied from ${appName(win.dataset.appId)}. Compatible destinations: ${formatDestinations(compat)}.`,
      );
      return true;
    } catch (err) {
      notify(err?.message || "Could not copy document.");
      return false;
    }
  }

  async function applyIncomingRecord(win, record, label) {
    if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) {
      throw new Error("Target window is closed or ineligible.");
    }
    const targetAppId = win.dataset.appId;
    const converted = convertAndValidate(record, targetAppId);

    let choice = null;
    if (win.dataset.dirty === "true") {
      choice = await promptDirtyChoice(win, "replacing the current document");
      if (choice === "cancel" || choice === null || !win.isConnected) {
        return false;
      }
      if (choice === "save") {
        const ok = await saveDocument(win);
        if (!ok || !win.isConnected) return false;
        if (win.dataset.dirty === "true") {
          notify("Document has newer unsaved edits; replacement was cancelled.");
          return false;
        }
      }
    }

    if (replacingWindows.has(win)) return false;
    replacingWindows.add(win);
    try {
      const pendingSave = saveQueues.get(win);
      if (pendingSave) await pendingSave.catch(() => {});
      if (!win.isConnected || !isAllowedApp(win.dataset?.appId)) return false;
      if (choice !== "discard" && win.dataset.dirty === "true") {
        notify("Document has unsaved edits; replacement was cancelled.");
        return false;
      }

      bumpEditGen(win);
      await writeWindowRecord(win, converted, { programmatic: true });
      bumpEditGen(win);
      markDirty(win);
      notify(`${label} into ${appName(targetAppId)}.`);
      return true;
    } finally {
      replacingWindows.delete(win);
    }
  }

  async function pasteIntoWindow(win) {
    if (!clipboard) {
      notify("Nothing on clipboard to paste. Copy from a document first.");
      return false;
    }
    try {
      const valid = validateTransferPayload(clipboard, { requireLiveInstance: false });
      return await applyIncomingRecord(win, valid, "Pasted");
    } catch (err) {
      notify(err?.message || "Rejected paste.");
      return false;
    }
  }

  async function openWithFromWindow(win) {
    let record;
    let compat = [];
    let readError = null;
    try {
      record = await readWindowRecord(win);
      compat = compatibleDestinations(record);
    } catch (err) {
      readError = err?.message || "Could not read document.";
      notify(readError);
    }

    const openTargets = compat.length
      ? shell.apps().filter((other) => {
          if (other === win) return false;
          const otherId = other.dataset?.appId;
          return isAllowedApp(otherId) && compat.includes(otherId);
        })
      : [];

    const picked = await showDialog({
      title: "Open With",
      build(body, finish) {
        if (readError) {
          const okBtn = el("button", { type: "button", textContent: "Close" });
          okBtn.addEventListener("click", () => finish(null));
          body.append(
            el("p", { className: "files-dialog-error", textContent: readError }),
            el("div", { className: "files-dialog-actions" }, okBtn),
          );
          return okBtn;
        }

        const meta = el("p", {
          className: "files-dialog-meta",
          textContent: `Source: ${appName(win.dataset.appId)} (${recordTag(record) ?? "document"}). Compatible destinations:`,
        });
        body.append(meta);

        if (!compat.length) {
          const closeBtn = el("button", { type: "button", textContent: "Close" });
          closeBtn.addEventListener("click", () => finish(null));
          body.append(
            el("p", { textContent: "No compatible destinations are available for this record." }),
            el("div", { className: "files-dialog-actions" }, closeBtn),
          );
          return closeBtn;
        }

        const list = el("ul", { className: "files-dest-list" });
        for (const destId of compat) {
          const tool = getTool(destId);
          const btn = el(
            "button",
            { type: "button", className: "files-dest-btn" },
            el("img", { src: tool.icon, alt: "", width: 16, height: 16 }),
            el("span", { textContent: tool.name }),
          );
          btn.addEventListener("click", () => finish({ mode: "new", appId: destId }));
          list.append(el("li", {}, btn));
        }
        body.append(list);

        if (openTargets.length) {
          const existingLabel = el("p", {
            className: "files-dialog-meta",
            textContent: "Or send to an open window (menu equivalent of drag and drop):",
          });
          const existingList = el("ul", { className: "files-dest-list" });
          for (const targetWin of openTargets) {
            const tool = getTool(targetWin.dataset.appId);
            const titleText =
              targetWin.querySelector(".title-bar-text")?.textContent?.trim() || tool.name;
            const btn = el(
              "button",
              { type: "button", className: "files-dest-btn" },
              el("img", { src: tool.icon, alt: "", width: 16, height: 16 }),
              el("span", { textContent: `Send to ${titleText}` }),
            );
            btn.addEventListener("click", () => finish({ mode: "existing", win: targetWin }));
            existingList.append(el("li", {}, btn));
          }
          body.append(existingLabel, existingList);
        }

        const cancelBtn = el("button", { type: "button", textContent: "Cancel" });
        cancelBtn.addEventListener("click", () => finish(null));
        body.append(el("div", { className: "files-dialog-actions" }, cancelBtn));
        return list.querySelector("button");
      },
    });

    if (!picked || !record) return null;

    if (picked.mode === "existing") {
      try {
        const applied = await applyIncomingRecord(picked.win, record, "Sent");
        return applied ? picked.win : null;
      } catch (err) {
        notify(err?.message || `Could not send to ${appName(picked.win.dataset.appId)}.`);
        return null;
      }
    }

    let converted;
    try {
      converted = convertAndValidate(record, picked.appId);
    } catch (err) {
      notify(err?.message || `Cannot open in ${appName(picked.appId)}.`);
      return null;
    }

    const newWin = shell.open(picked.appId);
    if (!newWin) {
      notify(`Could not open ${appName(picked.appId)} in a window.`);
      return null;
    }
    mountWindow(newWin);
    registerInstance(newWin);
    bumpDocGen(newWin);
    bumpEditGen(newWin);
    const genBeforeWrite = getEditGen(newWin);
    try {
      await writeWindowRecord(newWin, converted, { programmatic: true });
      setFileBinding(newWin, null);
      if (getEditGen(newWin) === genBeforeWrite) {
        clearDirty(newWin);
      } else {
        markDirty(newWin);
      }
      notify(`Opened in new ${appName(picked.appId)} window.`);
      return newWin;
    } catch (err) {
      notify(err?.message || `Could not transfer data to ${appName(picked.appId)}.`);
      return null;
    }
  }

  /* ---------------- Drag & Drop Overlay & Handlers ---------------- */

  function toggleDropOverlays(show, excludeWin = null) {
    for (const win of shell.apps()) {
      if (!isAllowedApp(win.dataset?.appId)) continue;
      const overlay = win.querySelector(":scope > .files-drop-overlay");
      if (!overlay) continue;
      overlay.hidden = !show || win === excludeWin;
      if (!show) win.classList.remove("files-drop-hover");
    }
  }

  function extractDropPayload(dataTransfer) {
    const raw =
      dataTransfer?.getData?.(TRANSFER_MIME) ||
      dataTransfer?.getData?.("application/json") ||
      dataTransfer?.getData?.("text/plain") ||
      "";
    if (raw) {
      assertSizeLimit(raw, "Dropped payload");
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error("Rejected drop: payload is not valid JSON.");
      }
    }
    if (activeDrag?.envelope) {
      return activeDrag.envelope;
    }
    throw new Error("Rejected drop: unsupported drag data.");
  }

  async function handleDropOnWindow(win, e) {
    e.preventDefault();
    e.stopPropagation();
    const currentDrag = activeDrag;
    activeDrag = null;
    toggleDropOverlays(false);

    if (!isAllowedApp(win.dataset?.appId)) {
      notify("Social windows cannot receive dropped documents.");
      return;
    }

    let record;
    try {
      const payload = extractDropPayload(e.dataTransfer);
      if (payload?.instanceId === win.id) {
        activeDrag = currentDrag;
        return;
      }
      record = validateTransferPayload(payload, { requireLiveInstance: true });
      await applyIncomingRecord(win, record, "Dropped");
    } catch (err) {
      notify(err?.message || "Rejected drop.");
    }
  }

  function hasTransferSignal(e, { allowAnyText = false } = {}) {
    if (activeDrag) return true;
    const types = [...(e.dataTransfer?.types ?? [])];
    if (types.includes(TRANSFER_MIME) || types.includes("application/json")) return true;
    if (allowAnyText && types.length > 0) return true;
    return false;
  }

  /* ---------------- Open / Session Restore ---------------- */

  async function openFile(itemOrId, requestedAppId) {
    const item = typeof itemOrId === "string" ? await driveGet(itemOrId).catch(() => null) : itemOrId;
    if (!item || item.trashed) {
      notify("Cannot open a missing or trashed Drive file.");
      return null;
    }

    let record;
    try {
      record = validateRecord(item.record);
      assertSizeLimit(record, item.name || "Drive file");
    } catch (err) {
      notify(err?.message || "Drive file failed validation.");
      return null;
    }

    const allowed = compatibleDestinations(record);
    let targetAppId;
    if (requestedAppId) {
      if (!isAllowedApp(requestedAppId)) {
        notify("Social apps cannot open Drive files.");
        return null;
      }
      if (!allowed.includes(requestedAppId)) {
        notify(
          `Cannot open "${item.name}" in ${appName(requestedAppId)}. Compatible destinations: ${formatDestinations(allowed)}.`,
        );
        return null;
      }
      targetAppId = requestedAppId;
    } else {
      const preferredApp = record?.data?.appId ?? record?.appId;
      targetAppId = preferredApp && allowed.includes(preferredApp) ? preferredApp : allowed[0];
      if (!targetAppId) {
        notify(`No compatible app found for "${item.name}".`);
        return null;
      }
    }

    let converted;
    try {
      converted = convertAndValidate(record, targetAppId);
    } catch (err) {
      notify(err?.message || `Could not open "${item.name}".`);
      return null;
    }

    const win = shell.open(targetAppId);
    if (!win) {
      notify(`Could not open ${appName(targetAppId)} in a window.`);
      return null;
    }
    mountWindow(win);
    registerInstance(win);

    bumpDocGen(win);
    bumpEditGen(win);
    const genBeforeWrite = getEditGen(win);
    try {
      await writeWindowRecord(win, converted, { programmatic: true });
      const native = isNativeOpen(record, converted, requestedAppId, targetAppId);
      setFileBinding(win, native ? item : null);
      if (getEditGen(win) === genBeforeWrite) {
        clearDirty(win);
      } else {
        markDirty(win);
      }
      notify(`Opened "${item.name}" in ${appName(targetAppId)}.`);
      return win;
    } catch (err) {
      notify(err?.message || `Could not load "${item.name}".`);
      return win;
    }
  }

  async function loadFile(win, fileId) {
    if (!win || !isAllowedApp(win.dataset?.appId) || !fileId) {
      return false;
    }
    mountWindow(win);
    registerInstance(win);
    delete win[TRANSIENT_LOAD_FAIL_SYM];
    try {
      await waitForWindowDoc(win);
    } catch (err) {
      win[TRANSIENT_LOAD_FAIL_SYM] = true;
      if (win.dataset) delete win.dataset.revision;
      fileMeta.delete(win);
      updateMenubarStatus(win);
      notify(err?.message || "Window is not ready for file restore.");
      return false;
    }

    let item;
    try {
      item = await driveGet(fileId);
    } catch (err) {
      win[TRANSIENT_LOAD_FAIL_SYM] = true;
      if (win.dataset) delete win.dataset.revision;
      fileMeta.delete(win);
      updateMenubarStatus(win);
      notify(err?.message || "Saved file could not be loaded right now; reference preserved.");
      return false;
    }

    if (!item || item.trashed) {
      notify("Saved file could not be restored (missing or in Recycle Bin).");
      setFileBinding(win, null);
      return false;
    }

    let converted;
    try {
      converted = convertAndValidate(item.record, win.dataset.appId);
    } catch (err) {
      notify(err?.message || `Could not restore "${item.name}".`);
      setFileBinding(win, null);
      return false;
    }

    bumpDocGen(win);
    bumpEditGen(win);
    const genBeforeWrite = getEditGen(win);
    try {
      await writeWindowRecord(win, converted, { programmatic: true });
      setFileBinding(win, item);
      if (getEditGen(win) === genBeforeWrite) {
        clearDirty(win);
      } else {
        markDirty(win);
      }
      return true;
    } catch (err) {
      win[TRANSIENT_LOAD_FAIL_SYM] = true;
      if (win.dataset) delete win.dataset.revision;
      fileMeta.delete(win);
      updateMenubarStatus(win);
      notify(err?.message || `Could not restore "${item.name}".`);
      return false;
    }
  }

  shell.loadFile = loadFile;

  let showDrivePromise = null;
  function ensureShowDrive() {
    if (!showDrivePromise) {
      showDrivePromise = import("../drive/drive-ui.js")
        .then(({ installDrive }) => {
          const proxyShell = Object.assign(Object.create(shell), { addUtility() {} });
          return installDrive(proxyShell, openFile);
        })
        .catch((err) => {
          showDrivePromise = null;
          throw err;
        });
    }
    return showDrivePromise;
  }

  function openDriveBrowser(options) {
    return ensureShowDrive()
      .then((showDrive) => {
        if (typeof showDrive === "function") return showDrive(options);
        notify("Drive is unavailable.");
        return null;
      })
      .catch((err) => {
        notify(err?.message || "Drive is unavailable.");
        return null;
      });
  }

  shell.openDrive = openDriveBrowser;
  if (typeof shell?.addUtility === "function") {
    shell.addUtility("Drive", (options) => openDriveBrowser(options));
  }

  /* ---------------- Window Menubar & Frame Lifecycle ---------------- */

  function bindFrameDocument(win, frame) {
    const winEntry = windowCleanups.get(win);
    if (!winEntry || winEntry.ac.signal.aborted) return;
    let doc;
    try {
      doc = getSameOriginDoc(win);
    } catch {
      return;
    }
    if (!doc || boundDocs.has(doc)) return;
    boundDocs.add(doc);

    winEntry.docAc?.abort();
    const docAc = new AbortController();
    winEntry.docAc = docAc;
    const docSignal = docAc.signal;

    const onDocEdit = (e) => {
      if (!win?.isConnected || !isAllowedApp(win.dataset?.appId)) return;
      if ((programmaticWriteDepth.get(win) ?? 0) > 0 && e?.isTrusted !== true) {
        return;
      }
      bumpEditGen(win);
      markDirty(win);
    };

    listenWithSignal(doc, "input", onDocEdit, { capture: true, passive: true }, docSignal);
    listenWithSignal(doc, "change", onDocEdit, { capture: true, passive: true }, docSignal);
    listenWithSignal(doc, "pointerdown", () => closeMenus(), true, docSignal);
    listenWithSignal(doc, "focusin", () => closeMenus(), true, docSignal);
    listenWithSignal(
      doc,
      "dragover",
      (e) => {
        if (!activeDrag || activeDrag.sourceWin === win) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      },
      undefined,
      docSignal,
    );
    listenWithSignal(
      doc,
      "drop",
      (e) => {
        const insideInput = Boolean(e.target?.closest?.("textarea, input, [contenteditable]"));
        if (!hasTransferSignal(e, { allowAnyText: !insideInput })) return;
        void handleDropOnWindow(win, e);
      },
      undefined,
      docSignal,
    );
  }

  function buildMenuGroup(label, items, signal) {
    const trigger = el("button", {
      type: "button",
      className: "menubar-trigger",
      textContent: label,
    });
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");

    const dropdown = el("div", { className: "app-menu-dropdown", role: "menu", hidden: true });
    for (const entry of items) {
      if (entry === "separator") {
        dropdown.append(el("hr", { className: "app-menu-sep", role: "separator" }));
        continue;
      }
      const btn = el("button", {
        type: "button",
        className: "app-menu-item",
        role: "menuitem",
        textContent: entry.label,
      });
      listenWithSignal(
        btn,
        "click",
        () => {
          closeMenus();
          void entry.action();
        },
        undefined,
        signal,
      );
      dropdown.append(btn);
    }

    const group = el("div", { className: "app-menu-group" }, trigger, dropdown);

    const openMenu = (focusFirst = false) => {
      if (openMenuGroup?.dropdown === dropdown) {
        closeMenus({ restoreFocus: true });
        return;
      }
      closeMenus();
      dropdown.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      openMenuGroup = { trigger, dropdown, group };
      if (focusFirst) dropdown.querySelector('[role="menuitem"]')?.focus();
    };

    listenWithSignal(
      trigger,
      "click",
      (e) => {
        e.stopPropagation();
        openMenu(false);
      },
      undefined,
      signal,
    );
    listenWithSignal(
      trigger,
      "keydown",
      (e) => {
        if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openMenu(true);
        }
      },
      undefined,
      signal,
    );
    listenWithSignal(
      dropdown,
      "keydown",
      (e) => {
        const menuItems = [...dropdown.querySelectorAll('[role="menuitem"]')];
        const idx = menuItems.indexOf(document.activeElement);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          menuItems[(idx + 1) % menuItems.length]?.focus();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          menuItems[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
        } else if (e.key === "Escape") {
          e.preventDefault();
          closeMenus({ restoreFocus: true });
        }
      },
      undefined,
      signal,
    );

    return group;
  }

  function mountWindow(win) {
    if (!win || mountedWindows.has(win) || !isAllowedApp(win.dataset?.appId)) return;
    const frame = win.querySelector("iframe.app-frame");
    if (!frame) return;

    injectStylesheet();
    mountedWindows.add(win);
    registerInstance(win);

    const winAc = new AbortController();
    const { signal } = winAc;
    const winEntry = { ac: winAc, docAc: null, observer: null };
    windowCleanups.set(win, winEntry);
    observeParentContainer(win.parentNode);

    const tool = getTool(win.dataset.appId);
    const fileItems = [
      { label: "New", action: () => newDocument(win) },
      ...(tool.instancePolicy === "multiple"
        ? [{ label: "New Window", action: () => shell.open(tool.id) }]
        : []),
      { label: "Open…", action: () => openDriveBrowser() },
      "separator",
      { label: "Save", action: () => saveDocument(win) },
      { label: "Save As…", action: () => saveAsDocument(win) },
    ];
    const editItems = [
      { label: "Copy", action: () => copyFromWindow(win) },
      { label: "Paste", action: () => pasteIntoWindow(win) },
      "separator",
      { label: "Open With…", action: () => openWithFromWindow(win) },
    ];

    const fileGroup = buildMenuGroup("File", fileItems, signal);
    const editGroup = buildMenuGroup("Edit", editItems, signal);
    const docStatus = el("span", { className: "menubar-doc", textContent: "Untitled" });
    const dragChip = el("button", {
      type: "button",
      className: "menubar-drag",
      draggable: true,
      textContent: "⇄ Drag",
      title: `Drag ${tool.name} data to another window`,
      ariaLabel: `Drag ${tool.name} document to another window`,
    });

    const menubar = el(
      "div",
      { className: "app-menubar", role: "menubar" },
      fileGroup,
      editGroup,
      docStatus,
      dragChip,
    );
    menubar.setAttribute("aria-label", `${tool.name} menu`);

    listenWithSignal(
      menubar,
      "keydown",
      (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const triggers = [...menubar.querySelectorAll(".menubar-trigger")];
        const current = openMenuGroup?.trigger ?? document.activeElement;
        const idx = triggers.indexOf(current);
        if (idx === -1) return;
        e.preventDefault();
        const next = triggers[(idx + (e.key === "ArrowRight" ? 1 : -1) + triggers.length) % triggers.length];
        if (openMenuGroup) {
          closeMenus();
          next.click();
          next.parentElement.querySelector('[role="menuitem"]')?.focus();
        } else {
          next.focus();
        }
      },
      undefined,
      signal,
    );

    listenWithSignal(
      dragChip,
      "dragstart",
      (e) => {
        closeMenus();
        try {
          const record = readWindowRecordSync(win);
          const envelope = {
            type: "christopia:transfer",
            version: 1,
            origin: window.location.origin,
            instanceId: win.id,
            appId: win.dataset.appId,
            record: cloneValue(record),
          };
          const raw = JSON.stringify(envelope);
          assertSizeLimit(raw, "Drag payload");
          activeDrag = { sourceWin: win, envelope };
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = "copy";
            e.dataTransfer.setData(TRANSFER_MIME, raw);
            e.dataTransfer.setData("application/json", raw);
            e.dataTransfer.setData("text/plain", raw);
          }
          toggleDropOverlays(true, win);
        } catch (err) {
          e.preventDefault();
          activeDrag = null;
          toggleDropOverlays(false);
          notify(err?.message || "Cannot drag invalid document.");
        }
      },
      undefined,
      signal,
    );

    listenWithSignal(
      dragChip,
      "dragend",
      () => {
        activeDrag = null;
        toggleDropOverlays(false);
      },
      undefined,
      signal,
    );

    const overlay = el("div", {
      className: "files-drop-overlay",
      hidden: true,
      textContent: `Drop to open in ${tool.name}`,
    });

    listenWithSignal(
      overlay,
      "dragenter",
      (e) => {
        if (activeDrag?.sourceWin === win) return;
        e.preventDefault();
        win.classList.add("files-drop-hover");
      },
      undefined,
      signal,
    );
    listenWithSignal(
      overlay,
      "dragover",
      (e) => {
        if (activeDrag?.sourceWin === win) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        win.classList.add("files-drop-hover");
      },
      undefined,
      signal,
    );
    listenWithSignal(
      overlay,
      "dragleave",
      (e) => {
        if (!overlay.contains(e.relatedTarget)) win.classList.remove("files-drop-hover");
      },
      undefined,
      signal,
    );
    listenWithSignal(overlay, "drop", (e) => void handleDropOnWindow(win, e), undefined, signal);

    listenWithSignal(
      win,
      "dragover",
      (e) => {
        if (activeDrag?.sourceWin === win) return;
        if (!hasTransferSignal(e, { allowAnyText: true })) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      },
      undefined,
      signal,
    );
    listenWithSignal(
      win,
      "drop",
      (e) => {
        if (!hasTransferSignal(e, { allowAnyText: true })) return;
        void handleDropOnWindow(win, e);
      },
      undefined,
      signal,
    );

    win.classList.add("has-menubar");
    win.insertBefore(menubar, frame);
    win.append(overlay);
    updateMenubarStatus(win);

    if (typeof MutationObserver === "function") {
      const observer = new MutationObserver(() => {
        if (win.isConnected === false) {
          unmountWindow(win);
          return;
        }
        updateMenubarStatus(win);
      });
      observer.observe(win, {
        attributes: true,
        attributeFilter: ["data-dirty", "data-file-id", "data-revision"],
      });
      winEntry.observer = observer;
    }

    listenWithSignal(frame, "load", () => bindFrameDocument(win, frame), undefined, signal);
    if (frame.contentDocument?.readyState === "complete") {
      bindFrameDocument(win, frame);
    }
  }

  /* ---------------- Global Event Listeners ---------------- */

  const onAstraOpen = (e) => {
    const win =
      e.detail?.win ??
      (typeof Element !== "undefined" && e.detail instanceof Element ? e.detail : null);
    const openTool = win ? getTool(win.dataset?.appId) : null;
    if (openTool) preloadDocsForCategory(openTool.category);
    mountWindow(win);
  };
  const onAstraChange = () => pruneDetachedWindows();
  const onDocPointerDown = (e) => {
    if (openMenuGroup && !openMenuGroup.group.contains(e.target)) {
      closeMenus();
    }
  };
  const onDocKeyDown = (e) => {
    if (e.key !== "Escape") return;
    if (openDialog) {
      e.preventDefault();
      dismissDialog(null);
      return;
    }
    if (openMenuGroup) {
      e.preventDefault();
      closeMenus({ restoreFocus: true });
    }
  };
  const onWindowBlur = () => closeMenus();

  document.addEventListener("astra:open", onAstraOpen);
  document.addEventListener("astra:change", onAstraChange);
  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown, true);
  window.addEventListener("blur", onWindowBlur);

  for (const win of shell.apps()) {
    mountWindow(win);
  }

  cleanupInstall = () => {
    document.removeEventListener("astra:open", onAstraOpen);
    document.removeEventListener("astra:change", onAstraChange);
    document.removeEventListener("pointerdown", onDocPointerDown, true);
    document.removeEventListener("keydown", onDocKeyDown, true);
    window.removeEventListener("blur", onWindowBlur);
    for (const win of [...windowCleanups.keys()]) unmountWindow(win);
    for (const observer of observers) observer.disconnect();
    observers.clear();
    dismissDialog(null);
    closeMenus();
    cleanupInstall = null;
  };
}
