// Shared script for every page: mobile nav, taskbar + Start menu, galleries, early-internet extras.
// Tool pages add their own module (plotter.js, ...) for page-specific behavior.
import { el, toolLink } from "../../shared/components/dom.js";
import { TOOLS, toolsFor } from "../../shared/contracts/tools.js";
import {
  PREFS_KEY,
  loadPreferences,
  applyPreferencesAttributes,
} from "../../shared/contracts/preferences.js";

const STICKER_PAGES = new Set(["index", "home", "tools"]);

// Load optional offline support after window.load so SW registration and full-site precaching
// never contend with critical-path page rendering, while remaining active within <1s.
function scheduleOfflineSupport() {
  const isEmbedded = document.documentElement.classList.contains("embedded");
  if (isEmbedded && !document.getElementById("scan-status")) return;
  const load = () => {
    import("../offline/offline.js").catch(() => {});
  };
  if (typeof window === "undefined" || document.readyState === "complete") {
    setTimeout(load, 0);
  } else {
    window.addEventListener("load", () => setTimeout(load, 0), { once: true });
  }
}

const root = () => document.body?.dataset?.root ?? ""; // "" at the site root, "../" in section folders

function isStartMenuItemVisible(node, menu) {
  if (!node || node.disabled || node.hidden) return false;
  let cur = node;
  while (cur && cur !== menu) {
    if (cur.hidden) return false;
    if (cur.tagName === "DETAILS" && !cur.open) {
      const summary =
        cur.firstElementChild?.tagName === "SUMMARY"
          ? cur.firstElementChild
          : cur.querySelector?.("summary");
      if (node !== summary) return false;
    }
    cur = cur.parentElement ?? cur.parentNode;
  }
  return true;
}

function getStartMenuItems(menu) {
  if (!menu?.querySelectorAll) return [];
  const candidates = [...menu.querySelectorAll("a[href], summary, button:not([disabled])")];
  return candidates.filter((node) => isStartMenuItemVisible(node, menu));
}

/**
 * Open/close a disclosure: the button's aria-expanded drives it, aria-controls names the target.
 * Mobile nav uses the .open class (CSS shows it on wide screens anyway); the Start menu uses `hidden`.
 * @param {HTMLButtonElement} button
 * @param {boolean} [open]  omit to toggle
 */
function setExpanded(button, open = button.getAttribute("aria-expanded") !== "true") {
  const target = document.getElementById(button.getAttribute("aria-controls"));
  if (!target) return;
  if (target.id === "start-menu" && open) target.__ensureTree?.();
  button.setAttribute("aria-expanded", String(open));
  if (target.id === "site-nav") target.classList.toggle("open", open);
  else target.hidden = !open;
  if (target.id === "start-menu" && open) {
    getStartMenuItems(target)[0]?.focus?.();
  }
}

/** Mobile Menu button and the Start button: click toggles; Esc or a click elsewhere closes. */
function initMenus() {
  if (menusBound) return;
  menusBound = true;
  const toggles = [...document.querySelectorAll(".nav-toggle, .start-button")];
  for (const button of toggles) button.addEventListener("click", () => setExpanded(button));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    for (const button of toggles) {
      if (button.getAttribute("aria-expanded") === "true") {
        setExpanded(button, false);
        button.focus();
      }
    }
  });
  document.addEventListener("click", (e) => {
    const launched = e.defaultPrevented && e.target.closest("a[data-app-id]");
    for (const button of toggles) {
      const target = document.getElementById(button.getAttribute("aria-controls"));
      if (launched || (!button.contains(e.target) && !target?.contains(e.target))) {
        setExpanded(button, false);
      }
    }
  });
}

/**
 * Home and section overview pages: hydrate #tool-gallery from TOOLS.
 * Reuses matching static fallback cards in-place to avoid DOM teardown and duplicate image fetches.
 */
