// Glass-blue Win98 Media Center shell controller.
// Lazily imports ./music.js, ./tv.js, and ./gallery.js into dedicated tab panels,
// pauses on tab switch / minimize / pagehide, cleans up stale async mounts, and
// destroys all mounted tabs on window close.

import { loadStylesheetOnce } from "../../core/networking/vendor-loader.js";

export const MEDIA_TABS = [
  { id: "music", label: "Music", modulePath: "./music.js" },
  { id: "tv", label: "Retro TV", modulePath: "./tv.js" },
  { id: "gallery", label: "Gallery", modulePath: "./gallery.js" },
];

const DEFAULT_LOADERS = {
  music: () => import("./music.js"),
  tv: () => import("./tv.js"),
  gallery: () => import("./gallery.js"),
};

const TAB_STYLESHEETS = {
  tv: {
    href: new URL("./media-tv.css", import.meta.url).href,
    file: "media-tv.css",
  },
  gallery: {
    href: new URL("./media-gallery.css", import.meta.url).href,
    file: "media-gallery.css",
  },
};

function ensureTabStylesheet(doc, tabId) {
  const entry = TAB_STYLESHEETS[tabId];
  if (!entry || typeof document === "undefined" || doc !== document) {
    return null;
  }
  const head = doc.head || doc.documentElement;
  if (head?.querySelectorAll) {
    const links = [...head.querySelectorAll('link[rel="stylesheet"]')];
    const already = links.some((link) => {
      if (link.href === entry.href || link.getAttribute?.("href")?.endsWith(entry.file)) {
        return true;
      }
      const included =
        link.dataset?.bundleIncludes ?? link.getAttribute?.("data-bundle-includes") ?? "";
      return typeof included === "string" && included.split(/\s+/).includes(entry.file);
    });
    if (already) return null;
  }
  return loadStylesheetOnce(entry.href).catch(() => {});
}

function normalizeNotifyPayload(message, options) {
  if (message && typeof message === "object" && !Array.isArray(message)) {
    const text = typeof message.text === "string" ? message.text : String(message.message ?? "");
    const level = typeof message.level === "string" ? message.level : "info";
    return { text: text.trim(), level };
  }
  const text = typeof message === "string" ? message : String(message ?? "");
  const level = typeof options?.level === "string" ? options.level : "info";
  return { text: text.trim(), level };
}

function getTabLabel(tabId) {
  return MEDIA_TABS.find((tab) => tab.id === tabId)?.label ?? tabId;
}

async function safeInvoke(fn, ...args) {
  if (typeof fn !== "function") return undefined;
  return await fn(...args);
}

/**
 * Create and mount the Media Center shell controller.
 */
