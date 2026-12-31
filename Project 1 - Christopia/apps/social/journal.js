import { isPlainObject, isValidVault, isValidConflictStore } from "../../shared/contracts/journal-vault.js";
import { pageContentSignature, snapshotPageMap, changedPageIds } from "./journal-snapshots.js";
// Private Journal page: Notion-style block editor over an encrypted vault.
// Vault in storage.js ("journal-vault"): {salt: base64, iterations, check: {iv, data}, pages: {iv, data}}.
// `check` is encryptJSON(key, "christopia") so a wrong password fails fast and clearly.
// Decrypted pages: [{id, parentId, order, icon, title, blocks: [{id, type, text, html?, checked?, body?, open?}],
//                    favorite, trashed, createdAt, updatedAt}]
import { el } from "../../shared/components/dom.js";
import { loadScriptOnce, loadStylesheetOnce } from "../../core/networking/vendor-loader.js";
import { isConflictError, loadRecord, saveRecord } from "../../core/storage/storage.js";

const KATEX_CSS_URL = new URL("../../vendor/katex/katex.min.css", import.meta.url).href;
const KATEX_JS_URL = new URL("../../vendor/katex/katex.min.js", import.meta.url).href;
let katexLoadPromise = null;

function ensureKatexLoaded() {
  if (typeof globalThis.katex !== "undefined") return Promise.resolve(true);
  if (!katexLoadPromise) {
    katexLoadPromise = Promise.all([
      loadStylesheetOnce(KATEX_CSS_URL),
      loadScriptOnce(KATEX_JS_URL),
    ])
      .then(() => typeof globalThis.katex !== "undefined")
      .catch(() => {
        katexLoadPromise = null;
        return false;
      });
  }
  return katexLoadPromise;
}
import {
  deriveKey,
  encryptJSON,
  decryptJSON,
  markdownShortcut,
  buildPageTree,
  searchPages,
  relativeTime,
  toBase64,
  fromBase64,
  PBKDF2_ITERATIONS,
} from "./social-lib.js";

const AUTO_LOCK_MS = 10 * 60 * 1000; // lock after 10 minutes without input
const $ = (id) => document.getElementById(id);
const ICONS = ["📄", "📓", "📐", "💻", "🧪", "🎮", "🎵", "⭐", "💡", "📅", "🌊", "🍄"];
const LABELS = {
  text: "Text",
  h1: "Heading 1",
  h2: "Heading 2",
  h3: "Heading 3",
  todo: "To-do",
  bullet: "Bulleted list item",
  number: "Numbered list item",
  toggle: "Toggle",
  quote: "Quote",
  callout: "Callout",
  code: "Code",
  math: "Math equation (LaTeX)",
};
const LIST_TYPES = new Set(["bullet", "number", "todo"]);
const PLAIN_TYPES = new Set(["code", "math"]); // stored as plain text, no formatting
const VALID_BLOCK_TYPES = new Set([...Object.keys(LABELS), "divider"]);

// Key and pages exist only in memory while unlocked; lock() drops them.
let key = null;
let vault = null; // salt / iterations / check: not secret, kept to rewrite the vault on save
let vaultRevision = null;
let setupRevision = null;
let pages = [];
let currentId = null;
let trashMode = false;
const expanded = new Set(); // page ids whose children show in the sidebar
let lastActivity = Date.now();
let lockEpoch = 0; // incremented on lock/suspend/pagehide so an in-flight unlock/setup cannot open afterward
let autoLockTimer = null;
let listeners = null;
let conflictCopyId = null;
let syncedPageSnapshots = new Map();
let pendingPagehideLock = false;
let pendingRecoveryDraft = null; // holds ONLY encrypted ciphertext + vault metadata, never plaintext
let stashingDraft = null;

const current = () => pages.find((p) => p.id === currentId);
const newBlock = (type = "text", text = "") => ({ id: crypto.randomUUID(), type, text });

function normalizeBlock(raw) {
  if (!isPlainObject(raw)) return null;
  const type = typeof raw.type === "string" && VALID_BLOCK_TYPES.has(raw.type) ? raw.type : "text";
  const id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : crypto.randomUUID();
  if (type === "divider") return { id, type };
  const block = {
    id,
    type,
    text: typeof raw.text === "string" ? raw.text : "",
  };
  if (typeof raw.html === "string" && !PLAIN_TYPES.has(type)) {
    block.html = raw.html;
  }
  if (type === "todo") {
    block.checked = Boolean(raw.checked);
  }
  if (type === "toggle") {
    block.body = typeof raw.body === "string" ? raw.body : "";
    block.open = Boolean(raw.open);
  }
  return block;
}

function normalizePages(rawPages) {
  if (!Array.isArray(rawPages)) throw new Error("Invalid pages");
  const now = Date.now();
  const seenIds = new Set();
  const normalized = [];
  for (let i = 0; i < rawPages.length; i++) {
    const raw = rawPages[i];
    if (!isPlainObject(raw)) continue;
    let id = typeof raw.id === "string" && raw.id.length > 0 ? raw.id : crypto.randomUUID();
    if (seenIds.has(id)) id = crypto.randomUUID();
    seenIds.add(id);
    const blocks = Array.isArray(raw.blocks) ? raw.blocks.map(normalizeBlock).filter(Boolean) : [];
    normalized.push({
      id,
      parentId: typeof raw.parentId === "string" && raw.parentId.length > 0 ? raw.parentId : null,
      order: Number.isFinite(raw.order) ? raw.order : i,
      icon: typeof raw.icon === "string" && raw.icon.length > 0 ? raw.icon : "📄",
      title: typeof raw.title === "string" ? raw.title : "",
      blocks,
      favorite: Boolean(raw.favorite),
      trashed: Boolean(raw.trashed),
      createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
      updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
    });
  }
  const byId = new Map(normalized.map((p) => [p.id, p]));
  for (const page of normalized) {
    if (page.parentId === null) continue;
    if (!byId.has(page.parentId) || page.parentId === page.id) {
      page.parentId = null;
      continue;
    }
    const path = new Set([page.id]);
    let cur = byId.get(page.parentId);
    while (cur) {
      if (path.has(cur.id)) {
        page.parentId = null;
        break;
      }
      path.add(cur.id);
      cur = cur.parentId !== null ? byId.get(cur.parentId) : null;
    }
  }
  return normalized;
}

/* ---------------- Lock, unlock, save ---------------- */

function stopTimers() {
  clearTimeout(saveTimer);
  saveTimer = null;
  clearInterval(autoLockTimer);
  autoLockTimer = null;
}

function startAutoLockTimer() {
  clearInterval(autoLockTimer);
  autoLockTimer = setInterval(() => {
    if (key && Date.now() - lastActivity > AUTO_LOCK_MS) lock();
  }, 30_000);
}

function clearLockInputs() {
  for (const id of ["unlock-password", "setup-password", "setup-confirm"]) {
    const input = $(id);
    if (!input) continue;
    input.value = "";
    input.defaultValue = "";
  }
}

function clearDecryptedDom({ showLock = false, hadVault = !!vault } = {}) {
  for (const id of ["blocks", "page-tree", "favorite-list", "breadcrumb"]) {
    $(id)?.replaceChildren();
  }
  for (const id of ["page-title", "page-search"]) {
    const input = $(id);
    if (!input) continue;
    input.value = "";
    input.defaultValue = "";
  }
  if ($("page-meta")) $("page-meta").textContent = "";
  if ($("page-icon")) $("page-icon").textContent = "📄";
  if ($("save-status")) $("save-status").textContent = "";
  if ($("favorite-toggle")) {
    $("favorite-toggle").setAttribute("aria-pressed", "false");
    $("favorite-toggle").textContent = "☆ Favorite";
  }
  if ($("open-trash")) $("open-trash").setAttribute("aria-pressed", "false");
  clearLockInputs();
  closeSlashMenu();
  try {
    (document.getSelection?.() ?? globalThis.getSelection?.())?.removeAllRanges?.();
  } catch {
    /* ignore selection clearing failures */
  }
  if (showLock) {
    if ($("setup-form")) $("setup-form").hidden = hadVault;
    if ($("unlock-form")) $("unlock-form").hidden = !hadVault;
    if ($("journal-app")) $("journal-app").hidden = true;
    if ($("journal-lock")) $("journal-lock").hidden = false;
  }
}