function renderToolGallery() {
  const gallery = document.getElementById("tool-gallery");
  if (!gallery) return; // not a gallery page
  const section = gallery.dataset.section;
  const items = toolsFor(section);
  const existingCards = [...gallery.querySelectorAll(":scope > li.tool-card")];
  if (existingCards.length === items.length) {
    let matches = true;
    for (let i = 0; i < items.length; i++) {
      const a = existingCards[i].querySelector("a");
      if (!a || a.getAttribute("href") !== root() + items[i].href) {
        matches = false;
        break;
      }
    }
    if (matches) {
      for (let i = 0; i < items.length; i++) {
        const a = existingCards[i].querySelector("a");
        if (a) a.dataset.appId = items[i].id;
        const img = existingCards[i].querySelector("img");
        if (img) {
          img.loading = "lazy";
          img.decoding = "async";
        }
      }
      return;
    }
  }
  const cards = items.map((tool) => {
    const img = document.createElement("img");
    Object.assign(img, {
      src: root() + tool.preview,
      alt: `${tool.name} preview`,
      width: 640,
      height: 360,
      loading: "lazy",
      decoding: "async",
    });
    const name = document.createElement("h3");
    name.textContent = tool.name; // textContent, never innerHTML
    const summary = document.createElement("p");
    summary.textContent = tool.summary;
    const card = document.createElement("li");
    card.className = "tool-card";
    card.append(toolLink(tool, img, name, summary));
    return card;
  });
  gallery.replaceChildren(...cards);
}

/* ---------- Taskbar + Start menu (Windows-98 style, built here so every page gets the same one) ---------- */

/**
 * The site map, shown as a tree in the Start menu and used by "Random page".
 * Folders list their pages from TOOLS, so a new tool shows up here by itself.
 */
const SITE = [
  { name: "Home", href: "home.html" }, // index.html is the splash page
  {
    name: "Tools",
    href: "tools.html",
    folders: [
      ["Math", "math"],
      ["CS", "cs"],
    ],
  },
  { name: "Social", href: "social/index.html", folders: [["Pages", "social"]] },
  { name: "Me", href: "me.html" },
];

/** Every page a visitor can open, as root-relative hrefs (for Random page). */
const allPages = () => [...SITE.map((p) => p.href), ...TOOLS.map((t) => t.href)];

const link = (name, href) => el("a", { href: root() + href, textContent: name });

/** <ul class="tree-view"> sitemap: top pages, with tool folders as collapsible <details>. */
function siteTree() {
  return el(
    "ul",
    { className: "tree-view" },
    ...SITE.map((page) => {
      const li = el("li", {}, link(page.name, page.href));
      if (page.folders) {
        li.append(
          el(
            "ul",
            {},
            ...page.folders.map(([label, category]) =>
              el(
                "li",
                {},
                el(
                  "details",
                  {},
                  el("summary", { textContent: label }),
                  el(
                    "ul",
                    {},
                    ...toolsFor(category).map((tool) => el("li", {}, toolLink(tool, tool.name))),
                  ),
                ),
              ),
            ),
          ),
        );
      }
      return li;
    }),
  );
}

const clockState = {
  el: null,
  timerId: null,
  lastText: "",
  formatter: null,
  format: "auto",
  showSeconds: false,
};

const isPageHidden = () =>
  Boolean(document.hidden || document.visibilityState === "hidden");

function buildClockFormatter() {
  const opts = { hour: "numeric", minute: "2-digit" };
  if (clockState.showSeconds) opts.second = "2-digit";
  if (clockState.format === "12h") opts.hour12 = true;
  else if (clockState.format === "24h") opts.hour12 = false;
  return new Intl.DateTimeFormat([], opts);
}

function updateClock(clock) {
  const now = new Date();
  clockState.formatter ??= buildClockFormatter();
  const nextText = clockState.formatter.format(now);
  if (nextText !== clockState.lastText) {
    clockState.lastText = nextText;
    clock.dateTime = now.toISOString();
    clock.textContent = nextText;
  }
}

