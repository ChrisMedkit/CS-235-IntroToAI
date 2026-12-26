import { buildUniverse, createDiscoveries } from "./universe-model.js";
import { preferList, prefersReducedMotion, bindUniverseLinks } from "./universe-navigation.js";
import { loadStylesheetOnce } from "../../core/networking/vendor-loader.js";

const UNIVERSE_CSS_URLS = [
  new URL("./universe-scene.css", import.meta.url).href,
  new URL("./universe-expedition.css", import.meta.url).href,
  new URL("./universe.css", import.meta.url).href,
];

function ensureUniverseStyles() {
  return Promise.all(UNIVERSE_CSS_URLS.map((u) => loadStylesheetOnce(u)));
}

const SECRET_MESSAGES = {
  comet: "Comet Halley-98 streaked past the Math Nebula — its tail is made of pure eigenvectors!",
  signal: "Deep-space signal decoded from Sector 0x2A: 'HELLO WORLD FROM CHRISTOPIA-98.'",
};

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "dataset") {
      Object.assign(node.dataset, value);
    } else if (key in node) {
      node[key] = value;
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child !== undefined && child !== null) node.append(child);
  }
  return node;
}

function buildToolRow(tool, { itemClass, iconSize = 20, showSummary = false } = {}) {
  const meta = el(
    "span",
    { className: "universe-tool-meta" },
    el("span", { className: "universe-tool-name", textContent: tool.name }),
    showSummary && tool.summary
      ? el("span", { className: "universe-tool-summary", textContent: tool.summary })
      : null,
  );

  const primaryLink = el(
    "a",
    {
      href: tool.href,
      className: "universe-tool-link",
      dataset: { universeTool: tool.id },
    },
    el("img", {
      src: tool.icon,
      alt: "",
      width: iconSize,
      height: iconSize,
      loading: "lazy",
    }),
    meta,
  );

  const newTabLink = el("a", {
    href: tool.href,
    target: "_blank",
    rel: "noopener noreferrer",
    className: "universe-newtab-link",
    ariaLabel: `Open ${tool.name} in new tab`,
    title: `Open ${tool.name} in new tab`,
    textContent: "New tab",
  });

  return el("li", { className: itemClass }, primaryLink, newTabLink);
}

/**
 * Install the optional Tools Universe modal and 3D/List launcher.
 * Isolated from core desktop startup so unavailable modules leave the desktop intact.
 */