function clearDecryptedState({ showLock = false } = {}) {
  const hadVault = !!vault;
  stopTimers();
  key = null;
  vault = null;
  vaultRevision = null;
  pages = [];
  currentId = null;
  trashMode = false;
  dirty = false;
  lastSaveError = null;
  conflictCopyId = null;
  syncedPageSnapshots.clear();
  pendingPagehideLock = false;
  expanded.clear();
  slashRow = null;
  saving = Promise.resolve();
  pendingSaves = 0;
  savingInFlight = false;
  clearDecryptedDom({ showLock, hadVault });
}

/** Show #setup-form only when no vault exists; never offer setup over a damaged or blocked journal. */
async function showLockScreen({ focus = true, preserveError = false } = {}) {
  const [vaultRec, conflictRec] = await Promise.all([
    loadRecord("journal-vault", null, { validate: isValidVault }),
    loadRecord("journal-conflict", [], { validate: isValidConflictStore }),
  ]);
  if (key) return;
  const status = vaultRec.status;
  setupRevision = status === "missing" ? vaultRec.revision : null;
  const canSetup = status === "missing";
  const canUnlock = status === "ok";
  $("setup-form").hidden = !canSetup;
  $("unlock-form").hidden = !canUnlock;
  $("journal-app").hidden = true;
  $("journal-lock").hidden = false;

  if (!preserveError) {
    if (status === "corrupt" || status === "invalid") {
      $("lock-error").textContent =
        "The saved journal data is damaged and can't be read. Setup is disabled so your existing data isn't overwritten.";
    } else if (status === "blocked") {
      $("lock-error").textContent =
        "Browser storage is blocked (private mode?), so a journal can't be loaded or saved here.";
    } else if (status === "ok" && pendingRecoveryDraft) {
      $("lock-error").textContent =
        pendingRecoveryDraft.lastSaveError === "conflict"
          ? "Journal was updated in another tab and locked. Unlock to recover your encrypted unsaved draft."
          : pendingRecoveryDraft.lastSaveError === "conflict-damaged"
            ? "Local conflict recovery copy is damaged; your journal was locked. Unlock to recover your encrypted unsaved draft."
            : "Your last edit could not be saved locally. Unlock to recover your unsaved draft.";
    } else if (status === "ok" && conflictRec.status === "ok" && conflictRec.data.length > 0) {
      $("lock-error").textContent =
        "An encrypted conflicting draft copy is saved locally. Unlock to recover it.";
    } else if (
      status === "ok" &&
      (conflictRec.status === "corrupt" || conflictRec.status === "invalid")
    ) {
      $("lock-error").textContent =
        "A local conflict recovery copy is damaged and was preserved. Unlock to open your journal.";
    } else if (status === "missing" && conflictRec.status === "ok" && conflictRec.data.length > 0) {
      $("lock-error").textContent =
        "Existing journal metadata is missing, but an encrypted recovery copy exists in this browser.";
    } else {
      $("lock-error").textContent = "";
    }
  }

  if (focus && (canSetup || canUnlock)) {
    const targetId = canUnlock ? "unlock-password" : "setup-password";
    const focusInput = () => {
      if (key) return;
      const input = $(targetId);
      if (input && !$("journal-lock")?.hidden) input.focus();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(focusInput);
    } else {
      focusInput();
    }
  }
}

/** Run a slow key derivation with the form's button disabled and a message. */
async function busy(form, message, work) {
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  $("lock-error").textContent = message;
  try {
    return await work();
  } finally {
    button.disabled = false;
  }
}

/** First run: passwords match + length >= 8; random salt; derive key; save an empty vault. */
async function setup(password, confirm) {
  clearLockInputs(); // don't leave passwords in DOM inputs during PBKDF2 or on error
  if (password.length < 8) return void ($("lock-error").textContent = "Use at least 8 characters.");
  if (password !== confirm)
    return void ($("lock-error").textContent = "The two passwords don't match.");
  const myEpoch = lockEpoch;
  await busy($("setup-form"), "Creating your journal…", async () => {
    const existing = await loadRecord("journal-vault", null, { validate: isValidVault });
    if (existing.status !== "missing") {
      clearLockInputs();
      await showLockScreen({ preserveError: existing.status === "ok" });
      if (existing.status === "ok") {
        $("lock-error").textContent =
          "A journal already exists (created in another tab or window). Unlock it instead.";
      }
      return;
    }
    const expectedRev = setupRevision ?? existing.revision;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const k = await deriveKey(password, salt);
    if (myEpoch !== lockEpoch) {
      clearLockInputs();
      $("lock-error").textContent = "";
      return;
    }
    const fresh = {
      salt: toBase64(salt),
      iterations: PBKDF2_ITERATIONS,
      check: await encryptJSON(k, "christopia"),
    };
    const initialPages = [welcomePage()];
    fresh.pages = await encryptJSON(k, initialPages);
    if (myEpoch !== lockEpoch) {
      clearLockInputs();
      $("lock-error").textContent = "";
      return;
    }
    let savedRev;
    try {
      ({ revision: savedRev } = await saveRecord("journal-vault", fresh, expectedRev));
    } catch (err) {
      pages = [];
      if (isConflictError(err)) {
        clearLockInputs();
        await showLockScreen({ preserveError: true });
        $("lock-error").textContent =
          "A journal was already created in another tab or window. Unlock it instead.";
        return;
      }
      $("lock-error").textContent =
        "Not saved: this browser isn't letting the page store anything (private mode?).";
      return;
    }
    $("setup-form").reset();
    clearLockInputs();
    if (myEpoch !== lockEpoch) {
      pages = [];
      await showLockScreen({ focus: false });
      $("lock-error").textContent = "";
      return;
    }
    pendingRecoveryDraft = null;
    pages = initialPages;
    openApp(k, fresh, savedRev);
  });
}

function mergeConflictDraft(targetPages, draftPages, changedIds) {
  if (!Array.isArray(draftPages)) return [];
  const existingById = new Map(
    targetPages.filter((p) => p && typeof p.id === "string").map((p) => [p.id, p]),
  );
  const changedSet = Array.isArray(changedIds) ? new Set(changedIds) : null;
  const candidates = draftPages.filter(
    (p) => isPlainObject(p) && typeof p.id === "string" && (!changedSet || changedSet.has(p.id)),
  );
  const added = [];
  const idRemap = new Map();
  let nextOrder = Math.max(0, ...targetPages.map((p) => (Number.isFinite(p?.order) ? p.order : 0)));

  for (const rp of candidates) {
    const existing = existingById.get(rp.id);
    if (existing && pageContentSignature(existing) === pageContentSignature(rp)) continue;
    const newId = crypto.randomUUID();
    idRemap.set(rp.id, newId);
    nextOrder += 1;
    const baseTitle = typeof rp.title === "string" ? rp.title : "";
    const title = existing
      ? `${baseTitle || "Untitled"} (Recovered draft)`
      : baseTitle;
    const copy = {
      ...structuredClone(rp),
      id: newId,
      parentId: existing ? existing.parentId : (rp.parentId ?? null),
      order: nextOrder,
      icon: typeof rp.icon === "string" ? rp.icon : "📄",
      title,
      blocks: Array.isArray(rp.blocks) && rp.blocks.length ? structuredClone(rp.blocks) : [newBlock()],
      favorite: Boolean(rp.favorite),
      trashed: existing ? Boolean(rp.trashed) : false,
    };
    added.push(copy);
  }

  const knownIds = new Set([...existingById.keys(), ...added.map((p) => p.id)]);
  for (const copy of added) {
    if (copy.parentId && idRemap.has(copy.parentId)) {
      copy.parentId = idRemap.get(copy.parentId);
    } else if (copy.parentId && !knownIds.has(copy.parentId)) {
      copy.parentId = null;
    }
    targetPages.push(copy);
  }
  return added;
}