function stopClock() {
  if (clockState.timerId !== null) {
    clearInterval(clockState.timerId);
    clockState.timerId = null;
  }
}

function startClock() {
  if (!clockState.el || isPageHidden() || clockState.timerId !== null) return;
  // Locale setup can be expensive on a cold page. Keep controls responsive first.
  if (clockState.formatter) updateClock(clockState.el);
  else scheduleNonVital(() => {
    if (clockState.timerId !== null && !isPageHidden()) updateClock(clockState.el);
  });
  clockState.timerId = setInterval(
    () => updateClock(clockState.el),
    clockState.showSeconds ? 1_000 : 15_000,
  );
}

function syncClockPreferences(prefs) {
  const nextFormat = prefs?.clockFormat ?? "auto";
  const nextShowSeconds = Boolean(prefs?.clockShowSeconds);
  if (clockState.format === nextFormat && clockState.showSeconds === nextShowSeconds) return;
  clockState.format = nextFormat;
  clockState.showSeconds = nextShowSeconds;
  clockState.formatter = null;
  clockState.lastText = "";
  const wasRunning = clockState.timerId !== null;
  if (wasRunning) stopClock();
  if (clockState.el && !isPageHidden()) updateClock(clockState.el);
  if (wasRunning) startClock();
}

let taskbarEl = null;
let startButtonEl = null;
let quickLaunchEl = null;

