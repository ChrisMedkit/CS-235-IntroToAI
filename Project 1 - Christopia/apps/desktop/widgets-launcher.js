// Tiny module launcher for Christopia Q desktop widgets.
// Defers loading apps/desktop/widgets.js unless a saved widget is enabled or the user clicks the Widgets button.

export const STORAGE_KEY = "christopia:astra-widgets:v1";
const WIDGET_IDS = ["clock", "calendar", "timer"];

function getSafeStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function hasEnabledSavedWidget(explicitStorage) {
  const storage = getSafeStorage(explicitStorage);
  if (!storage || typeof storage.getItem !== "function") return false;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.enabled || typeof parsed.enabled !== "object") {
      return false;
    }
    return WIDGET_IDS.some((id) => parsed.enabled[id] === true);
  } catch {
    return false;
  }
}

export function installWidgetsLauncher(options = {}) {
  const doc = options.doc ?? globalThis.document;
  const win = options.win ?? globalThis.window;
  const loadWidgets = options.loadWidgets ?? (() => import("./widgets.js"));

  if (!doc) return null;

  const openBtn = doc.getElementById("astra-widgets-open");
  const rowEl = doc.getElementById("astra-widgets-row");
  const barEl = doc.getElementById("universe-bar");
  if (!openBtn || !rowEl) return null;

  if (barEl) barEl.hidden = false;
  openBtn.hidden = false;

  const launcherAbort = new AbortController();
  let controller = null;
  let loadPromise = null;
  let destroyed = false;

  function ensureLoaded() {
    if (destroyed) return Promise.resolve(null);
    if (controller && !controller.getState().destroyed) {
      return Promise.resolve(controller);
    }
    if (!loadPromise) {
      loadPromise = new Promise((resolve) => resolve(loadWidgets()))
        .then((mod) => {
          if (destroyed) return null;
          if (!mod || typeof mod.installWidgets !== "function") {
            throw new Error("widgets module missing installWidgets");
          }
          const instance = mod.installWidgets({
            doc,
            win,
            storage: options.storage,
            now: options.now,
            setInterval: options.setInterval,
            clearInterval: options.clearInterval,
          });
          if (!instance) return null;
          controller = instance;
          launcherAbort.abort();
          return instance;
        })
        .catch((err) => {
          loadPromise = null;
          throw err;
        });
    }
    return loadPromise;
  }

  openBtn.addEventListener(
    "click",
    async () => {
      if (destroyed) return;
      if (controller && !controller.getState().destroyed) return;
      try {
        const instance = await ensureLoaded();
        if (instance && !destroyed && !instance.getState().pickerOpen) {
          instance.openPicker();
        }
      } catch {
        // Failed import is recoverable on the next click.
      }
    },
    { signal: launcherAbort.signal },
  );

  if (hasEnabledSavedWidget(options.storage)) {
    ensureLoaded().catch(() => {});
  }

  return {
    ensureLoaded,
    getController: () => controller,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      launcherAbort.abort();
      controller?.destroy?.();
    },
  };
}

if (typeof document !== "undefined" && typeof window !== "undefined") {
  const boot = () => {
    if (document.getElementById("astra-widgets-open")) {
      installWidgetsLauncher();
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
}