async function removeConflictEntries(consumedIds) {
  if (!consumedIds.length) return;
  const dropSet = new Set(consumedIds);
  for (let attempt = 0; attempt < 4; attempt++) {
    const rec = await loadRecord("journal-conflict", [], { validate: isValidConflictStore });
    if (rec.status !== "ok") return;
    const remaining = rec.data.filter((entry) => !dropSet.has(entry.id));
    if (remaining.length === rec.data.length) return;
    try {
      await saveRecord("journal-conflict", remaining, rec.revision);
      return;
    } catch (err) {
      if (!isConflictError(err) || attempt === 3) return;
    }
  }
}

/** Derive the key, decrypt `check` (catch -> "Wrong password"), decrypt pages + any encrypted conflict drafts, open the app. */
async function unlock(password) {
  clearLockInputs(); // don't leave it in the DOM either way
  const myEpoch = lockEpoch;
  await busy($("unlock-form"), "Unlocking…", async () => {
    if (stashingDraft) {
      try {
        await stashingDraft;
      } catch {
        /* ignore stash errors */
      }
      if (myEpoch !== lockEpoch) {
        $("lock-error").textContent = "";
        return;
      }
    }
    const { data: stored, revision, status } = await loadRecord("journal-vault", null, {
      validate: isValidVault,
    });
    if (status !== "ok") return showLockScreen();
    let k;
    try {
      k = await deriveKey(
        password,
        fromBase64(stored.salt),
        stored.iterations ?? PBKDF2_ITERATIONS,
      );
    } catch {
      $("lock-error").textContent = "The saved journal metadata is damaged and can't be read.";
      return;
    }
    if (myEpoch !== lockEpoch) {
      $("lock-error").textContent = "";
      return;
    }
    try {
      if ((await decryptJSON(k, stored.check)) !== "christopia") {
        throw new Error("Invalid check");
      }
    } catch {
      $("lock-error").textContent = "Wrong password.";
      $("unlock-password").focus();
      return;
    }
    let decryptedPages;
    try {
      const decrypted = await decryptJSON(k, stored.pages);
      decryptedPages = normalizePages(decrypted);
    } catch {
      $("lock-error").textContent =
        "Your password is right, but the saved pages are damaged and can't be read.";
      return;
    }
    if (myEpoch !== lockEpoch) {
      decryptedPages = null;
      $("lock-error").textContent = "";
      return;
    }

    let activeVault = stored;
    let activeRevision = revision;
    const conflictRec = await loadRecord("journal-conflict", [], {
      validate: isValidConflictStore,
    });
    if (myEpoch !== lockEpoch) {
      decryptedPages = null;
      $("lock-error").textContent = "";
      return;
    }

    const decryptedDrafts = [];
    let redundantIds = [];
    let undecryptableCount = 0;

    if (conflictRec.status === "ok" && conflictRec.data.length > 0) {
      for (const entry of conflictRec.data) {
        try {
          const sameParams =
            entry.salt === stored.salt &&
            (entry.iterations ?? PBKDF2_ITERATIONS) === (stored.iterations ?? PBKDF2_ITERATIONS);
          const entryKey = sameParams
            ? k
            : await deriveKey(
                password,
                fromBase64(entry.salt),
                entry.iterations ?? PBKDF2_ITERATIONS,
              );
          if (myEpoch !== lockEpoch) {
            decryptedPages = null;
            $("lock-error").textContent = "";
            return;
          }
          const payload = await decryptJSON(entryKey, entry.payload);
          if (isPlainObject(payload) && Array.isArray(payload.pages)) {
            decryptedDrafts.push({
              id: entry.id,
              payload: {
                ...payload,
                pages: normalizePages(payload.pages),
              },
            });
          } else {
            undecryptableCount += 1;
          }
        } catch {
          undecryptableCount += 1;
        }
      }
    }
    if (myEpoch !== lockEpoch) {
      decryptedPages = null;
      $("lock-error").textContent = "";
      return;
    }

    let inMemoryDraft = null;
    if (pendingRecoveryDraft) {
      try {
        const sameDraftParams =
          pendingRecoveryDraft.vault.salt === stored.salt &&
          (pendingRecoveryDraft.vault.iterations ?? PBKDF2_ITERATIONS) ===
            (stored.iterations ?? PBKDF2_ITERATIONS);
        const draftKey = sameDraftParams
          ? k
          : await deriveKey(
              password,
              fromBase64(pendingRecoveryDraft.vault.salt),
              pendingRecoveryDraft.vault.iterations ?? PBKDF2_ITERATIONS,
            );
        if (myEpoch !== lockEpoch) {
          decryptedPages = null;
          $("lock-error").textContent = "";
          return;
        }
        if ((await decryptJSON(draftKey, pendingRecoveryDraft.vault.check)) !== "christopia") {
          throw new Error("Invalid draft check");
        }
        const draftPayload = await decryptJSON(draftKey, pendingRecoveryDraft.payload);
        if (myEpoch !== lockEpoch) {
          decryptedPages = null;
          $("lock-error").textContent = "";
          return;
        }
        if (isPlainObject(draftPayload) && Array.isArray(draftPayload.pages)) {
          inMemoryDraft = {
            pages: normalizePages(draftPayload.pages),
            changedIds: Array.isArray(draftPayload.changedIds) ? draftPayload.changedIds : null,
            currentId: typeof draftPayload.currentId === "string" ? draftPayload.currentId : null,
            vaultRevision: pendingRecoveryDraft.vaultRevision,
            lastSaveError: pendingRecoveryDraft.lastSaveError,
          };
        }
      } catch {
        // Different password or invalid draft check/payload; do not merge into this vault.
      }
    }

    const buildMergedPages = (basePages, baseRevision) => {
      if (
        inMemoryDraft &&
        baseRevision === inMemoryDraft.vaultRevision &&
        decryptedDrafts.length === 0
      ) {
        return {
          workingPages: structuredClone(inMemoryDraft.pages),
          addedPages: [],
          consumed: [],
          redundant: [],
          restoredDirect: true,
        };
      }
      const merged = structuredClone(basePages);
      const addedPages = [];
      const consumed = [];
      const redundant = [];
      for (const draft of decryptedDrafts) {
        const added = mergeConflictDraft(merged, draft.payload.pages, draft.payload.changedIds);
        if (added.length > 0) {
          addedPages.push(...added);
          consumed.push(draft.id);
        } else {
          redundant.push(draft.id);
        }
      }
      let restoredDirect = false;
      if (inMemoryDraft) {
        const added = mergeConflictDraft(merged, inMemoryDraft.pages, inMemoryDraft.changedIds);
        if (added.length > 0) {
          addedPages.push(...added);
          restoredDirect = true;
        }
      }
      return { workingPages: merged, addedPages, consumed, redundant, restoredDirect };
    };

    let recoveredPages = [];
    let restoredDirect = false;
    let consumedIds = [];
    if (decryptedDrafts.length > 0 || inMemoryDraft) {
      let mergeResult = buildMergedPages(decryptedPages, activeRevision);
      recoveredPages = mergeResult.addedPages;
      restoredDirect = mergeResult.restoredDirect;
      consumedIds = mergeResult.consumed;
      redundantIds = [...mergeResult.redundant];

      if (recoveredPages.length > 0 || restoredDirect) {
        let savedMerged = false;
        let workingPages = mergeResult.workingPages;
        for (let attempt = 0; attempt < 4; attempt++) {
          if (myEpoch !== lockEpoch) {
            decryptedPages = null;
            $("lock-error").textContent = "";
            return;
          }
          try {
            const encrypted = { ...activeVault, pages: await encryptJSON(k, workingPages) };
            if (myEpoch !== lockEpoch) {
              decryptedPages = null;
              $("lock-error").textContent = "";
              return;
            }
            const saved = await saveRecord("journal-vault", encrypted, activeRevision);
            activeVault = encrypted;
            activeRevision = saved.revision;
            decryptedPages = workingPages;
            savedMerged = true;
            break;
          } catch (err) {
            if (!isConflictError(err) || attempt === 3) break;
            const reloaded = await loadRecord("journal-vault", null, { validate: isValidVault });
            if (myEpoch !== lockEpoch) {
              decryptedPages = null;
              $("lock-error").textContent = "";
              return;
            }
            if (reloaded.status !== "ok") break;
            try {
              const latestKey =
                reloaded.data.salt === stored.salt &&
                (reloaded.data.iterations ?? PBKDF2_ITERATIONS) ===
                  (stored.iterations ?? PBKDF2_ITERATIONS)
                  ? k
                  : await deriveKey(
                      password,
                      fromBase64(reloaded.data.salt),
                      reloaded.data.iterations ?? PBKDF2_ITERATIONS,
                    );
              if (myEpoch !== lockEpoch) {
                decryptedPages = null;
                $("lock-error").textContent = "";
                return;
              }
              if ((await decryptJSON(latestKey, reloaded.data.check)) !== "christopia") {
                break;
              }
              const latestPages = normalizePages(await decryptJSON(latestKey, reloaded.data.pages));
              k = latestKey;
              activeVault = reloaded.data;
              activeRevision = reloaded.revision;
              mergeResult = buildMergedPages(latestPages, activeRevision);
              workingPages = mergeResult.workingPages;
              recoveredPages = mergeResult.addedPages;
              restoredDirect = mergeResult.restoredDirect;
              consumedIds = mergeResult.consumed;
              redundantIds = [...mergeResult.redundant];
            } catch {
              break;
            }
          }
        }

        if (savedMerged) {
          if (inMemoryDraft) pendingRecoveryDraft = null;
          if (myEpoch !== lockEpoch) {
            decryptedPages = null;
            $("lock-error").textContent = "";
            return;
          }
          await removeConflictEntries([...consumedIds, ...redundantIds]);
        } else {
          // Keep journal-conflict intact so nothing is discarded; keep merged edits dirty in memory.
          if (inMemoryDraft) pendingRecoveryDraft = null;
          decryptedPages = workingPages;
          if (myEpoch !== lockEpoch) {
            decryptedPages = null;
            $("lock-error").textContent = "";
            return;
          }
          pages = decryptedPages;
          openApp(k, activeVault, activeRevision);
          dirty = true;
          lastSaveError = inMemoryDraft?.lastSaveError ?? "storage";
          if (recoveredPages[0]) openPage(recoveredPages[0].id);
          else if (inMemoryDraft?.currentId && pages.some((p) => p.id === inMemoryDraft.currentId)) {
            openPage(inMemoryDraft.currentId);
          }
          setSaveStatus("Recovered draft locally, but not saved (storage full or blocked)");
          return;
        }
      } else if (redundantIds.length > 0) {
        if (myEpoch !== lockEpoch) {
          decryptedPages = null;
          $("lock-error").textContent = "";
          return;
        }
        await removeConflictEntries(redundantIds);
      }
    }

    if (myEpoch !== lockEpoch) {
      decryptedPages = null;
      $("lock-error").textContent = "";
      return;
    }

    if (inMemoryDraft) pendingRecoveryDraft = null;
    pages = decryptedPages;
    openApp(k, activeVault, activeRevision);
    if (recoveredPages.length > 0) {
      openPage(recoveredPages[0].id);
      setSaveStatus(
        undecryptableCount > 0
          ? "Recovered conflicting draft (another local copy could not be unlocked)"
          : "Recovered conflicting draft",
      );
    } else if (restoredDirect) {
      if (inMemoryDraft?.currentId && pages.some((p) => p.id === inMemoryDraft.currentId)) {
        openPage(inMemoryDraft.currentId);
      }
      setSaveStatus("Recovered unsaved draft");
    } else if (conflictRec.status === "corrupt" || conflictRec.status === "invalid") {
      setSaveStatus("Saved (local conflict recovery copy is damaged)");
    } else if (undecryptableCount > 0) {
      setSaveStatus("Saved (a local conflict copy needed a different password)");
    }
  });
}