function renderQuickLaunch(prefs) {
  if (quickLaunchEl) {
    quickLaunchEl.remove?.();
    quickLaunchEl = null;
  }
  if (!taskbarEl || !startButtonEl) return;
  const stale = taskbarEl.querySelector?.(".quick-launch");
  if (stale && typeof stale.remove === "function") stale.remove();

  const ids = prefs?.quickLaunchApps;
  if (!Array.isArray(ids) || ids.length === 0) return;

  const disabled = new Set(Array.isArray(prefs.disabledApps) ? prefs.disabledApps : []);
  const buttons = [];
  for (const appId of ids) {
    if (disabled.has(appId)) continue;
    const tool = TOOLS.find((item) => item.id === appId);
    if (!tool) continue;
    const icon = tool.icon
      ? el("img", {
          src: root() + tool.icon,
          alt: "",
          width: 16,
          height: 16,
          decoding: "async",
        })
      : el("span", {
          className: "quick-launch-monogram",
          ariaHidden: "true",
          textContent: tool.name.slice(0, 2).toUpperCase(),
        });
    const linkBtn = el(
      "a",
      {
        className: "quick-launch-btn",
        href: root() + tool.href,
        title: tool.name,
        ariaLabel: tool.name,
      },
      icon,
    );
    linkBtn.dataset.appId = tool.id;
    buttons.push(linkBtn);
  }
  if (!buttons.length) return;

  const group = el(
    "div",
    { className: "quick-launch", role: "group", ariaLabel: "Quick Launch" },
    ...buttons,
  );
  if (typeof startButtonEl.after === "function") {
    startButtonEl.after(group);
  } else if (typeof taskbarEl.insertBefore === "function") {
    taskbarEl.insertBefore(group, startButtonEl.nextSibling ?? null);
  } else {
    taskbarEl.append?.(group);
  }
  quickLaunchEl = group;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function createStartLogo() {
  const span = el("span", { className: "start-logo", ariaHidden: "true" });
  if (typeof document.createElementNS === "function") {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("width", "12");
    svg.setAttribute("height", "12");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    if (svg.style) svg.style.display = "block";
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", "M6 0.5 L7.5 4.5 L11.5 6 L7.5 7.5 L6 11.5 L4.5 7.5 L0.5 6 L4.5 4.5 Z");
    svg.append(path);
    span.append(svg);
  }
  return span;
}

/** Build the taskbar: Start button + menu (sitemap, Random page, Sound), current-page task, clock. */
function initTaskbar() {
  const nav = el("nav", { ariaLabel: "All pages" });
  let treeBuilt = false;
  const menu = el(
    "div",
    { id: "start-menu", className: "start-menu window", hidden: true },
    el(
      "div",
      { className: "start-menu-banner", ariaHidden: "true" },
      "Christopia",
      el("b", { textContent: "98" }),
    ),
    el(
      "div",
      { className: "start-menu-items" },
      nav,
      el("hr"),
      el("button", {
        type: "button",
        className: "start-item random-page",
        textContent: "Random page",
      }),
      el("button", { type: "button", className: "start-item sound-toggle", textContent: "Sound" }),
    ),
  );
  const ensureStartMenuTree = () => {
    if (treeBuilt) return;
    treeBuilt = true;
    nav.append(siteTree());
    if (typeof CustomEvent === "function") {
      menu.dispatchEvent?.(new CustomEvent("christopia:start-menu-populated", { bubbles: true }));
    }
  };
  menu.__ensureTree = ensureStartMenuTree;
  const start = el(
    "button",
    { type: "button", className: "start-button" },
    createStartLogo(),
    "Start",
  );
  start.setAttribute("aria-expanded", "false");
  start.setAttribute("aria-controls", "start-menu");
  start.addEventListener("pointerenter", ensureStartMenuTree, { once: true });
  start.addEventListener("focus", ensureStartMenuTree, { once: true });
  // The open "program": this page's title, like a 98 task button (decorative; the h1 says it already).
  const task = el("span", {
    className: "task-button",
    ariaHidden: "true",
    textContent: document.title.replace(/^Christopia: /, ""),
  });
  const clock = el("time", { className: "clock" });
  clockState.el = clock;
  clockState.lastText = "";
  startClock();
  const bar = el(
    "div",
    { className: "taskbar" },
    start,
    task,
    el("div", { className: "tray" }, clock),
  );
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Taskbar");
  document.body.append(menu, bar);
  taskbarEl = bar;
  startButtonEl = start;
  renderQuickLaunch(loadPreferences());

  menu.querySelector(".random-page").addEventListener("click", () => {
    const path = (url) => new URL(url, location.href).pathname.replace(/\/$/, "/index.html");
    const choices = allPages().filter((href) => path(root() + href) !== path(location.href)); // never "here"
    location.href = root() + choices[Math.floor(Math.random() * choices.length)];
  });

  menu.addEventListener("keydown", (e) => {
    if (menu.hidden) return;
    if (e.key === "Escape") {
      e.preventDefault();
      setExpanded(start, false);
      start.focus?.();
      return;
    }
    const items = getStartMenuItems(menu);
    if (!items.length) return;
    const active = document.activeElement;
    const idx = items.indexOf(active);

    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus?.();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[idx <= 0 ? items.length - 1 : idx - 1]?.focus?.();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus?.();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus?.();
    } else if (e.key === "ArrowRight") {
      if (active?.tagName === "SUMMARY") {
        const details = active.parentElement ?? active.parentNode;
        if (details?.tagName === "DETAILS") {
          e.preventDefault();
          if (!details.open) {
            details.open = true;
          } else {
            const childItems = getStartMenuItems(menu).filter(
              (node) => node !== active && details.contains?.(node),
            );
            childItems[0]?.focus?.();
          }
        }
      }
    } else if (e.key === "ArrowLeft") {
      if (active?.tagName === "SUMMARY") {
        const details = active.parentElement ?? active.parentNode;
        if (details?.tagName === "DETAILS" && details.open) {
          e.preventDefault();
          details.open = false;
        }
      } else if (active && menu.contains?.(active)) {
        const details = active.closest?.("details");
        if (details && menu.contains?.(details) && details.open) {
          e.preventDefault();
          const summary =
            details.firstElementChild?.tagName === "SUMMARY"
              ? details.firstElementChild
              : details.querySelector?.("summary");
          summary?.focus?.();
        }
      }
    }
  });
}

/* ---------- Stickers (the list lives in shared/components/stickers.js) ---------- */