export function installUniverse(shell) {
  const bar = document.getElementById("universe-bar");
  const openBtn = document.getElementById("universe-open");
  const dialog = document.getElementById("universe-dialog");
  const closeBtn = document.getElementById("universe-close");
  const btn3d = document.getElementById("universe-3d");
  const btnList = document.getElementById("universe-list");
  const sceneRoot = document.getElementById("universe-scene-root");
  const listView = document.getElementById("universe-list-view");
  const expeditionRoot = document.getElementById("universe-expedition");
  const expeditionButtons = Array.from(dialog.querySelectorAll("[data-expedition-enter]"));
  const panelDirectorySection = document.getElementById("universe-panel-directory-section");
  const panelDirectory = document.getElementById("universe-panel-directory");
  const planetFiltersEl = document.getElementById("universe-planet-filters");
  const filterClearBtn = document.getElementById("universe-filter-clear");
  const noticeEl = document.getElementById("universe-notice");
  const noticeTextEl = document.getElementById("universe-notice-text");
  const retry3dBtn = document.getElementById("universe-retry-3d");
  const secretMessageEl = document.getElementById("universe-secret-message");
  const achievementsToggle = document.getElementById("universe-achievements-toggle");
  const achievementsResetBtn = document.getElementById("universe-achievements-reset");
  const achievementsBody = document.getElementById("universe-achievements-body");
  const statusEl = document.getElementById("universe-status");
  const statusModeEl = document.getElementById("universe-status-mode");

  if (!openBtn || !dialog || !sceneRoot || !listView) {
    return null;
  }

  const universe = buildUniverse();
  const discoveries = createDiscoveries();
  const totalTools = universe.reduce((sum, dept) => sum + dept.satellites.length, 0);

  let mode = "list";
  let selectedPlanetId = null;
  let scene = null;
  let sceneToken = 0;
  let expedition = null;
  let expeditionPlanetId = null;
  let expeditionToken = 0;
  let expeditionExitTimer = null;
  let expeditionLauncherEl = null;
  let returnFocusOnClose = true;

  function isReducedMotion() {
    return Boolean(
      prefersReducedMotion(window) || document.documentElement?.dataset?.astraMotion === "reduce",
    );
  }

  function syncReducedMotion() {
    const reduced = isReducedMotion();
    dialog.dataset.reducedMotion = reduced ? "true" : "false";
    if (scene && typeof scene.setReducedMotion === "function") {
      try {
        scene.setReducedMotion(reduced);
      } catch {
        // Ignore scene motion update failures.
      }
    }
    if (expedition && typeof expedition.setReducedMotion === "function") {
      try {
        expedition.setReducedMotion(reduced);
      } catch {
        // Ignore expedition motion update failures.
      }
    }
  }

  function getModeLabel() {
    if (expeditionPlanetId) {
      const activeDept = universe.find((d) => d.id === expeditionPlanetId);
      return `${activeDept?.name ?? "Surface"} Surface`;
    }
    return mode === "3d" ? "3D View" : "List View";
  }

  function syncExpeditionButtons() {
    for (const btn of expeditionButtons) {
      const targetId = btn.dataset.expeditionEnter;
      const isActive = Boolean(expeditionPlanetId && targetId === expeditionPlanetId);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    }
  }

  function setStatus(text, modeLabel) {
    if (statusEl && typeof text === "string") statusEl.textContent = text;
    if (statusModeEl && typeof modeLabel === "string") statusModeEl.textContent = modeLabel;
  }

  function setNotice(message, { showRetry = false } = {}) {
    if (!noticeEl || !noticeTextEl) return;
    if (!message) {
      noticeEl.hidden = true;
      noticeTextEl.textContent = "";
      if (retry3dBtn) retry3dBtn.hidden = true;
      return;
    }
    noticeTextEl.textContent = message;
    noticeEl.hidden = false;
    if (retry3dBtn) retry3dBtn.hidden = !showRetry;
  }

  function destroyScene() {
    if (scene) {
      try {
        scene.destroy?.();
      } catch {
        // Ignore errors from partial/failed scene cleanup.
      }
      scene = null;
    }
    sceneRoot.replaceChildren();
  }

  function clearExpeditionExitTimer() {
    if (expeditionExitTimer !== null) {
      clearTimeout(expeditionExitTimer);
      expeditionExitTimer = null;
    }
  }

  function destroyExpedition() {
    clearExpeditionExitTimer();
    if (expedition) {
      try {
        expedition.destroy?.();
      } catch {
        // Ignore errors from partial/failed expedition cleanup.
      }
      expedition = null;
    }
    expeditionPlanetId = null;
    if (expeditionRoot) {
      delete expeditionRoot.dataset.expeditionState;
      expeditionRoot.hidden = true;
      expeditionRoot.replaceChildren();
    }
    dialog.dataset.expeditionActive = "false";
    syncExpeditionButtons();
  }

  function renderListView() {
    const groups = universe.map((dept) => {
      const grid = el(
        "ul",
        { className: "universe-list-grid" },
        ...dept.satellites.map((tool) =>
          buildToolRow(tool, {
            itemClass: "universe-tool-card",
            iconSize: 28,
            showSummary: true,
          }),
        ),
      );
      return el(
        "section",
        { className: "universe-list-group", ariaLabel: dept.name },
        el("h3", {
          className: "universe-list-group-title",
          textContent: `${dept.name} (${dept.satellites.length})`,
        }),
        grid,
      );
    });
    listView.replaceChildren(el("div", { className: "universe-list-groups" }, ...groups));
  }

  function renderPlanetFilters() {
    if (!planetFiltersEl) return;
    const buttons = [
      el("button", {
        type: "button",
        className: "universe-filter-btn",
        textContent: "All",
        ariaPressed: selectedPlanetId === null ? "true" : "false",
        onclick: () => handlePlanetSelect(null, { syncScene: true }),
      }),
      ...universe.map((dept) =>
        el("button", {
          type: "button",
          className: "universe-filter-btn",
          textContent: dept.name,
          ariaPressed: selectedPlanetId === dept.id ? "true" : "false",
          onclick: () => handlePlanetSelect(dept.id, { syncScene: true }),
        }),
      ),
    ];
    planetFiltersEl.replaceChildren(...buttons);
    if (filterClearBtn) {
      filterClearBtn.hidden = selectedPlanetId === null;
    }
  }

  function renderPanelDirectory() {
    if (!panelDirectory) return;
    renderPlanetFilters();
    const visibleDepts = selectedPlanetId
      ? universe.filter((dept) => dept.id === selectedPlanetId)
      : universe;

    const sections = visibleDepts.map((dept) =>
      el(
        "div",
        { className: "universe-dept-block" },
        el("h4", { className: "universe-dept-heading", textContent: dept.name }),
        el(
          "ul",
          { className: "universe-panel-list" },
          ...dept.satellites.map((tool) =>
            buildToolRow(tool, {
              itemClass: "universe-panel-item",
              iconSize: 18,
              showSummary: false,
            }),
          ),
        ),
      ),
    );
    panelDirectory.replaceChildren(...sections);
  }

  function renderAchievements() {
    const state = discoveries.getState();
    if (achievementsToggle) {
      achievementsToggle.checked = state.enabled;
    }
    if (achievementsResetBtn) {
      achievementsResetBtn.hidden = !state.enabled;
    }
    if (!achievementsBody) return;

    if (!state.enabled) {
      achievementsBody.hidden = true;
      achievementsBody.replaceChildren();
      return;
    }

    achievementsBody.hidden = false;
    const summary = el("p", {
      textContent: `Visited ${state.visited.length}/${totalTools} tools · Secrets ${state.secrets.length}/2`,
    });
    const awardsNode = state.awards.length
      ? el(
          "ul",
          { className: "universe-awards-list" },
          ...state.awards.map((award) => el("li", { textContent: award })),
        )
      : el("p", { textContent: "No awards yet — launch tools or find secrets!" });
    achievementsBody.replaceChildren(summary, awardsNode);
  }

  function handlePlanetSelect(id, { syncScene = false } = {}) {
    const validId = universe.some((dept) => dept.id === id) ? id : null;
    selectedPlanetId = validId;
    renderPanelDirectory();
    if (syncScene && scene && typeof scene.select === "function") {
      try {
        scene.select(validId);
      } catch {
        // Ignore scene selection error.
      }
    }
    const dept = validId ? universe.find((d) => d.id === validId) : null;
    setStatus(
      dept ? `Selected ${dept.name} (${dept.satellites.length} tools)` : `Showing all ${totalTools} tools`,
      getModeLabel(),
    );
  }

  function handleSecret(secretId) {
    if (!Object.hasOwn(SECRET_MESSAGES, secretId)) return;
    const state = discoveries.discover(secretId);
    renderAchievements();
    const message = SECRET_MESSAGES[secretId];
    if (secretMessageEl) {
      secretMessageEl.textContent = message;
      secretMessageEl.hidden = false;
    }
    setStatus(message, getModeLabel());
    if (typeof shell?.notify === "function") {
      const awardNote = state.enabled ? " Discovery recorded." : "";
      shell.notify(`${message}${awardNote}`, { title: "Christopia Universe" });
    }
  }

  function handleSceneFailure(err) {
    destroyScene();
    const reason = err?.message ? ` (${err.message})` : "";
    setMode("list", {
      notice: `3D view unavailable${reason}. Switched to List view.`,
      showRetry: true,
    });
  }

  async function mountScene(token) {
    sceneRoot.replaceChildren();
    try {
      const mod = await import("./universe-scene.js");
      if (token !== sceneToken || !dialog.open || mode !== "3d") {
        return;
      }
      const createUniverseScene = mod?.createUniverseScene;
      if (typeof createUniverseScene !== "function") {
        throw new Error("3D scene module unavailable");
      }
      const instance = createUniverseScene({
        root: sceneRoot,
        planets: universe,
        reducedMotion: isReducedMotion(),
        onSelect: (id) => handlePlanetSelect(id, { syncScene: false }),
        onSecret: handleSecret,
        onFailure: (error) => {
          if (token !== sceneToken) return;
          handleSceneFailure(error);
        },
      });
      if (token !== sceneToken || !dialog.open || mode !== "3d") {
        try {
          instance?.destroy?.();
        } catch {
          // Ignore stale teardown error.
        }
        sceneRoot.replaceChildren();
        return;
      }
      scene = instance;
      if (selectedPlanetId && typeof scene?.select === "function") {
        scene.select(selectedPlanetId);
      }
      setStatus(`Interactive 3D Universe (${totalTools} tools)`, "3D View");
    } catch (error) {
      if (token !== sceneToken) return;
      handleSceneFailure(error);
    }
  }

  function handleExpeditionFailure(err) {
    const returnTarget = expeditionLauncherEl;
    destroyExpedition();
    const reason = err?.message ? ` (${err.message})` : "";
    setMode(mode, {
      notice: `Surface expedition unavailable${reason}. Returned to ${mode === "3d" ? "3D" : "List"} view.`,
      showRetry: false,
    });
    if (returnTarget?.isConnected && !returnTarget.closest("[hidden]")) {
      returnTarget.focus({ preventScroll: true });
    }
  }

  async function enterExpedition(planetId, { launcher } = {}) {
    const dept = universe.find((d) => d.id === planetId);
    if (!dept || !expeditionRoot) return;

    if (expeditionPlanetId === dept.id && expedition) {
      const firstFocusable = getFocusableElements(expeditionRoot)[0] ?? expeditionRoot;
      firstFocusable?.focus?.({ preventScroll: true });
      return;
    }

    const token = ++expeditionToken;
    sceneToken += 1;
    destroyScene();
    destroyExpedition();

    expeditionPlanetId = dept.id;
    expeditionLauncherEl =
      launcher ?? expeditionButtons.find((btn) => btn.dataset.expeditionEnter === dept.id) ?? null;
    selectedPlanetId = dept.id;

    if (btn3d) btn3d.setAttribute("aria-pressed", "false");
    if (btnList) btnList.setAttribute("aria-pressed", "false");
    sceneRoot.hidden = true;
    listView.hidden = true;
    if (panelDirectorySection) panelDirectorySection.hidden = false;
    renderPanelDirectory();
    setNotice(null);
    syncExpeditionButtons();
    dialog.dataset.expeditionActive = "true";

    expeditionRoot.hidden = false;
    expeditionRoot.dataset.expeditionState = isReducedMotion() ? "active" : "entering";
    expeditionRoot.replaceChildren(
      el("p", {
        className: "universe-expedition-loading",
        textContent: `Loading ${dept.name} surface…`,
      }),
    );
    setStatus(`Exploring ${dept.name}…`, `${dept.name} Surface`);

    try {
      const mod = await import("./universe-expedition.js");
      if (token !== expeditionToken || !dialog.open) {
        return;
      }
      const createExpedition = mod?.createExpedition;
      if (typeof createExpedition !== "function") {
        throw new Error("Expedition module unavailable");
      }
      expeditionRoot.replaceChildren();
      const instance = createExpedition({
        root: expeditionRoot,
        planet: {
          id: dept.id,
          name: dept.name,
          satellites: [...dept.satellites],
        },
        reducedMotion: isReducedMotion(),
        onExit: () => {
          if (token !== expeditionToken) return;
          exitExpedition({ restoreFocus: true });
        },
        onSecret: handleSecret,
      });
      if (token !== expeditionToken || !dialog.open) {
        try {
          instance?.destroy?.();
        } catch {
          // Ignore stale teardown error.
        }
        expeditionRoot.replaceChildren();
        return;
      }
      if (!instance || typeof instance.destroy !== "function") {
        throw new Error("Invalid expedition instance");
      }
      expedition = instance;
      expeditionRoot.dataset.expeditionState = "active";
      setStatus(`Exploring ${dept.name} (${dept.satellites.length} tools)`, `${dept.name} Surface`);

      const firstFocusable = getFocusableElements(expeditionRoot)[0] ?? expeditionRoot;
      firstFocusable?.focus?.({ preventScroll: true });
    } catch (error) {
      if (token !== expeditionToken) return;
      handleExpeditionFailure(error);
    }
  }

  function exitExpedition({ restoreFocus = true, nextMode = mode } = {}) {
    if (!expeditionPlanetId && (!expeditionRoot || expeditionRoot.hidden)) {
      return;
    }
    const token = ++expeditionToken;
    const focusTarget = restoreFocus ? expeditionLauncherEl : null;

    const finishExit = () => {
      expeditionExitTimer = null;
      if (token !== expeditionToken || !dialog.open) return;
      destroyExpedition();
      setMode(nextMode);
      if (focusTarget?.isConnected && !focusTarget.closest("[hidden]")) {
        focusTarget.focus({ preventScroll: true });
      } else if (restoreFocus) {
        (nextMode === "list" ? btnList : btn3d)?.focus?.({ preventScroll: true });
      }
    };

    if (isReducedMotion() || !expeditionRoot || expeditionRoot.hidden) {
      finishExit();
      return;
    }

    expeditionRoot.dataset.expeditionState = "exiting";
    clearExpeditionExitTimer();
    expeditionExitTimer = setTimeout(finishExit, 180);
  }

  function setMode(nextMode, { notice = null, showRetry = false } = {}) {
    const token = ++sceneToken;
    expeditionToken += 1;
    destroyExpedition();
    destroyScene();
    mode = nextMode === "3d" ? "3d" : "list";

    if (btn3d) btn3d.setAttribute("aria-pressed", mode === "3d" ? "true" : "false");
    if (btnList) btnList.setAttribute("aria-pressed", mode === "list" ? "true" : "false");

    setNotice(notice, { showRetry });

    if (mode === "3d") {
      sceneRoot.hidden = false;
      listView.hidden = true;
      if (panelDirectorySection) panelDirectorySection.hidden = false;
      renderPanelDirectory();
      setStatus("Loading 3D Universe…", "3D View");
      void mountScene(token);
    } else {
      sceneRoot.hidden = true;
      listView.hidden = false;
      if (panelDirectorySection) panelDirectorySection.hidden = true;
      renderListView();
      setStatus(`All ${totalTools} tools`, "List View");
    }
  }

  function openDialog() {
    if (dialog.open) return;
    returnFocusOnClose = true;
    syncReducedMotion();
    renderAchievements();
    dialog.showModal();

    if (preferList(window)) {
      setMode("list", {
        notice: "Opened in List view for reduced data or hardware compatibility.",
        showRetry: true,
      });
    } else {
      setMode("3d");
    }

    const initialFocus =
      (mode === "list" ? btnList : btn3d) ?? closeBtn ?? dialog;
    initialFocus?.focus?.({ preventScroll: true });
  }

  function getFocusableElements(container = dialog) {
    const selector =
      'button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
    return Array.from(container.querySelectorAll(selector)).filter((node) => {
      if (node.disabled || node.closest("[hidden], [inert]")) return false;
      const style = window.getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return false;
      return node.getClientRects().length > 0;
    });
  }

  function closeDialog({ restoreFocus = true } = {}) {
    sceneToken += 1;
    expeditionToken += 1;
    // Prevent the async native `close` event from restoring focus after we
    // have already handled it (or after `onLaunch` focuses the tool window).
    returnFocusOnClose = false;
    destroyExpedition();
    destroyScene();
    if (dialog.open) {
      dialog.close();
    }
    if (restoreFocus && openBtn.isConnected && !openBtn.hidden) {
      openBtn.focus({ preventScroll: true });
    }
  }

  const unbindLinks = bindUniverseLinks({
    root: dialog,
    shell,
    launcher: openBtn,
    notify: shell?.notify,
    onLaunch: (id, win) => {
      discoveries.visit(id);
      renderAchievements();
      closeDialog({ restoreFocus: false });
      if (win && typeof shell?.focus === "function") {
        shell.focus(win);
      }
    },
  });

  const controller = new AbortController();
  const { signal } = controller;

  openBtn.addEventListener("click", openDialog, { signal });
  closeBtn?.addEventListener("click", () => closeDialog({ restoreFocus: true }), { signal });
  btn3d?.addEventListener("click", () => setMode("3d"), { signal });
  btnList?.addEventListener("click", () => setMode("list"), { signal });
  retry3dBtn?.addEventListener("click", () => setMode("3d"), { signal });
  filterClearBtn?.addEventListener(
    "click",
    () => handlePlanetSelect(null, { syncScene: true }),
    { signal },
  );

  dialog.addEventListener(
    "click",
    (e) => {
      const expeditionBtn = e.target?.closest?.("[data-expedition-enter]");
      if (expeditionBtn) {
        void enterExpedition(expeditionBtn.dataset.expeditionEnter, { launcher: expeditionBtn });
        return;
      }
      const secretBtn = e.target?.closest?.("[data-universe-secret]");
      if (secretBtn) {
        handleSecret(secretBtn.dataset.universeSecret);
      }
    },
    { signal },
  );

  achievementsToggle?.addEventListener(
    "change",
    () => {
      discoveries.setEnabled(achievementsToggle.checked);
      renderAchievements();
    },
    { signal },
  );

  achievementsResetBtn?.addEventListener(
    "click",
    () => {
      discoveries.reset();
      renderAchievements();
    },
    { signal },
  );

  dialog.addEventListener(
    "keydown",
    (e) => {
      if (!dialog.open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (expeditionPlanetId || (expeditionRoot && !expeditionRoot.hidden)) {
          exitExpedition({ restoreFocus: true });
          return;
        }
        closeDialog({ restoreFocus: true });
        return;
      }
      if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const focusables = getFocusableElements();
        if (focusables.length === 0) {
          dialog.focus({ preventScroll: true });
          return;
        }
        const active = document.activeElement;
        const idx = focusables.indexOf(active);
        const nextIdx = e.shiftKey
          ? idx <= 0
            ? focusables.length - 1
            : idx - 1
          : idx === -1 || idx >= focusables.length - 1
            ? 0
            : idx + 1;
        focusables[nextIdx].focus({ preventScroll: true });
      }
    },
    { signal },
  );

  dialog.addEventListener(
    "cancel",
    (e) => {
      e.preventDefault();
      if (expeditionPlanetId || (expeditionRoot && !expeditionRoot.hidden)) {
        exitExpedition({ restoreFocus: true });
        return;
      }
      closeDialog({ restoreFocus: true });
    },
    { signal },
  );

  dialog.addEventListener(
    "close",
    () => {
      sceneToken += 1;
      expeditionToken += 1;
      destroyExpedition();
      destroyScene();
      const shouldRestore = returnFocusOnClose;
      returnFocusOnClose = true;
      if (shouldRestore && openBtn.isConnected && !openBtn.hidden) {
        openBtn.focus({ preventScroll: true });
      }
    },
    { signal },
  );

  const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  motionQuery?.addEventListener?.("change", syncReducedMotion, { signal });
  document.addEventListener("astra:change", syncReducedMotion, { signal });

  const attrObserver = new MutationObserver(syncReducedMotion);
  if (document.documentElement) {
    attrObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-astra-motion"],
    });
  }

  // Reveal the launcher only after everything is wired up.
  if (bar) bar.hidden = false;
  openBtn.hidden = false;
  openBtn.dataset.universeWired = "true";
  void ensureUniverseStyles();
  renderAchievements();
  syncReducedMotion();

  return {
    open: openDialog,
    close: () => closeDialog({ restoreFocus: true }),
    destroy() {
      closeDialog({ restoreFocus: false });
      attrObserver.disconnect();
      controller.abort();
      unbindLinks?.();
    },
  };
}