function openApp(k, v, revision) {
  key = k;
  vault = v;
  vaultRevision = revision;
  conflictCopyId = null;
  syncedPageSnapshots = snapshotPageMap(pages);
  pendingPagehideLock = false;
  dirty = false;
  lastSaveError = null;
  trashMode = false;
  lastActivity = Date.now();
  $("lock-error").textContent = "";
  $("journal-lock").hidden = true;
  $("journal-app").hidden = false;
  setSaveStatus("Saved");
  startAutoLockTimer();
  const first = pages.find((p) => !p.trashed) ?? addPage(null);
  openPage(first.id);
}

async function stashPendingRecoveryDraft(
  k = key,
  v = vault,
  snapshotPages = pages,
  snapshotChangedIds = null,
  snapshotRevision = vaultRevision,
  snapshotCurrentId = currentId,
  snapshotError = lastSaveError,
) {
  if (!k || !v || !Array.isArray(snapshotPages)) return false;
  try {
    const changedIds = snapshotChangedIds ?? changedPageIds(snapshotPages, syncedPageSnapshots);
    const payload = await encryptJSON(k, {
      pages: snapshotPages,
      changedIds,
      currentId: snapshotCurrentId,
    });
    pendingRecoveryDraft = {
      payload,
      vault: {
        salt: v.salt,
        iterations: v.iterations ?? PBKDF2_ITERATIONS,
        check: structuredClone(v.check),
      },
      vaultRevision: snapshotRevision,
      lastSaveError: snapshotError,
    };
    return true;
  } catch {
    return false;
  }
}

let saveTimer = null;
let saving = Promise.resolve();
let pendingSaves = 0;
let savingInFlight = false;
let locking = null;
let dirty = false;
let lastSaveError = null;

/** Drop key + pages from memory, clear the editor DOM, show the lock screen. Always locks cleanly. */
async function lock({ focus = true } = {}) {
  if (locking) return locking;
  locking = (async () => {
    lockEpoch++;
    if (!key) {
      clearLockInputs();
      stopTimers();
      return true;
    }
    if ($("blocks")?.children.length) syncFromDom();
    if (dirty) lastSaveError = null;
    await flush(); // save the last edits while we still have the key
    while (dirty && key && !lastSaveError) {
      await flush();
    }
    if (dirty && key) {
      // Encrypt the unsaved draft with the active key before dropping decrypted plaintext & key.
      const stashed = await stashPendingRecoveryDraft(
        key,
        vault,
        structuredClone(pages),
        changedPageIds(pages, syncedPageSnapshots),
        vaultRevision,
        currentId,
        lastSaveError ?? "storage",
      );
      clearDecryptedState({ showLock: true });
      await showLockScreen({ focus });
      if (!stashed && $("lock-error")) {
        $("lock-error").textContent =
          "Your journal was locked, but the last unsaved edit could not be preserved.";
      }
      return true;
    }
    clearDecryptedState({ showLock: true });
    await showLockScreen({ focus });
    return true;
  })();
  try {
    return await locking;
  } finally {
    locking = null;
  }
}

/** Suspend / close hook for the Astra desktop shell: returns true when safely locked, false if open. */
export async function christopiaSuspend() {
  return lock();
}

export { christopiaSuspend as christopiaClose };

const host = typeof window !== "undefined" ? window : globalThis;
host.christopiaSuspend = christopiaSuspend;
host.christopiaClose = christopiaSuspend;

function setSaveStatus(text) {
  $("save-status").textContent = text;
}

/** Mark the open page edited and save ~500 ms after the last change. */
function touch() {
  const page = current();
  if (page) page.updatedAt = Date.now();
  $("page-meta").textContent = "Edited just now";
  dirty = true;
  lastSaveError = null;
  setSaveStatus("Saving…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 500);
}

/** Encrypt and save all pages now (queued so two saves never interleave). */
function flush() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!dirty || !key) return saving;
  dirty = false;
  lastSaveError = null;
  pendingSaves += 1;
  savingInFlight = true;
  const [k, v, snapshot, changedIds] = [
    key,
    vault,
    structuredClone(pages),
    changedPageIds(pages, syncedPageSnapshots),
  ];
  saving = saving.catch(() => {}).then(() => persist(k, v, snapshot, changedIds));
  return saving;
}