/** This page's sticker key: "index", "home", "tools", "math/plotter", ... (path from the site root). */
function pageKey() {
  const base = new URL(root() || "./", location.href).pathname;
  return location.pathname.slice(base.length).replace(/\.html$/, "") || "index";
}

/** One layer behind the windows and one in front; both ignore the mouse except on link stickers. */
function stickerLayer(name) {
  const layer = el("div", { className: `sticker-layer ${name}` });
  document.body.append(layer);
  return layer;
}

async function initStickers() {
  const key = pageKey();
  if (!STICKER_PAGES.has(key)) return;
  let stickers;
  try {
    ({ STICKERS: stickers } = await import("../../shared/components/stickers.js"));
  } catch {
    return;
  }
  const mine = stickers.filter((s) => [].concat(s.page).some((p) => p === "*" || p === key));
  if (!mine.length) return;
  const layers = { behind: stickerLayer("behind"), front: stickerLayer("front") };
  for (const s of mine) {
    const img = el("img", {
      src: root() + s.src,
      alt: s.alt ?? "",
      loading: "lazy",
      decoding: "async",
    });
    if (s.pixel) img.classList.add("pixel");
    let node = img;
    if (s.still) {
      // Animated sticker: browsers show the still copy when the visitor asked for less motion.
      const source = el("source", { srcset: root() + s.still });
      source.media = "(prefers-reduced-motion: reduce)";
      node = el("picture", {}, source, img);
    }
    if (s.href) node = el("a", { href: root() + s.href, className: "sticker-link" }, node);
    const sticker = el("div", { className: s.phone ? "sticker phone" : "sticker" }, node);
    const px = (v) => (typeof v === "number" ? `${v}px` : v);
    if (s.right !== undefined) sticker.style.right = px(s.right);
    else sticker.style.left = px(s.x ?? 0);
    sticker.style.top = `${s.y}px`;
    sticker.style.width = `${s.w}px`;
    sticker.style.setProperty("--r", `${s.r ?? 0}deg`);
    (s.front ? layers.front : layers.behind).append(sticker);
  }
}

/* ---------- Early-internet extras ---------- */

const SOUND_KEY = "christopia:sound";
const HITS_KEY = "christopia:hits";
const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
let prefReducedMotion = false;
let reducedMotion = Boolean(motionQuery?.matches);
let syncSparkleListenerFn = null;
let motionListenerBound = false;
let sparklesBound = false;
let soundsBound = false;
let menusBound = false;
let lifecycleBound = false;
let initialized = false;

function hasControlsStylesheet() {
  if (!document.head?.querySelectorAll) return false;
  const links = [...document.head.querySelectorAll('link[rel="stylesheet"]')];
  return links.some((link) => {
    if (link.dataset?.astraThemeSheet === "true" || link.dataset?.astraControls === "true") {
      return true;
    }
    const rawHref = link.getAttribute?.("href") || link.href || "";
    if (
      rawHref.endsWith("apps/desktop/controls.css") ||
      rawHref.endsWith("bundles/styles/tools.css")
    ) {
      return true;
    }
    const included =
      link.dataset?.bundleIncludes ?? link.getAttribute?.("data-bundle-includes") ?? "";
    return typeof included === "string" && included.split(/\s+/).includes("controls.css");
  });
}