export function createMediaShell({
  root = typeof document !== "undefined" ? document.getElementById("media-shell") : null,
  doc = typeof document !== "undefined" ? document : null,
  win = typeof window !== "undefined" ? window : null,
  loaders = DEFAULT_LOADERS,
  initialTab = "music",
  onStatusChange = () => {},
} = {}) {
  if (!root || !doc) return null;

  const tabListEl = root.querySelector('[role="tablist"]');
  const tabButtons = new Map();
  const panelEls = new Map();

  for (const tab of MEDIA_TABS) {
    const btn = root.querySelector(`[data-tab="${tab.id}"]`);
    const panel = root.querySelector(`[data-panel="${tab.id}"]`);
    if (btn) tabButtons.set(tab.id, btn);
    if (panel) panelEls.set(tab.id, panel);
  }

  if (tabButtons.size === 0 || panelEls.size === 0) return null;

  const notifyEl = root.querySelector("#media-notify");
  const statusTabEl = root.querySelector("#media-status-tab");
  const statusStateEl = root.querySelector("#media-status-state");
  const statusMsgEl = root.querySelector("#media-status-message");
  const motionToggleEl = root.querySelector("#media-motion-toggle");

  const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
  const signal = ac?.signal;

  const tabStates = new Map(
    MEDIA_TABS.map((tab) => [
      tab.id,
      {
        instance: null,
        loading: false,
        generation: 0,
        suspended: false,
        error: null,
      },
    ]),
  );

  const suspendReasons = new Set();
  if (doc.hidden) suspendReasons.add("doc-hidden");

  let activeTab = tabButtons.has(initialTab) ? initialTab : MEDIA_TABS[0].id;
  let destroyed = false;
  let motionOverride = null;

  const motionQuery =
    typeof win?.matchMedia === "function"
      ? win.matchMedia("(prefers-reduced-motion: reduce)")
      : null;

  function isReducedMotion() {
    if (motionOverride !== null) return motionOverride;
    return Boolean(motionQuery?.matches);
  }

  function applyReducedMotion() {
    const reduced = isReducedMotion();
    const val = reduced ? "true" : "false";
    if (root.dataset) root.dataset.reducedMotion = val;
    else root.setAttribute?.("data-reduced-motion", val);
    if (doc.documentElement?.dataset) {
      doc.documentElement.dataset.reducedMotion = val;
    }
    if (motionToggleEl) {
      motionToggleEl.setAttribute("aria-pressed", val);
      motionToggleEl.textContent = reduced ? "Motion: Reduced" : "Motion: Standard";
    }
    for (const state of tabStates.values()) {
      if (typeof state.instance?.setReducedMotion === "function") {
        try {
          state.instance.setReducedMotion(reduced);
        } catch {
          // Keep shell lifecycle resilient if a tab's setReducedMotion() throws.
        }
      }
    }
  }

  function setStatusState(stateText) {
    if (statusStateEl) statusStateEl.textContent = stateText;
    onStatusChange({
      tab: activeTab,
      state: stateText,
      suspended: suspendReasons.size > 0,
      reducedMotion: isReducedMotion(),
      destroyed,
    });
  }

  function notify(message, options = {}) {
    if (destroyed) return;
    const { text, level } = normalizeNotifyPayload(message, options);
    if (!text) {
      if (notifyEl) {
        notifyEl.hidden = true;
        notifyEl.textContent = "";
        delete notifyEl.dataset?.level;
      }
      return;
    }
    if (notifyEl) {
      notifyEl.textContent = text;
      if (notifyEl.dataset) notifyEl.dataset.level = level;
      else notifyEl.setAttribute?.("data-level", level);
      notifyEl.hidden = false;
    }
    if (statusMsgEl) {
      statusMsgEl.textContent = text;
    }
  }

  function renderPanelPlaceholder(panelEl, text) {
    if (!panelEl || typeof doc.createElement !== "function") return;
    const p = doc.createElement("p");
    p.className = "media-panel-state";
    p.textContent = text;
    panelEl.replaceChildren(p);
  }

  function syncTabAttributes(selectedId) {
    for (const [id, btn] of tabButtons) {
      const selected = id === selectedId;
      btn.setAttribute("aria-selected", selected ? "true" : "false");
      btn.tabIndex = selected ? 0 : -1;
    }
    for (const [id, panel] of panelEls) {
      panel.hidden = id !== selectedId;
    }
    if (statusTabEl) {
      statusTabEl.textContent = `Tab: ${getTabLabel(selectedId)}`;
    }
  }

  async function suspendTab(tabId) {
    const state = tabStates.get(tabId);
    if (!state || !state.instance || state.suspended) return;
    state.suspended = true;
    try {
      await safeInvoke(state.instance.suspend);
    } catch {
      // Keep shell lifecycle resilient if a tab's suspend() throws.
    }
  }

  async function resumeTab(tabId) {
    if (destroyed || suspendReasons.size > 0 || activeTab !== tabId) return;
    const state = tabStates.get(tabId);
    if (!state || !state.instance || !state.suspended) return;
    state.suspended = false;
    try {
      await safeInvoke(state.instance.resume);
    } catch {
      // Keep shell lifecycle resilient if a tab's resume() throws.
    }
  }

  async function mountTab(tabId) {
    const state = tabStates.get(tabId);
    const panelEl = panelEls.get(tabId);
    const loader = loaders?.[tabId];
    if (!state || !panelEl || typeof loader !== "function") return null;

    if (state.instance) {
      if (suspendReasons.size === 0 && activeTab === tabId) {
        await resumeTab(tabId);
        setStatusState(`${getTabLabel(tabId)} · Ready`);
      }
      return state.instance;
    }

    if (state.loading) {
      return null;
    }

    state.generation += 1;
    const gen = state.generation;
    state.loading = true;
    state.error = null;
    setStatusState(`Loading ${getTabLabel(tabId)}…`);

    if (!panelEl.hasChildNodes?.() && (!panelEl.children || panelEl.children.length === 0)) {
      renderPanelPlaceholder(panelEl, `Loading ${getTabLabel(tabId)}…`);
    }

    try {
      const cssPromise = ensureTabStylesheet(doc, tabId);
      const mod = cssPromise ? (await Promise.all([loader(), cssPromise]))[0] : await loader();
      if (destroyed || state.generation !== gen) {
        return null;
      }

      const mountFn = mod?.mount ?? mod?.default?.mount ?? mod?.default;
      if (typeof mountFn !== "function") {
        throw new Error(`Module for ${getTabLabel(tabId)} does not export mount().`);
      }

      const instance = await mountFn({
        root: panelEl,
        notify: (msg, opts) => {
          if (destroyed || activeTab !== tabId) return;
          notify(msg, opts);
        },
        reducedMotion: isReducedMotion(),
        getReducedMotion: isReducedMotion,
      });

      const resolvedInstance = instance && typeof instance === "object" ? instance : {};

      if (destroyed || state.generation !== gen) {
        // Stale async mount: destroy immediately so no background timers/audio leak.
        try {
          await safeInvoke(resolvedInstance.destroy);
        } catch {
          // Ignore cleanup errors on stale mounts.
        }
        return null;
      }

      state.instance = resolvedInstance;
      if (typeof resolvedInstance.setReducedMotion === "function") {
        try {
          resolvedInstance.setReducedMotion(isReducedMotion());
        } catch {
          // Keep shell lifecycle resilient if a tab's setReducedMotion() throws.
        }
      }

      if (activeTab !== tabId || suspendReasons.size > 0) {
        // User switched tabs or minimized/pagehid while mount() was resolving.
        state.suspended = true;
        try {
          await safeInvoke(resolvedInstance.suspend);
        } catch {
          // Ignore suspend error on backgrounded mount.
        }
        if (activeTab === tabId && suspendReasons.size > 0) {
          setStatusState("Paused");
        }
      } else {
        state.suspended = false;
        setStatusState(`${getTabLabel(tabId)} · Ready`);
      }

      return resolvedInstance;
    } catch (err) {
      if (!destroyed && state.generation === gen) {
        const message = err instanceof Error ? err.message : String(err);
        state.error = message;
        renderPanelPlaceholder(panelEl, `Unable to load ${getTabLabel(tabId)}: ${message}`);
        notify(`Failed to load ${getTabLabel(tabId)}: ${message}`, { level: "error" });
        setStatusState("Error");
      }
      return null;
    } finally {
      if (state.generation === gen) {
        state.loading = false;
      }
    }
  }

  async function selectTab(tabId, { focus = false } = {}) {
    if (destroyed || !tabButtons.has(tabId)) return null;

    const prevTab = activeTab;
    if (prevTab !== tabId) {
      await suspendTab(prevTab);
    }

    activeTab = tabId;
    syncTabAttributes(tabId);

    if (focus) {
      tabButtons.get(tabId)?.focus?.();
    }

    const state = tabStates.get(tabId);
    if (state?.instance) {
      if (suspendReasons.size > 0) {
        setStatusState("Paused");
      } else {
        await resumeTab(tabId);
        setStatusState(`${getTabLabel(tabId)} · Ready`);
      }
      return state.instance;
    }

    return await mountTab(tabId);
  }

  async function suspend(reason = "manual") {
    if (destroyed) return;
    const wasActive = suspendReasons.size === 0;
    suspendReasons.add(reason);
    if (wasActive) {
      await suspendTab(activeTab);
      setStatusState("Paused");
    }
  }

  async function resume(reason = "manual") {
    if (destroyed) return;
    suspendReasons.delete(reason);
    if (suspendReasons.size === 0) {
      const state = tabStates.get(activeTab);
      if (state?.instance) {
        await resumeTab(activeTab);
        setStatusState(`${getTabLabel(activeTab)} · Ready`);
      } else if (!state?.loading) {
        await mountTab(activeTab);
      }
    }
  }

  async function destroy() {
    if (destroyed) return true;
    destroyed = true;
    ac?.abort();

    const cleanups = [];
    for (const state of tabStates.values()) {
      state.generation += 1;
      state.loading = false;
      if (state.instance) {
        const inst = state.instance;
        state.instance = null;
        cleanups.push(Promise.resolve().then(() => safeInvoke(inst.destroy)));
      }
    }

    await Promise.allSettled(cleanups);
    return true;
  }

  // Event wiring
  for (const [id, btn] of tabButtons) {
    btn.addEventListener(
      "click",
      () => {
        void selectTab(id);
      },
      { signal },
    );
  }

  tabListEl?.addEventListener(
    "keydown",
    (event) => {
      const order = MEDIA_TABS.map((t) => t.id).filter((id) => tabButtons.has(id));
      if (order.length === 0) return;

      const currentIdx = Math.max(0, order.indexOf(activeTab));
      let nextIdx = null;

      if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        nextIdx = (currentIdx + 1) % order.length;
      } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        nextIdx = (currentIdx - 1 + order.length) % order.length;
      } else if (event.key === "Home") {
        nextIdx = 0;
      } else if (event.key === "End") {
        nextIdx = order.length - 1;
      }

      if (nextIdx !== null) {
        event.preventDefault();
        void selectTab(order[nextIdx], { focus: true });
      }
    },
    { signal },
  );

  motionToggleEl?.addEventListener(
    "click",
    () => {
      motionOverride = !isReducedMotion();
      applyReducedMotion();
      notify(
        motionOverride ? "Reduced motion enabled." : "Standard motion enabled.",
        { level: "info" },
      );
    },
    { signal },
  );

  if (motionQuery?.addEventListener) {
    motionQuery.addEventListener("change", applyReducedMotion, { signal });
  }

  win?.addEventListener?.("pagehide", () => void suspend("pagehide"), { signal });
  win?.addEventListener?.(
    "pageshow",
    (event) => {
      if (event?.persisted) {
        void resume("pagehide");
      }
    },
    { signal },
  );

  doc.addEventListener?.(
    "visibilitychange",
    () => {
      if (doc.hidden) void suspend("doc-hidden");
      else void resume("doc-hidden");
    },
    { signal },
  );

  if (win) {
    win.christopiaSuspend = () => suspend("window-minimized");
    win.christopiaResume = () => resume("window-minimized");
    win.christopiaClose = () => destroy();
  }

  applyReducedMotion();
  syncTabAttributes(activeTab);
  const initialMount = mountTab(activeTab);

  return {
    get activeTab() {
      return activeTab;
    },
    get destroyed() {
      return destroyed;
    },
    get suspended() {
      return suspendReasons.size > 0;
    },
    ready: initialMount,
    selectTab,
    suspend,
    resume,
    destroy,
    notify,
    isReducedMotion,
    getTabState: (tabId) => {
      const s = tabStates.get(tabId);
      return s
        ? {
            mounted: Boolean(s.instance),
            loading: s.loading,
            suspended: s.suspended,
            error: s.error,
          }
        : null;
    },
  };
}

if (typeof document !== "undefined") {
  const root = document.getElementById("media-shell");
  if (root) {
    createMediaShell({ root, doc: document, win: window });
  }
}