async function saveConflictDraft(k, v, snapshot, changedIds) {
  const payload = await encryptJSON(k, {
    savedAt: Date.now(),
    pages: snapshot,
    changedIds,
  });
  if (key !== k) return;
  const entryId = conflictCopyId ?? crypto.randomUUID();
  const entry = {
    id: entryId,
    salt: v.salt,
    iterations: v.iterations ?? PBKDF2_ITERATIONS,
    payload,
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    const existing = await loadRecord("journal-conflict", [], { validate: isValidConflictStore });
    if (existing.status === "corrupt" || existing.status === "invalid") {
      const err = new Error("Conflict recovery store is damaged.");
      err.code = "CONFLICT_STORE_DAMAGED";
      throw err;
    }
    if (existing.status === "blocked") {
      throw new Error("Storage blocked");
    }
    const base = existing.status === "ok" ? existing.data : [];
    const next = [...base.filter((item) => item.id !== entryId), entry];
    try {
      await saveRecord("journal-conflict", next, existing.revision);
      if (key === k) conflictCopyId = entryId;
      return;
    } catch (err) {
      if (!isConflictError(err) || attempt === 3) throw err;
    }
  }
}

/** Encrypt and save; #save-status "Saved" / recovery / error message. */
async function persist(k, v, snapshot, changedIds) {
  try {
    if (key !== k) return;
    if (conflictCopyId) {
      await saveConflictDraft(k, v, snapshot, changedIds);
      if (key === k) {
        lastSaveError = null;
        if (!dirty) {
          setSaveStatus(
            "Updated in another tab; draft saved to encrypted recovery copy. Lock and unlock to recover.",
          );
        }
      }
      return;
    }

    const encrypted = { ...v, pages: await encryptJSON(k, snapshot) };
    if (key !== k) return;
    const { revision } = await saveRecord("journal-vault", encrypted, vaultRevision);
    if (key === k) {
      vaultRevision = revision;
      syncedPageSnapshots = snapshotPageMap(snapshot);
      lastSaveError = null;
      if (!dirty) setSaveStatus("Saved");
    }
  } catch (err) {
    if (key !== k) return;
    if (isConflictError(err)) {
      try {
        await saveConflictDraft(k, v, snapshot, changedIds);
        if (key === k) {
          lastSaveError = null;
          if (!dirty) {
            setSaveStatus(
              "Updated in another tab; draft saved to encrypted recovery copy. Lock and unlock to recover.",
            );
          }
        }
      } catch (recoveryErr) {
        if (key === k) {
          dirty = true;
          if (recoveryErr?.code === "CONFLICT_STORE_DAMAGED") {
            lastSaveError = "conflict-damaged";
            setSaveStatus("Not saved (updated in another tab; recovery copy is damaged)");
          } else {
            lastSaveError = "conflict";
            setSaveStatus("Not saved (journal updated in another tab or window)");
          }
        }
      }
    } else if (err?.code === "CONFLICT_STORE_DAMAGED") {
      dirty = true;
      lastSaveError = "conflict-damaged";
      setSaveStatus("Not saved (local conflict recovery copy is damaged)");
    } else {
      dirty = true; // try again on the next edit
      lastSaveError = "storage";
      setSaveStatus("Not saved (storage full or blocked)");
    }
  } finally {
    pendingSaves = Math.max(0, pendingSaves - 1);
    savingInFlight = pendingSaves > 0;
    if (pendingPagehideLock && !savingInFlight && !locking && key === k) {
      if (!dirty) {
        const hasCopy = conflictCopyId !== null;
        clearDecryptedState({ showLock: true });
        if (hasCopy && $("lock-error")) {
          $("lock-error").textContent =
            "An encrypted conflicting draft copy is saved locally. Unlock to recover it.";
        }
      } else {
        const draftKey = key;
        const draftVault = vault;
        const draftPages = structuredClone(pages);
        const draftChangedIds = changedPageIds(pages, syncedPageSnapshots);
        const draftRevision = vaultRevision;
        const draftCurrentId = currentId;
        const draftError = lastSaveError ?? "storage";
        clearDecryptedState({ showLock: true });
        const stashTask = (async () => {
          await stashPendingRecoveryDraft(
            draftKey,
            draftVault,
            draftPages,
            draftChangedIds,
            draftRevision,
            draftCurrentId,
            draftError,
          );
          await showLockScreen({ focus: false });
        })();
        stashingDraft = stashTask;
        void stashTask.finally(() => {
          if (stashingDraft === stashTask) stashingDraft = null;
        });
      }
    }
  }
}

/* ---------------- Pages and sidebar ---------------- */

function welcomePage() {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    parentId: null,
    order: 0,
    icon: "📓",
    title: "Welcome",
    favorite: true,
    trashed: false,
    createdAt: now,
    updatedAt: now,
    blocks: [
      newBlock("h2", "Your private journal"),
      newBlock(
        "text",
        "Everything here is encrypted with your password before it's saved in this browser.",
      ),
      { ...newBlock("todo", "Type / on an empty line for the block menu"), checked: false },
      {
        ...newBlock("todo", "Type # and a space for a heading, - for a list, [] for a to-do"),
        checked: false,
      },
      newBlock("math", "e^{i\\pi} + 1 = 0"),
      newBlock("text", ""),
    ],
  };
}

function addPage(parentId) {
  const siblings = pages.filter((p) => p.parentId === parentId);
  const now = Date.now();
  const page = {
    id: crypto.randomUUID(),
    parentId,
    order: Math.max(0, ...siblings.map((p) => p.order)) + 1,
    icon: "📄",
    title: "",
    blocks: [newBlock()],
    favorite: false,
    trashed: false,
    createdAt: now,
    updatedAt: now,
  };
  pages.push(page);
  if (parentId) expanded.add(parentId);
  return page;
}

/** The page and every page under it. */
function withDescendants(id) {
  const visited = new Set([id]);
  const queue = [id];
  for (let i = 0; i < queue.length; i++) {
    const parentId = queue[i];
    for (const p of pages) {
      if (p.parentId === parentId && !visited.has(p.id)) {
        visited.add(p.id);
        queue.push(p.id);
      }
    }
  }
  return pages.filter((p) => visited.has(p.id));
}

function ancestors(page) {
  const chain = [];
  const seen = new Set();
  for (let p = page; p && !seen.has(p.id) && chain.length < 50; p = pages.find((x) => x.id === p.parentId)) {
    seen.add(p.id);
    chain.unshift(p);
  }
  return chain;
}

const pageName = (p) => `${p.icon} ${p.title || "Untitled"}`;

function pageButton(page) {
  const b = el("button", { type: "button", className: "page-link", textContent: pageName(page) });
  if (page.id === currentId) b.setAttribute("aria-current", "page");
  b.addEventListener("click", () => openPage(page.id));
  return b;
}