function applyStandalonePreferences({ allowThemeSheet = true } = {}) {
  const prefs = loadPreferences();
  const systemReduced = Boolean(motionQuery?.matches);
  prefReducedMotion = Boolean(prefs.reducedMotion);
  reducedMotion = Boolean(prefReducedMotion || systemReduced);
  applyPreferencesAttributes(document, prefs, systemReduced);
  syncSparkleListenerFn?.();
  renderQuickLaunch(prefs);
  syncClockPreferences(prefs);

  const needsThemeSheet =
    prefs.theme !== "glass-blue" ||
    prefs.wallpaper !== "sky-bubbles" ||
    prefs.highContrast;

  if (allowThemeSheet && needsThemeSheet && document.head && !hasControlsStylesheet()) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${root()}apps/desktop/controls.css`;
    if (link.dataset) link.dataset.astraThemeSheet = "true";
    link.setAttribute?.("data-astra-theme-sheet", "true");
    document.head.append(link);
  }
}

// Splash phrases next to the logo: add your own.
const SPLASHES = [
  "Epsilon > 0 :)",
  "Q.E.D.",
  "Proof-based",
  "hello world",
  "Mad dog!",
  "Under Construction",
  "Claude Opus",
  "AURRRR",
  "Cathedral in hear",
  "UW Stout",
  "Where am i",
  "Lingering",
]; // shown on the big title (splash page and Home); keep them short so they stay on screen on phones

/** Pick a random splash phrase on every page load. */
function initSplash() {
  const splash = document.querySelector(".splash");
  if (splash) splash.textContent = SPLASHES[Math.floor(Math.random() * SPLASHES.length)];
}

function clearSparkles() {
  for (const node of document.querySelectorAll(".sparkle")) {
    node.remove();
  }
}

/** Sparkles follow the mouse; skipped when the user prefers reduced motion or page is hidden. */
function initSparkles() {
  if (sparklesBound) return;
  sparklesBound = true;
  let last = 0;
  let active = false;
  const onPointerMove = (e) => {
    if (reducedMotion || isPageHidden() || e.pointerType !== "mouse" || e.timeStamp - last < 40) {
      return; // ~25 sparkles/s max
    }
    if (document.querySelectorAll(".sparkle").length >= 25) return;
    last = e.timeStamp;
    const s = document.createElement("span");
    s.className = "sparkle";
    s.textContent = "✦";
    s.setAttribute("aria-hidden", "true");
    s.style.left = `${e.clientX}px`;
    s.style.top = `${e.clientY}px`;
    s.style.setProperty("--dx", `${Math.round(Math.random() * 24 - 12)}px`);
    s.addEventListener("animationend", () => s.remove(), { once: true });
    document.body.append(s);
  };
  const syncSparkleListener = () => {
    if (reducedMotion) {
      if (active) {
        document.removeEventListener?.("pointermove", onPointerMove);
        active = false;
      }
      clearSparkles();
    } else if (!active) {
      document.addEventListener("pointermove", onPointerMove);
      active = true;
    }
  };
  syncSparkleListenerFn = syncSparkleListener;
  syncSparkleListener();
  if (!motionListenerBound && motionQuery?.addEventListener) {
    motionListenerBound = true;
    motionQuery.addEventListener("change", (e) => {
      const systemReduced = Boolean(e.matches);
      reducedMotion = Boolean(prefReducedMotion || systemReduced);
      if (document.documentElement?.dataset) {
        if (reducedMotion) document.documentElement.dataset.astraMotion = "reduce";
        else delete document.documentElement.dataset.astraMotion;
      }
      syncSparkleListener();
    });
  }
}

let audio; // AudioContext, created on first use (browsers require a user gesture)
let soundOn = false;

function suspendAudio() {
  if (audio && audio.state === "running") {
    audio.suspend?.().catch?.(() => {});
  }
}

/** Short synthesized blip (original sound, no audio files). */
function blip(freq, seconds, volume) {
  if (!soundOn || isPageHidden()) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") audio.resume?.().catch?.(() => {});
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(freq, audio.currentTime);
  osc.frequency.exponentialRampToValueAtTime(freq * 1.5, audio.currentTime + seconds);
  gain.gain.setValueAtTime(volume, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + seconds);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + seconds);
}

/** Sync the Sound switch with soundOn (label stays "Sound"; aria-pressed is the state). */
function renderSoundToggle() {
  document.querySelector(".sound-toggle")?.setAttribute("aria-pressed", String(soundOn));
}

/** Menu sounds: muted by default; clicks and hovers on buttons, links and tiles blip when on. */
function initSounds() {
  if (soundsBound) return;
  soundsBound = true;
  try {
    soundOn = localStorage.getItem(SOUND_KEY) === "on";
  } catch {
    soundOn = false;
  }
  renderSoundToggle();
  document.querySelector(".sound-toggle")?.addEventListener("click", () => {
    soundOn = !soundOn;
    try {
      localStorage.setItem(SOUND_KEY, soundOn ? "on" : "off");
    } catch {
      /* private mode: setting lasts for this page only */
    }
    renderSoundToggle();
  });
  document.addEventListener("click", (e) => {
    if (!soundOn) return;
    if (e.target.closest("button, a, .tool-card")) blip(660, 0.09, 0.12);
  });
  document.addEventListener("pointerover", (e) => {
    if (!soundOn) return;
    const hit = e.target.closest("button, #site-nav a, .tool-card");
    if (hit && !hit.contains(e.relatedTarget)) blip(1200, 0.04, 0.04);
  });
}

/** Retro visitor counter. Counts visits from this browser only (no server). */
function initHitCounter() {
  let hits = 0;
  try {
    const raw = localStorage.getItem(HITS_KEY);
    const trimmed = typeof raw === "string" ? raw.trim() : "";
    const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : 0;
    const prev = Number.isSafeInteger(parsed) && parsed >= 0 && parsed < Number.MAX_SAFE_INTEGER ? parsed : 0;
    hits = prev + 1;
    localStorage.setItem(HITS_KEY, String(hits));
  } catch {
    return; // storage blocked: leave 000000
  }
  for (const el of document.querySelectorAll(".hit-counter")) {
    el.textContent = String(hits).padStart(6, "0");
  }
}

/* ---------------- Home: services control panel ---------------- */

/** Home's control panel: hydrate the 6-bay glass-blue services rack if present on this page. */
async function renderServices() {
  const container = document.getElementById("services");
  if (!container) return;
  try {
    const { initServicesRack } = await import("../../apps/home/services.js");
    initServicesRack({ container });
  } catch {
    // Keep the static HTML fallback inside #services if services.js fails to load.
  }
}

function syncIdleState() {
  const hidden = isPageHidden();
  document.documentElement.classList?.toggle?.("is-idle", hidden);
  if (hidden) {
    stopClock();
    suspendAudio();
    clearSparkles();
  } else {
    startClock();
  }
}

const SHELL_PAGEHIDE_SYM = Symbol.for("christopia.shellPagehide");

function bindLifecycle() {
  if (lifecycleBound) return;
  lifecycleBound = true;
  window[SHELL_PAGEHIDE_SYM] = true;
  document.addEventListener("visibilitychange", syncIdleState);
  window.addEventListener("pagehide", () => {
    document.documentElement.classList?.toggle?.("is-idle", true);
    stopClock();
    suspendAudio();
    clearSparkles();
    window.__christopiaOffline?.pruneDisconnected?.();
  });
  window.addEventListener("pageshow", () => {
    syncIdleState();
  });
  window.addEventListener("storage", (e) => {
    if (e.key === PREFS_KEY || e.key === null) applyStandalonePreferences();
  });
  window.addEventListener("astra:preferences", () => applyStandalonePreferences());
}

function scheduleNonVital(fn) {
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(fn, { timeout: 200 });
  } else {
    setTimeout(fn, 0);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (initialized) return;
  initialized = true;
  scheduleOfflineSupport();
  const isEmbedded = Boolean(document.documentElement?.classList?.contains?.("embedded"));
  applyStandalonePreferences({ allowThemeSheet: !isEmbedded });
  // The parent desktop already owns the clock, menus, effects and visitor counter.
  if (isEmbedded) return;
  initTaskbar(); // before initSounds and initMenus: they wire its buttons
  initMenus();
  initSounds();
  renderToolGallery();
  initSplash();
  initHitCounter();
  bindLifecycle();
  syncIdleState();
  scheduleNonVital(() => {
    void initStickers();
    void renderServices();
    initSparkles();
  });
});