/** Sidebar: favorites list + nested tree from buildPageTree; search results replace the tree while #page-search has text. */
function renderTree() {
  const live = pages.filter((p) => !p.trashed);
  $("favorite-list").replaceChildren(
    ...live.filter((p) => p.favorite).map((p) => el("li", {}, pageButton(p))),
  );
  $("favorite-list").previousElementSibling.hidden = !live.some((p) => p.favorite);
  $("open-trash").setAttribute("aria-pressed", String(trashMode));
  const label = $("page-tree").previousElementSibling;
  const q = $("page-search").value;

  if (trashMode) {
    label.textContent = "Trash";
    const trashed = pages.filter((p) => p.trashed);
    $("page-tree").replaceChildren(
      ...trashed.map((p) => {
        const restore = el("button", { type: "button", textContent: "Restore" });
        restore.addEventListener("click", () => restorePage(p.id));
        const remove = el("button", { type: "button", textContent: "Delete forever" });
        remove.addEventListener("click", () => deleteForever(p.id));
        return el(
          "li",
          { className: "trash-row" },
          el("span", { textContent: pageName(p) }),
          restore,
          remove,
        );
      }),
    );
    if (!trashed.length)
      $("page-tree").append(el("li", { className: "empty-state", textContent: "Trash is empty." }));
  } else if (q.trim()) {
    label.textContent = "Results";
    const hits = searchPages(live, q);
    $("page-tree").replaceChildren(...hits.map((p) => el("li", {}, pageButton(p))));
    if (!hits.length)
      $("page-tree").append(el("li", { className: "empty-state", textContent: "No pages match." }));
  } else {
    label.textContent = "Pages";
    const item = ({ page, children }) => {
      const row = el("div", { className: "tree-row" });
      if (children.length) {
        const open = expanded.has(page.id);
        const t = el("button", {
          type: "button",
          className: "tree-toggle",
          textContent: open ? "▾" : "▸",
        });
        t.setAttribute("aria-expanded", String(open));
        t.setAttribute(
          "aria-label",
          `${open ? "Hide" : "Show"} pages inside ${page.title || "Untitled"}`,
        );
        t.addEventListener("click", () => {
          if (open) expanded.delete(page.id);
          else expanded.add(page.id);
          renderTree();
        });
        row.append(t);
      } else row.append(el("span", { className: "tree-toggle" }));
      const add = el("button", { type: "button", className: "tree-add", textContent: "+" });
      add.setAttribute("aria-label", `New page inside ${page.title || "Untitled"}`);
      add.addEventListener("click", () => {
        const child = addPage(page.id);
        touch();
        openPage(child.id, { focusTitle: true });
      });
      row.append(pageButton(page), add);
      const li = el("li", {}, row);
      if (children.length && expanded.has(page.id)) li.append(el("ul", {}, ...children.map(item)));
      return li;
    };
    $("page-tree").replaceChildren(...buildPageTree(live).map(item));
  }
}

function trashPage(id) {
  for (const p of withDescendants(id)) p.trashed = true;
  touch();
  const next = pages.find((p) => !p.trashed) ?? addPage(null);
  openPage(next.id);
}

function restorePage(id) {
  const page = pages.find((p) => p.id === id);
  if (!page) return;
  for (const p of withDescendants(id)) p.trashed = false;
  if (pages.find((p) => p.id === page.parentId)?.trashed) page.parentId = null; // parent still in trash
  trashMode = false;
  touch();
  openPage(id);
}

function deleteForever(id) {
  const doomed = withDescendants(id);
  if (!doomed.length) return;
  const name = doomed[0].title || "Untitled";
  if (
    !confirm(
      `Delete "${name}"${doomed.length > 1 ? ` and the ${doomed.length - 1} pages inside it` : ""} forever? This can't be undone.`,
    )
  )
    return;
  pages = pages.filter((p) => !doomed.includes(p));
  if (doomed.some((p) => p.id === currentId)) currentId = null;
  dirty = true;
  lastSaveError = null;
  flush();
  renderTree();
}

/** Open a page: breadcrumb, icon, title, meta ("Edited 5 min ago"), blocks. */
function openPage(id, { focusTitle = false } = {}) {
  const page = pages.find((p) => p.id === id);
  if (!page) return;
  closeSlashMenu();
  currentId = id;
  for (const a of ancestors(page).slice(0, -1)) expanded.add(a.id);
  $("page-icon").textContent = page.icon;
  $("page-title").value = page.title;
  $("page-meta").textContent = `Edited ${relativeTime(page.updatedAt, Date.now())}`;
  $("favorite-toggle").setAttribute("aria-pressed", String(!!page.favorite));
  $("favorite-toggle").textContent = page.favorite ? "★ Favorite" : "☆ Favorite";
  renderBreadcrumb(page);
  renderBlocks(page);
  renderTree();
  if (focusTitle) $("page-title").focus();
}

function renderBreadcrumb(page) {
  const chain = ancestors(page);
  $("breadcrumb").replaceChildren(
    ...chain.map((p, i) => {
      if (i === chain.length - 1) return el("li", { textContent: pageName(p) });
      const b = el("button", { type: "button", className: "crumb", textContent: pageName(p) });
      b.addEventListener("click", () => openPage(p.id));
      return el("li", {}, b);
    }),
  );
}

/* ---------------- Blocks ---------------- */

const escapeHtml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const KEEP = Object.assign(Object.create(null), { B: "b", STRONG: "b", I: "i", EM: "i", U: "u" });

/** Only bold / italic / underline / line breaks survive; everything else becomes its text. */
function cleanHtml(html) {
  const t = document.createElement("template"); // inert: nothing in it loads or runs
  t.innerHTML = html;
  const walk = (node) =>
    [...node.childNodes]
      .map((n) => {
        if (n.nodeType === Node.TEXT_NODE) return escapeHtml(n.data);
        if (n.nodeType !== Node.ELEMENT_NODE) return "";
        if (n.tagName === "BR") return "<br>";
        const inner = walk(n);
        if (Object.hasOwn(KEEP, n.tagName)) return `<${KEEP[n.tagName]}>${inner}</${KEEP[n.tagName]}>`;
        return n.tagName === "DIV" || n.tagName === "P" ? `<br>${inner}` : inner;
      })
      .join("");
  return walk(t.content).replace(/^<br>/, "");
}

/** One block from its row in the DOM. */
function readRow(row) {
  const b = { id: row.dataset.id, type: row.dataset.type };
  if (b.type === "divider") return b;
  const ed = row.querySelector(".block");
  if (PLAIN_TYPES.has(b.type)) b.text = (ed.innerText ?? ed.textContent ?? "").replace(/\n$/, "");
  else {
    b.html = cleanHtml(ed.innerHTML);
    b.text = ed.textContent;
  }
  if (b.type === "todo") b.checked = row.querySelector("input").checked;
  if (b.type === "toggle") {
    const body = row.querySelector(".toggle-body");
    b.body = (body.innerText ?? body.textContent ?? "").replace(/\n$/, "");
    b.open = row.querySelector(".toggle-arrow").getAttribute("aria-expanded") === "true";
  }
  return b;
}

/** Copy the editor into the open page's blocks. */
function syncFromDom() {
  const page = current();
  if (page) page.blocks = [...$("blocks").children].map(readRow);
}

function renderMath(row) {
  const out = row.querySelector(".math-out");
  const block = row.querySelector(".block");
  const tex = (block.innerText ?? block.textContent ?? "").trim();
  if (!tex) {
    out.textContent = "Empty equation: click to write LaTeX";
    return;
  }
  if (typeof globalThis.katex !== "undefined") {
    globalThis.katex.render(tex, out, { throwOnError: false, displayMode: true });
    return;
  }
  out.textContent = tex;
  void ensureKatexLoaded().then((ready) => {
    if (!ready || !row.isConnected) return;
    const latestTex = (row.querySelector(".block")?.innerText ?? row.querySelector(".block")?.textContent ?? "").trim();
    if (latestTex) {
      globalThis.katex.render(latestTex, out, { throwOnError: false, displayMode: true });
    }
  });
}

function blockRow(b) {
  const row = el("div", { className: "block-row" });
  Object.assign(row.dataset, { id: b.id, type: b.type });
  if (b.type === "divider") {
    row.append(el("hr"));
    return row;
  }
  const ed = el("div", { className: "block", contentEditable: "true" });
  ed.dataset.type = b.type;
  ed.dataset.placeholder = b.type === "text" ? "Type '/' for commands" : LABELS[b.type];
  ed.setAttribute("role", "textbox");
  ed.setAttribute("aria-multiline", "true");
  ed.setAttribute("aria-label", LABELS[b.type]);
  if (PLAIN_TYPES.has(b.type)) ed.textContent = b.text ?? "";
  else ed.innerHTML = cleanHtml(b.html ?? escapeHtml(b.text ?? ""));

  if (b.type === "bullet" || b.type === "number") row.append(el("span", { className: "marker" }));
  if (b.type === "todo") {
    const box = el("input", { type: "checkbox", id: `chk-${b.id}`, checked: !!b.checked });
    box.setAttribute("aria-label", "Done");
    row.append(box, el("label", { htmlFor: box.id }));
    row.classList.toggle("checked", !!b.checked);
  }
  if (b.type === "toggle") {
    const arrow = el("button", {
      type: "button",
      className: "toggle-arrow",
      textContent: b.open ? "▾" : "▸",
    });
    arrow.setAttribute("aria-expanded", String(!!b.open));
    arrow.setAttribute("aria-label", "Show or hide what's inside");
    const body = el("div", {
      className: "toggle-body",
      contentEditable: "true",
      hidden: !b.open,
      textContent: b.body ?? "",
    });
    body.dataset.placeholder = "Hidden content";
    body.setAttribute("role", "textbox");
    body.setAttribute("aria-multiline", "true");
    body.setAttribute("aria-label", "Toggle content");
    row.append(arrow, el("div", { className: "toggle-main" }, ed, body));
    return row;
  }
  row.append(ed);
  if (b.type === "math") {
    const out = el("div", { className: "math-out", tabIndex: 0 });
    out.setAttribute("role", "button");
    out.setAttribute("aria-label", "Edit equation");
    row.append(out);
    renderMath(row);
  }
  return row;
}

/**
 * Render blocks as contenteditable elements by type (h1-h3, todo with a checkbox, bullet, number,
 * toggle, quote, callout, code, math rendered with KaTeX, divider as <hr>).
 */
function renderBlocks(page) {
  if (!page.blocks.length) page.blocks.push(newBlock());
  $("blocks").replaceChildren(...page.blocks.map(blockRow));
}

const rowOf = (node) => node?.closest?.(".block-row");
const editorOf = (row) => row?.querySelector(".block");

/** Caret position as a character offset inside the element (0 when there's no caret in it). */
function caretOffset(ed) {
  const sel = document.getSelection?.() ?? globalThis.getSelection?.();
  if (!sel?.rangeCount || !ed.contains(sel.anchorNode)) return 0;
  const r = sel.getRangeAt(0).cloneRange();
  r.selectNodeContents(ed);
  r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
  return r.toString().length;
}

function setCaret(ed, offset) {
  const sel = document.getSelection?.() ?? globalThis.getSelection?.();
  if (!sel) return;
  const walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
  const r = document.createRange();
  let node;
  let left = offset;
  while ((node = walker.nextNode())) {
    if (left <= node.length) {
      r.setStart(node, left);
      break;
    }
    left -= node.length;
  }
  if (node) r.collapse(true);
  else {
    r.selectNodeContents(ed); // no text yet: caret at the end
    r.collapse(false);
  }
  sel.removeAllRanges();
  sel.addRange(r);
}

/** Focus a block by id; a divider passes focus to the block after it. */
function focusBlock(id, offset = 0) {
  let row = [...$("blocks").children].find((r) => r.dataset.id === id);
  while (row?.dataset.type === "divider") row = row.nextElementSibling;
  const ed = editorOf(row);
  if (!ed) return;
  if (row.dataset.type === "math") row.classList.add("editing");
  ed.focus();
  setCaret(ed, offset === Infinity ? ed.textContent.length : offset);
}

/** Change one block's type in the model, re-render, and put the caret back in it (end by default). */
function setType(row, type, caret = Infinity) {
  syncFromDom();
  const page = current();
  const i = page.blocks.findIndex((b) => b.id === row.dataset.id);
  const b = page.blocks[i];
  page.blocks[i] = {
    ...newBlock(type),
    id: b.id,
    text: type === "divider" ? "" : b.text,
    html: b.html,
    checked: false,
  };
  if (type === "divider") page.blocks.splice(i + 1, 0, newBlock());
  renderBlocks(page);
  focusBlock(type === "divider" ? page.blocks[i + 1].id : b.id, caret);
  touch();
}

/* ---------------- Slash menu ---------------- */

let slashRow = null;

function openSlashMenu(row) {
  slashRow = row;
  const menu = $("slash-menu");
  const box = row.getBoundingClientRect();
  const host = $("journal-editor").getBoundingClientRect();
  menu.style.top = `${box.bottom - host.top + 4}px`; // set from JS: the menu follows whichever block it opened on
  menu.style.left = `${Math.max(0, box.left - host.left)}px`;
  menu.hidden = false;
  selectOption(menu.querySelector("li"));
}

function closeSlashMenu() {
  $("slash-menu").hidden = true;
  slashRow = null;
}

function selectOption(li) {
  for (const o of $("slash-menu").children) o.setAttribute("aria-selected", String(o === li));
  li.scrollIntoView({ block: "nearest" });
}

function pickOption(li) {
  const row = slashRow;
  closeSlashMenu();
  if (row) setType(row, li.dataset.type);
}

/* ---------------- Editor keys ---------------- */

/**
 * Editor keys inside a block: Enter = new block below (same list type); Backspace at the start turns
 * a block into text, then joins it onto the one above; arrows move between blocks; while the slash
 * menu is open, arrows + Enter pick and Esc closes.
 */
function onBlockKeydown(e) {
  const ed = e.target.closest(".block");
  const row = rowOf(ed);
  if (!ed || !row) return;
  const type = row.dataset.type;

  if (!$("slash-menu").hidden) {
    const options = [...$("slash-menu").children];
    const at = options.findIndex((o) => o.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      selectOption(
        options[(at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length],
      );
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      pickOption(options[at]);
      return;
    }
    closeSlashMenu(); // Esc or anything else
    if (e.key === "Escape") return;
  }

  const text = ed.textContent;
  const offset = caretOffset(ed);
  const collapsed = (document.getSelection?.() ?? globalThis.getSelection?.())?.isCollapsed ?? true;

  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    if (type === "code") return void document.execCommand("insertLineBreak");
    if (type === "math")
      return void focusBlock(row.nextElementSibling?.dataset.id ?? insertAfter(row, "text"));
    if (LIST_TYPES.has(type) && !text) return void setType(row, "text"); // Enter on an empty item ends the list
    splitBlock(ed, row);
  } else if (e.key === "Backspace" && collapsed && offset === 0) {
    if (type !== "text") {
      e.preventDefault();
      setType(row, "text", 0);
    } else if (row.previousElementSibling) {
      e.preventDefault();
      mergeIntoPrevious(row);
    }
  } else if (e.key === "ArrowUp" && offset === 0 && row.previousElementSibling) {
    e.preventDefault();
    focusUp(row);
  } else if (e.key === "ArrowDown" && offset === text.length && row.nextElementSibling) {
    e.preventDefault();
    focusBlock(row.nextElementSibling.dataset.id, 0);
  }
}

function focusUp(row) {
  let prev = row.previousElementSibling;
  while (prev?.dataset.type === "divider") prev = prev.previousElementSibling;
  if (prev) focusBlock(prev.dataset.id, Infinity);
}

/**
 * "/" on an empty line opens the block menu; a space right after a Markdown prefix converts the block.
 * Done on beforeinput, not keydown: phone keyboards report most keys as "Unidentified".
 */
function onBlockBeforeInput(e) {
  const ed = e.target.closest?.(".block");
  const row = rowOf(ed);
  if (!row || e.inputType !== "insertText") return;
  const type = row.dataset.type;
  const text = ed.textContent;
  if (e.data === "/" && !text && !PLAIN_TYPES.has(type)) {
    e.preventDefault();
    openSlashMenu(row);
  } else if (
    e.data === " " &&
    ((document.getSelection?.() ?? globalThis.getSelection?.())?.isCollapsed ?? true) &&
    caretOffset(ed) === text.length &&
    type !== "code"
  ) {
    const shortcut = markdownShortcut(text);
    if (shortcut && shortcut !== type) {
      e.preventDefault();
      ed.textContent = "";
      setType(row, shortcut);
    }
  }
}

/** Insert an empty block after this row; returns its id. */
function insertAfter(row, type) {
  syncFromDom();
  const page = current();
  const i = page.blocks.findIndex((b) => b.id === row.dataset.id);
  const b = newBlock(type);
  page.blocks.splice(i + 1, 0, b);
  renderBlocks(page);
  touch();
  return b.id;
}

/** Enter: everything after the caret moves to a new block below (formatting kept). */
function splitBlock(ed, row) {
  const sel = document.getSelection?.() ?? globalThis.getSelection?.();
  if (!sel?.rangeCount) return;
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const tail = document.createRange();
  tail.setStart(r.endContainer, r.endOffset);
  tail.setEnd(ed, ed.childNodes.length);
  const holder = el("div");
  holder.append(tail.extractContents());
  syncFromDom();
  const page = current();
  const i = page.blocks.findIndex((b) => b.id === row.dataset.id);
  const type = LIST_TYPES.has(row.dataset.type) ? row.dataset.type : "text";
  const b = { ...newBlock(type, holder.textContent), html: cleanHtml(holder.innerHTML) };
  if (type === "todo") b.checked = false;
  page.blocks.splice(i + 1, 0, b);
  renderBlocks(page);
  focusBlock(b.id, 0);
  touch();
}

/** Backspace at the start of a text block: join it onto the block above (or remove a divider above). */
function mergeIntoPrevious(row) {
  syncFromDom();
  const page = current();
  const i = page.blocks.findIndex((b) => b.id === row.dataset.id);
  const prev = page.blocks[i - 1];
  const cur = page.blocks[i];
  if (prev.type === "divider") {
    page.blocks.splice(i - 1, 1);
    renderBlocks(page);
    focusBlock(cur.id, 0);
  } else if (PLAIN_TYPES.has(prev.type) || prev.type === "toggle") {
    if (cur.text) return focusBlock(prev.id, Infinity); // don't pour formatted text into code / math
    page.blocks.splice(i, 1);
    renderBlocks(page);
    focusBlock(prev.id, Infinity);
  } else {
    const join = prev.text.length;
    prev.html = (prev.html ?? escapeHtml(prev.text)) + (cur.html ?? escapeHtml(cur.text));
    prev.text += cur.text;
    page.blocks.splice(i, 1);
    renderBlocks(page);
    focusBlock(prev.id, join);
  }
  touch();
}

/* ---------------- Wiring ---------------- */

function init() {
  listeners?.abort();
  listeners = new AbortController();
  const { signal } = listeners;

  $("page-title").setAttribute("autocomplete", "off");
  $("page-search").setAttribute("autocomplete", "off");

  $("setup-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      setup($("setup-password").value, $("setup-confirm").value);
    },
    { signal },
  );
  $("unlock-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      unlock($("unlock-password").value);
    },
    { signal },
  );
  $("lock-now").addEventListener("click", () => lock(), { signal });

  const blocks = $("blocks");
  blocks.addEventListener("keydown", onBlockKeydown, { signal });
  blocks.addEventListener("beforeinput", onBlockBeforeInput, { signal });
  blocks.addEventListener(
    "input",
    (e) => {
      const row = rowOf(e.target);
      if (row?.dataset.type === "math") renderMath(row);
      const typed = e.target.closest(".block")?.textContent;
      // ``` and --- convert as soon as they're typed (no space needed).
      if ((typed === "```" || typed === "---") && row?.dataset.type === "text") {
        e.target.textContent = "";
        setType(row, markdownShortcut(typed));
        return;
      }
      syncFromDom();
      touch();
    },
    { signal },
  );
  blocks.addEventListener(
    "paste",
    (e) => {
      e.preventDefault(); // plain text only: pasted web pages can't bring their HTML (or scripts) in
      document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
    },
    { signal },
  );
  blocks.addEventListener(
    "change",
    (e) => {
      if (e.target.type !== "checkbox") return;
      rowOf(e.target).classList.toggle("checked", e.target.checked);
      syncFromDom();
      touch();
    },
    { signal },
  );
  blocks.addEventListener(
    "click",
    (e) => {
      const arrow = e.target.closest(".toggle-arrow");
      if (arrow) {
        const open = arrow.getAttribute("aria-expanded") !== "true";
        arrow.setAttribute("aria-expanded", String(open));
        arrow.textContent = open ? "▾" : "▸";
        rowOf(arrow).querySelector(".toggle-body").hidden = !open;
        syncFromDom();
        touch();
      }
      const out = e.target.closest(".math-out");
      if (out) focusBlock(rowOf(out).dataset.id, Infinity);
    },
    { signal },
  );
  blocks.addEventListener(
    "keydown",
    (e) => {
      if (e.target.classList.contains("math-out") && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        focusBlock(rowOf(e.target).dataset.id, Infinity);
      }
    },
    { signal },
  );
  blocks.addEventListener(
    "focusout",
    (e) => {
      const row = rowOf(e.target);
      if (row?.dataset.type === "math" && !row.contains(e.relatedTarget))
        row.classList.remove("editing");
    },
    { signal },
  );

  $("slash-menu").addEventListener("mousedown", (e) => e.preventDefault(), { signal }); // keep the caret in the block
  $("slash-menu").addEventListener(
    "click",
    (e) => {
      const li = e.target.closest("li");
      if (li) pickOption(li);
    },
    { signal },
  );

  $("page-title").addEventListener(
    "input",
    () => {
      const page = current();
      if (!page) return;
      page.title = $("page-title").value;
      renderBreadcrumb(page);
      renderTree();
      touch();
    },
    { signal },
  );
  $("page-title").addEventListener(
    "keydown",
    (e) => {
      const page = current();
      if (!page || !page.blocks.length) return;
      if (e.key === "Enter" || e.key === "ArrowDown") {
        e.preventDefault();
        focusBlock(page.blocks[0].id, 0);
      }
    },
    { signal },
  );
  $("page-icon").addEventListener(
    "click",
    () => {
      const page = current();
      if (!page) return;
      page.icon = ICONS[(ICONS.indexOf(page.icon) + 1) % ICONS.length];
      $("page-icon").textContent = page.icon;
      renderBreadcrumb(page);
      renderTree();
      touch();
    },
    { signal },
  );
  $("favorite-toggle").addEventListener(
    "click",
    () => {
      const page = current();
      if (!page) return;
      page.favorite = !page.favorite;
      touch();
      openPage(currentId);
    },
    { signal },
  );
  $("delete-page").addEventListener(
    "click",
    () => {
      if (currentId) trashPage(currentId);
    },
    { signal },
  );
  $("new-page").addEventListener(
    "click",
    () => {
      if (!key) return;
      trashMode = false;
      $("page-search").value = "";
      const page = addPage(null);
      touch();
      openPage(page.id, { focusTitle: true });
    },
    { signal },
  );
  $("open-trash").addEventListener(
    "click",
    () => {
      if (!key) return;
      trashMode = !trashMode;
      renderTree();
    },
    { signal },
  );
  $("page-search").addEventListener(
    "input",
    () => {
      if (!key) return;
      trashMode = false;
      renderTree();
    },
    { signal },
  );

  // Shortcuts, auto-lock, and saving/relocking safely across visibility and lifecycle transitions.
  document.addEventListener(
    "keydown",
    (e) => {
      if (!key || !(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        $("page-search").focus();
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        lock();
      }
    },
    { signal },
  );
  for (const type of ["keydown", "pointerdown", "input"])
    document.addEventListener(type, () => (lastActivity = Date.now()), { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.visibilityState === "hidden") flush();
    },
    { signal },
  );
  const win = typeof window !== "undefined" ? window : globalThis;
  win.addEventListener?.(
    "beforeunload",
    (e) => {
      if (dirty || savingInFlight) e.preventDefault(); // the encrypted save is async: ask before leaving mid-save
    },
    { signal },
  );
  win.addEventListener?.(
    "pagehide",
    (e) => {
      stopTimers();
      lockEpoch++;
      if (key) {
        if ($("blocks")?.children.length) syncFromDom();
        if (!dirty && !savingInFlight) {
          clearDecryptedState({ showLock: true });
        } else {
          pendingPagehideLock = true;
          clearDecryptedDom({ showLock: true, hadVault: true });
          flush();
        }
      } else {
        clearLockInputs();
      }
      if (!e.persisted) listeners?.abort();
    },
    { signal },
  );
  win.addEventListener?.(
    "pageshow",
    async (e) => {
      if (!e.persisted) return;
      pendingPagehideLock = false;
      if (stashingDraft) {
        try {
          await stashingDraft;
        } catch {
          /* ignore */
        }
      }
      if (key) {
        await lock({ focus: false });
      } else {
        clearLockInputs();
        await showLockScreen({ focus: false });
      }
    },
    { signal },
  );

  showLockScreen();
}

if (document.readyState === "complete") init();
else document.addEventListener("DOMContentLoaded", init);
