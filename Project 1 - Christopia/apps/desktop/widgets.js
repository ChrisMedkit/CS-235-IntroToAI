// Christopia Q Desktop Widgets: standalone, local-only, accessible Win98 widgets.

export const STORAGE_KEY = "christopia:astra-widgets:v1";
export const WIDGET_IDS = Object.freeze(["clock", "calendar", "timer"]);
export const DEFAULT_TIMER_MINUTES = 25;
export const MIN_TIMER_MINUTES = 1;
export const MAX_TIMER_MINUTES = 120;

const SVG_NS = "http://www.w3.org/2000/svg";
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const WIDGET_META = Object.freeze({
  clock: Object.freeze({
    id: "clock",
    title: "Analog Clock",
    description: "Real-time analog dial with digital readout",
  }),
  calendar: Object.freeze({
    id: "calendar",
    title: "Mini Calendar",
    description: "Compact month view with quick navigation",
  }),
  timer: Object.freeze({
    id: "timer",
    title: "Focus Timer",
    description: "Silent adjustable countdown with pause & finish",
  }),
});

export function createDefaultPrefs() {
  return {
    order: [...WIDGET_IDS],
    enabled: {
      clock: false,
      calendar: false,
      timer: false,
    },
    timerMinutes: DEFAULT_TIMER_MINUTES,
  };
}

export function clampTimerMinutes(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_TIMER_MINUTES;
  return Math.min(MAX_TIMER_MINUTES, Math.max(MIN_TIMER_MINUTES, Math.round(n)));
}

export function sanitizePrefs(raw) {
  const defaults = createDefaultPrefs();
  if (!raw || typeof raw !== "object") return defaults;

  const seen = new Set();
  const order = [];
  if (Array.isArray(raw.order)) {
    for (const id of raw.order) {
      if (typeof id === "string" && WIDGET_IDS.includes(id) && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  for (const id of WIDGET_IDS) {
    if (!seen.has(id)) order.push(id);
  }

  const enabled = { ...defaults.enabled };
  if (raw.enabled && typeof raw.enabled === "object") {
    for (const id of WIDGET_IDS) {
      enabled[id] = raw.enabled[id] === true;
    }
  }

  const timerMinutes = clampTimerMinutes(raw.timerMinutes);
  return { order, enabled, timerMinutes };
}

function getSafeStorage(explicitStorage) {
  if (explicitStorage !== undefined) return explicitStorage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadPrefs(explicitStorage) {
  const storage = getSafeStorage(explicitStorage);
  if (!storage || typeof storage.getItem !== "function") {
    return { prefs: createDefaultPrefs(), storageBlocked: true };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { prefs: createDefaultPrefs(), storageBlocked: false };
    const parsed = JSON.parse(raw);
    return { prefs: sanitizePrefs(parsed), storageBlocked: false };
  } catch {
    return { prefs: createDefaultPrefs(), storageBlocked: true };
  }
}

export function savePrefs(explicitStorage, prefs) {
  const storage = getSafeStorage(explicitStorage);
  if (!storage || typeof storage.setItem !== "function") return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitizePrefs(prefs)));
    return true;
  } catch {
    return false;
  }
}

export function moveOrder(order, id, direction) {
  const list = Array.isArray(order) ? [...order] : [...WIDGET_IDS];
  const idx = list.indexOf(id);
  if (idx === -1) return list;
  const target = idx + (direction < 0 ? -1 : 1);
  if (target < 0 || target >= list.length) return list;
  const [item] = list.splice(idx, 1);
  list.splice(target, 0, item);
  return list;
}

export function getClockAngles(date) {
  const d = date instanceof Date ? date : new Date(date);
  const hours = d.getHours() % 12;
  const minutes = d.getMinutes();
  const seconds = d.getSeconds();
  return {
    hourDeg: (hours + minutes / 60) * 30,
    minuteDeg: (minutes + seconds / 60) * 6,
    secondDeg: seconds * 6,
  };
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

export function formatDigitalTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  const timeText = `${pad2(hours12)}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())} ${period}`;
  const dateText = `${SHORT_DAYS[d.getDay()]}, ${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`;
  return { timeText, dateText };
}

export function shiftCalendarMonth(year, month, delta) {
  const total = year * 12 + month + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12;
  return { year: nextYear, month: nextMonth };
}

export function buildCalendarMonth(year, month, todayDate = new Date()) {
  const firstDay = new Date(year, month, 1);
  const firstWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const isCurrentMonth =
    todayDate.getFullYear() === year && todayDate.getMonth() === month;
  const todayDay = isCurrentMonth ? todayDate.getDate() : -1;

  const cells = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ day: null, isToday: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push({ day, isToday: day === todayDay });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, isToday: false });
  }

  return {
    year,
    month,
    label: `${MONTHS[month]} ${year}`,
    firstWeekday,
    daysInMonth,
    cells,
  };
}

export function formatCountdown(ms) {
  const clamped = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSeconds = clamped === 0 ? 0 : Math.ceil(clamped / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

function makeEl(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "dataset") {
      Object.assign(node.dataset, value);
    } else if (key === "attrs") {
      for (const [attr, attrVal] of Object.entries(value)) {
        if (attrVal !== undefined && attrVal !== null) {
          node.setAttribute(attr, String(attrVal));
        }
      }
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

function makeSvg(doc, viewBox, width, height, className, nodes) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const [tag, attrs] of nodes) {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, String(v));
    }
    svg.append(node);
  }
  return svg;
}

function buildWidgetIcon(doc, id, size = 16, className = "astra-widget-title-icon") {
  if (id === "clock") {
    return makeSvg(doc, "0 0 24 24", size, size, className, [
      ["circle", { cx: 12, cy: 12, r: 9.5, fill: "#ffffff", stroke: "#083d5c", "stroke-width": 1.6 }],
      ["circle", { cx: 12, cy: 12, r: 7.5, fill: "#e6f5fd" }],
      ["path", { d: "M12 7v5l3.5 2", fill: "none", stroke: "#0b5f8f", "stroke-width": 1.8, "stroke-linecap": "round" }],
      ["circle", { cx: 12, cy: 12, r: 1.2, fill: "#083d5c" }],
    ]);
  }
  if (id === "calendar") {
    return makeSvg(doc, "0 0 24 24", size, size, className, [
      ["rect", { x: 3, y: 4.5, width: 18, height: 16.5, rx: 1.5, fill: "#ffffff", stroke: "#083d5c", "stroke-width": 1.5 }],
      ["rect", { x: 3, y: 4.5, width: 18, height: 5, rx: 1, fill: "#2c92d5", stroke: "#083d5c", "stroke-width": 1.5 }],
      ["path", { d: "M8 2.5v3.5M16 2.5v3.5", stroke: "#083d5c", "stroke-width": 1.8, "stroke-linecap": "round" }],
      ["rect", { x: 7, y: 12, width: 3, height: 3, fill: "#ffd859" }],
      ["rect", { x: 11.5, y: 12, width: 3, height: 3, fill: "#7ec8f2" }],
      ["rect", { x: 16, y: 12, width: 2.5, height: 3, fill: "#7ec8f2" }],
    ]);
  }
  return makeSvg(doc, "0 0 24 24", size, size, className, [
    ["circle", { cx: 12, cy: 13, r: 8, fill: "#fff7da", stroke: "#083d5c", "stroke-width": 1.5 }],
    ["path", { d: "M9.5 2.5h5M12 2.5v2.5", stroke: "#083d5c", "stroke-width": 1.8, "stroke-linecap": "round" }],
    ["path", { d: "M12 13V8.5M12 13l3.2 2", fill: "none", stroke: "#0b6fa4", "stroke-width": 1.8, "stroke-linecap": "round" }],
    ["circle", { cx: 12, cy: 13, r: 1.2, fill: "#083d5c" }],
  ]);
}

function buildClockDialSvg(doc) {
  const nodes = [
    ["circle", { cx: 50, cy: 50, r: 46, fill: "#d9f1fc", stroke: "#083d5c", "stroke-width": 3 }],
    ["circle", { cx: 50, cy: 50, r: 41, fill: "#ffffff", stroke: "#7ec8f2", "stroke-width": 1.5 }],
    ["circle", { cx: 50, cy: 50, r: 32, fill: "#f4fafd" }],
  ];
  for (let i = 0; i < 12; i++) {
    const angle = (i * 30 * Math.PI) / 180;
    const isMajor = i % 3 === 0;
    const r1 = isMajor ? 33 : 36;
    const r2 = 39.5;
    nodes.push([
      "line",
      {
        x1: (50 + Math.sin(angle) * r1).toFixed(2),
        y1: (50 - Math.cos(angle) * r1).toFixed(2),
        x2: (50 + Math.sin(angle) * r2).toFixed(2),
        y2: (50 - Math.cos(angle) * r2).toFixed(2),
        stroke: isMajor ? "#083d5c" : "#5a9ec2",
        "stroke-width": isMajor ? 2.4 : 1.3,
        "stroke-linecap": "round",
      },
    ]);
  }
  nodes.push(
    ["line", { class: "astra-clock-hand-hour", x1: 50, y1: 50, x2: 50, y2: 27, stroke: "#083d5c", "stroke-width": 3.4, "stroke-linecap": "round" }],
    ["line", { class: "astra-clock-hand-minute", x1: 50, y1: 50, x2: 50, y2: 18, stroke: "#0b6fa4", "stroke-width": 2.4, "stroke-linecap": "round" }],
    ["line", { class: "astra-clock-hand-second", x1: 50, y1: 56, x2: 50, y2: 15, stroke: "#d9480f", "stroke-width": 1.4, "stroke-linecap": "round" }],
    ["circle", { cx: 50, cy: 50, r: 3.2, fill: "#ffd859", stroke: "#083d5c", "stroke-width": 1.2 }],
  );
  return makeSvg(doc, "0 0 100 100", 78, 78, "astra-clock-dial", nodes);
}

const activeControllers = new WeakMap();

/**
 * Install Christopia Q desktop widgets on tools.html.
 * Works independently of Universe and safely handles blocked localStorage & bfcache.
 */
export function installWidgets(options = {}) {
  const doc = options.doc ?? globalThis.document;
  const win = options.win ?? globalThis.window;
  const now = options.now ?? (() => Date.now());
  const setIntervalFn = options.setInterval ?? ((fn, ms) => win.setInterval(fn, ms));
  const clearIntervalFn = options.clearInterval ?? ((id) => win.clearInterval(id));

  if (!doc) return null;

  const openBtn = doc.getElementById("astra-widgets-open");
  const rowEl = doc.getElementById("astra-widgets-row");
  const barEl = doc.getElementById("universe-bar");
  if (!openBtn || !rowEl) return null;

  const existing = activeControllers.get(openBtn);
  if (existing && !existing.getState().destroyed) {
    return existing;
  }

  if (barEl) barEl.hidden = false;
  openBtn.hidden = false;

  const loaded = loadPrefs(options.storage);
  let prefs = loaded.prefs;
  let storageBlocked = loaded.storageBlocked;
  const isDocHidden = () =>
    Boolean(doc.hidden || doc.visibilityState === "hidden");
  let suspended = isDocHidden();
  let destroyed = false;

  const currentDate = new Date(now());
  const calendarView = {
    year: currentDate.getFullYear(),
    month: currentDate.getMonth(),
  };

  const timerState = {
    status: "idle", // "idle" | "running" | "paused" | "finished"
    remainingMs: prefs.timerMinutes * 60_000,
    endTimeMs: null,
    announcement: "",
  };

  let clockIntervalId = null;
  let timerIntervalId = null;

  // Active DOM refs for partial updates without full re-render
  let clockRefs = null;
  let calendarRefs = null;
  let timerRefs = null;

  const abortController = new AbortController();
  const { signal } = abortController;
  let rowAbortController = null;
  let pickerAbortController = null;

  // Ensure picker dialog exists
  let pickerDialog = doc.getElementById("astra-widgets-picker");
  if (!pickerDialog) {
    pickerDialog = makeEl(doc, "dialog", {
      id: "astra-widgets-picker",
      className: "astra-widgets-picker window",
      attrs: { "aria-labelledby": "astra-widgets-picker-title" },
    });
    (doc.body ?? rowEl.parentNode)?.append(pickerDialog);
  }

  function persistPrefs() {
    const ok = savePrefs(options.storage, prefs);
    if (!ok) storageBlocked = true;
    return ok;
  }

  function stopClockInterval() {
    if (clockIntervalId !== null) {
      clearIntervalFn(clockIntervalId);
      clockIntervalId = null;
    }
  }

  function stopTimerInterval() {
    if (timerIntervalId !== null) {
      clearIntervalFn(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function updateClockDom() {
    if (!clockRefs) return;
    const d = new Date(now());
    const { timeText, dateText } = formatDigitalTime(d);
    if (timeText !== clockRefs.lastTimeText) {
      clockRefs.lastTimeText = timeText;
      const { hourDeg, minuteDeg, secondDeg } = getClockAngles(d);
      clockRefs.hourHand.setAttribute("transform", `rotate(${hourDeg.toFixed(2)} 50 50)`);
      clockRefs.minuteHand.setAttribute("transform", `rotate(${minuteDeg.toFixed(2)} 50 50)`);
      clockRefs.secondHand.setAttribute("transform", `rotate(${secondDeg.toFixed(2)} 50 50)`);
      clockRefs.digitalEl.textContent = timeText;
    }
    if (dateText !== clockRefs.lastDateText) {
      clockRefs.lastDateText = dateText;
      clockRefs.dateEl.textContent = dateText;
    }
  }

  function ensureClockInterval() {
    stopClockInterval();
    if (suspended || destroyed || isDocHidden() || !prefs.enabled.clock || !clockRefs) return;
    updateClockDom();
    clockIntervalId = setIntervalFn(updateClockDom, 1000);
  }

  function updateCalendarDom() {
    if (!calendarRefs) return;
    const today = new Date(now());
    const key = `${calendarView.year}-${calendarView.month}-${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
    if (key === calendarRefs.lastKey) return;
    calendarRefs.lastKey = key;
    const model = buildCalendarMonth(calendarView.year, calendarView.month, today);
    calendarRefs.todayBtn.textContent = model.label;
    const cells = [];
    for (const dow of WEEKDAYS) {
      cells.push(makeEl(doc, "span", { className: "astra-cal-dow", textContent: dow }));
    }
    for (const cell of model.cells) {
      if (cell.day === null) {
        cells.push(makeEl(doc, "span", { className: "astra-cal-cell is-empty", textContent: "." , attrs: { "aria-hidden": "true" } }));
      } else {
        const cls = cell.isToday ? "astra-cal-cell is-today" : "astra-cal-cell";
        const attrs = cell.isToday ? { "aria-current": "date" } : {};
        cells.push(makeEl(doc, "span", { className: cls, textContent: String(cell.day), attrs }));
      }
    }
    calendarRefs.gridEl.replaceChildren(...cells);
  }

  function syncTimerRemaining() {
    if (timerState.status === "running" && timerState.endTimeMs !== null) {
      const rem = Math.max(0, timerState.endTimeMs - now());
      timerState.remainingMs = rem;
      if (rem === 0) {
        timerState.status = "finished";
        timerState.endTimeMs = null;
        timerState.announcement = "Focus session complete.";
        stopTimerInterval();
      }
    }
  }

  function updateTimerDom() {
    if (!timerRefs) return;
    syncTimerRemaining();
    const countdown = formatCountdown(timerState.remainingMs);
    if (countdown !== timerRefs.lastCountdown) {
      timerRefs.lastCountdown = countdown;
      timerRefs.displayEl.textContent = countdown;
    }
    if (timerState.status !== timerRefs.lastStatus) {
      timerRefs.lastStatus = timerState.status;
      const badgeMap = {
        idle: "Ready",
        running: "Focusing",
        paused: "Paused",
        finished: "Complete",
      };
      timerRefs.badgeEl.textContent = badgeMap[timerState.status] ?? "Ready";
      timerRefs.badgeEl.dataset.state = timerState.status;
      timerRefs.primaryBtn.textContent =
        timerState.status === "running"
          ? "Pause"
          : timerState.status === "paused"
            ? "Resume"
            : "Start";
      timerRefs.primaryBtn.setAttribute(
        "aria-pressed",
        timerState.status === "running" ? "true" : "false",
      );
      timerRefs.finishBtn.disabled = timerState.status === "finished";
      const isRunning = timerState.status === "running";
      for (const btn of timerRefs.adjustBtns) {
        btn.disabled = isRunning;
      }
      for (const presetBtn of timerRefs.presetBtns) {
        presetBtn.disabled = isRunning;
      }
    }
    if (prefs.timerMinutes !== timerRefs.lastMinutes) {
      timerRefs.lastMinutes = prefs.timerMinutes;
      for (const presetBtn of timerRefs.presetBtns) {
        const mins = Number(presetBtn.dataset.timerPreset);
        presetBtn.setAttribute("aria-pressed", mins === prefs.timerMinutes ? "true" : "false");
      }
    }
    if (timerState.announcement !== timerRefs.lastAnnouncement) {
      timerRefs.lastAnnouncement = timerState.announcement;
      timerRefs.statusEl.textContent = timerState.announcement;
    }
  }

  function ensureTimerInterval() {
    stopTimerInterval();
    if (
      suspended ||
      destroyed ||
      isDocHidden() ||
      !prefs.enabled.timer ||
      timerState.status !== "running"
    ) {
      return;
    }
    timerIntervalId = setIntervalFn(updateTimerDom, 500);
  }

  function buildWidgetCard(id, bodyNode, cardSignal) {
    const meta = WIDGET_META[id];
    const hideBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-widget-hide-btn",
      textContent: "×",
      attrs: {
        "aria-label": `Hide ${meta.title}`,
        title: `Hide ${meta.title}`,
      },
    });
    hideBtn.addEventListener(
      "click",
      () => {
        const hadFocus = doc.activeElement === hideBtn;
        toggleWidget(id, false);
        if (hadFocus) {
          const nextBtn = rowEl.querySelector?.(".astra-widget-hide-btn");
          if (nextBtn) nextBtn.focus?.();
          else if (openBtn.isConnected !== false && !openBtn.hidden) openBtn.focus?.();
        }
      },
      { signal: cardSignal },
    );

    const titleBar = makeEl(
      doc,
      "div",
      { className: "title-bar astra-widget-title-bar" },
      makeEl(
        doc,
        "h2",
        { className: "title-bar-text" },
        buildWidgetIcon(doc, id, 15),
        makeEl(doc, "span", { textContent: meta.title }),
      ),
      hideBtn,
    );

    return makeEl(
      doc,
      "article",
      {
        className: "window astra-widget",
        dataset: { widgetId: id },
        attrs: { "aria-label": meta.title },
      },
      titleBar,
      makeEl(doc, "div", { className: "window-body astra-widget-body" }, bodyNode),
    );
  }

  function renderClockWidget(cardSignal) {
    const dial = buildClockDialSvg(doc);
    const digitalEl = makeEl(doc, "time", { className: "astra-clock-digital" });
    const dateEl = makeEl(doc, "span", { className: "astra-clock-date" });
    const layout = makeEl(
      doc,
      "div",
      { className: "astra-clock-layout" },
      dial,
      makeEl(doc, "div", { className: "astra-clock-readout" }, digitalEl, dateEl),
    );
    clockRefs = {
      hourHand: dial.querySelector(".astra-clock-hand-hour"),
      minuteHand: dial.querySelector(".astra-clock-hand-minute"),
      secondHand: dial.querySelector(".astra-clock-hand-second"),
      digitalEl,
      dateEl,
      lastTimeText: null,
      lastDateText: null,
    };
    updateClockDom();
    return buildWidgetCard("clock", layout, cardSignal);
  }

  function renderCalendarWidget(cardSignal) {
    const prevBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-cal-nav-btn",
      textContent: "◀",
      attrs: { "aria-label": "Previous month" },
    });
    const todayBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-cal-today-btn",
      attrs: { title: "Jump to current month" },
    });
    const nextBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-cal-nav-btn",
      textContent: "▶",
      attrs: { "aria-label": "Next month" },
    });

    prevBtn.addEventListener(
      "click",
      () => {
        const shifted = shiftCalendarMonth(calendarView.year, calendarView.month, -1);
        calendarView.year = shifted.year;
        calendarView.month = shifted.month;
        updateCalendarDom();
      },
      { signal: cardSignal },
    );
    nextBtn.addEventListener(
      "click",
      () => {
        const shifted = shiftCalendarMonth(calendarView.year, calendarView.month, 1);
        calendarView.year = shifted.year;
        calendarView.month = shifted.month;
        updateCalendarDom();
      },
      { signal: cardSignal },
    );
    todayBtn.addEventListener(
      "click",
      () => {
        const d = new Date(now());
        calendarView.year = d.getFullYear();
        calendarView.month = d.getMonth();
        updateCalendarDom();
      },
      { signal: cardSignal },
    );

    const gridEl = makeEl(doc, "div", {
      className: "astra-cal-grid",
      attrs: { role: "grid", "aria-label": "Month calendar" },
    });
    calendarRefs = { todayBtn, gridEl, lastKey: null };
    updateCalendarDom();

    const wrap = makeEl(
      doc,
      "div",
      { className: "astra-cal-wrap" },
      makeEl(doc, "div", { className: "astra-cal-header" }, prevBtn, todayBtn, nextBtn),
      gridEl,
    );
    return buildWidgetCard("calendar", wrap, cardSignal);
  }

  function renderTimerWidget(cardSignal) {
    const art = buildWidgetIcon(doc, "timer", 28, "astra-timer-art");
    const displayEl = makeEl(doc, "span", {
      className: "astra-timer-display",
      attrs: { "aria-live": "off" },
    });
    const badgeEl = makeEl(doc, "span", { className: "astra-timer-badge" });
    const top = makeEl(
      doc,
      "div",
      { className: "astra-timer-top" },
      makeEl(doc, "div", { className: "astra-timer-face" }, art, displayEl),
      badgeEl,
    );

    const minusBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-timer-btn",
      textContent: "-1m",
      attrs: { "aria-label": "Decrease focus duration by 1 minute" },
    });
    const plusBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-timer-btn",
      textContent: "+1m",
      attrs: { "aria-label": "Increase focus duration by 1 minute" },
    });
    minusBtn.addEventListener("click", () => setTimerMinutes(prefs.timerMinutes - 1), {
      signal: cardSignal,
    });
    plusBtn.addEventListener("click", () => setTimerMinutes(prefs.timerMinutes + 1), {
      signal: cardSignal,
    });

    const presetBtns = [15, 25, 45].map((mins) => {
      const btn = makeEl(doc, "button", {
        type: "button",
        className: "astra-timer-btn",
        textContent: `${mins}m`,
        dataset: { timerPreset: String(mins) },
        attrs: { "aria-label": `Set focus timer to ${mins} minutes`, "aria-pressed": "false" },
      });
      btn.addEventListener("click", () => setTimerMinutes(mins), { signal: cardSignal });
      return btn;
    });

    const adjustRow = makeEl(
      doc,
      "div",
      { className: "astra-timer-adjust", attrs: { role: "group", "aria-label": "Adjust duration" } },
      minusBtn,
      ...presetBtns,
      plusBtn,
    );

    const primaryBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-timer-btn",
      textContent: "Start",
    });
    const resetBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-timer-btn",
      textContent: "Reset",
    });
    const finishBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-timer-btn",
      textContent: "Finish",
    });

    primaryBtn.addEventListener(
      "click",
      () => {
        if (timerState.status === "running") pauseTimer();
        else startTimer();
      },
      { signal: cardSignal },
    );
    resetBtn.addEventListener("click", () => resetTimer(), { signal: cardSignal });
    finishBtn.addEventListener("click", () => finishTimer(), { signal: cardSignal });

    const controlsRow = makeEl(
      doc,
      "div",
      { className: "astra-timer-controls", attrs: { role: "group", "aria-label": "Timer controls" } },
      primaryBtn,
      resetBtn,
      finishBtn,
    );

    const statusEl = makeEl(doc, "p", {
      className: "astra-timer-status",
      attrs: { role: "status", "aria-live": "polite" },
    });

    timerRefs = {
      displayEl,
      badgeEl,
      primaryBtn,
      resetBtn,
      finishBtn,
      adjustBtns: [minusBtn, plusBtn],
      presetBtns,
      statusEl,
      lastCountdown: null,
      lastStatus: null,
      lastMinutes: null,
      lastAnnouncement: null,
    };
    updateTimerDom();

    const wrap = makeEl(doc, "div", { className: "astra-timer-wrap" }, top, adjustRow, controlsRow, statusEl);
    return buildWidgetCard("timer", wrap, cardSignal);
  }

  function renderRow() {
    rowAbortController?.abort();
    rowAbortController = new AbortController();
    const rowSignal = rowAbortController.signal;

    clockRefs = null;
    calendarRefs = null;
    timerRefs = null;

    const nodes = [];
    for (const id of prefs.order) {
      if (!prefs.enabled[id]) continue;
      if (id === "clock") nodes.push(renderClockWidget(rowSignal));
      else if (id === "calendar") nodes.push(renderCalendarWidget(rowSignal));
      else if (id === "timer") nodes.push(renderTimerWidget(rowSignal));
    }

    rowEl.replaceChildren(...nodes);
    rowEl.hidden = nodes.length === 0;

    if (prefs.enabled.clock) ensureClockInterval();
    else stopClockInterval();

    if (prefs.enabled.timer && timerState.status === "running") ensureTimerInterval();
    else stopTimerInterval();
  }

  function renderPicker(focusTarget) {
    pickerAbortController?.abort();
    pickerAbortController = new AbortController();
    const pickerSignal = pickerAbortController.signal;

    const closeX = makeEl(doc, "button", {
      type: "button",
      className: "astra-widgets-picker-btn",
      textContent: "×",
      attrs: { "aria-label": "Close widgets picker" },
    });
    closeX.addEventListener("click", () => closePicker(true), { signal: pickerSignal });

    const titleBar = makeEl(
      doc,
      "div",
      { className: "title-bar astra-widgets-picker-title-bar" },
      makeEl(
        doc,
        "h2",
        { id: "astra-widgets-picker-title", className: "title-bar-text" },
        makeEl(doc, "span", { textContent: "Desktop Widgets" }),
      ),
      closeX,
    );

    const listEl = makeEl(doc, "ul", { className: "astra-widgets-picker-list" });
    prefs.order.forEach((id, index) => {
      const meta = WIDGET_META[id];
      const checkbox = makeEl(doc, "input", {
        type: "checkbox",
        checked: Boolean(prefs.enabled[id]),
        dataset: { widgetToggle: id },
        attrs: { "aria-label": `Show ${meta.title}` },
      });
      checkbox.addEventListener(
        "change",
        () => {
          toggleWidget(id, checkbox.checked, {
            focusTarget: `[data-widget-toggle="${id}"]`,
          });
        },
        { signal: pickerSignal },
      );

      const toggleLabel = makeEl(
        doc,
        "label",
        { className: "astra-widgets-picker-toggle" },
        checkbox,
        buildWidgetIcon(doc, id, 20),
        makeEl(
          doc,
          "span",
          { className: "astra-widgets-picker-meta" },
          makeEl(doc, "span", { className: "astra-widgets-picker-name", textContent: meta.title }),
          makeEl(doc, "span", { className: "astra-widgets-picker-desc", textContent: meta.description }),
        ),
      );

      const upBtn = makeEl(doc, "button", {
        type: "button",
        className: "astra-widgets-picker-btn",
        textContent: "↑",
        disabled: index === 0,
        dataset: { widgetMove: `${id}:up` },
        attrs: { "aria-label": `Move ${meta.title} up` },
      });
      const downBtn = makeEl(doc, "button", {
        type: "button",
        className: "astra-widgets-picker-btn",
        textContent: "↓",
        disabled: index === prefs.order.length - 1,
        dataset: { widgetMove: `${id}:down` },
        attrs: { "aria-label": `Move ${meta.title} down` },
      });

      upBtn.addEventListener(
        "click",
        () => {
          moveWidget(id, -1);
          const nextIdx = prefs.order.indexOf(id);
          const selector =
            nextIdx === 0
              ? `[data-widget-move="${id}:down"]`
              : `[data-widget-move="${id}:up"]`;
          pickerDialog.querySelector(selector)?.focus?.();
        },
        { signal: pickerSignal },
      );
      downBtn.addEventListener(
        "click",
        () => {
          moveWidget(id, 1);
          const nextIdx = prefs.order.indexOf(id);
          const selector =
            nextIdx === prefs.order.length - 1
              ? `[data-widget-move="${id}:up"]`
              : `[data-widget-move="${id}:down"]`;
          pickerDialog.querySelector(selector)?.focus?.();
        },
        { signal: pickerSignal },
      );

      listEl.append(
        makeEl(
          doc,
          "li",
          { className: "astra-widgets-picker-item", dataset: { pickerWidgetId: id } },
          toggleLabel,
          makeEl(doc, "div", { className: "astra-widgets-picker-reorder" }, upBtn, downBtn),
        ),
      );
    });

    const bodyEl = makeEl(
      doc,
      "div",
      { className: "window-body astra-widgets-picker-body" },
      makeEl(doc, "p", {
        className: "astra-widgets-picker-intro",
        textContent: "Toggle and reorder compact desktop widgets shown above your folders.",
      }),
      listEl,
    );

    const resetBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-widgets-picker-btn",
      textContent: "Reset defaults",
      dataset: { widgetReset: "true" },
    });
    resetBtn.addEventListener(
      "click",
      () => {
        prefs = createDefaultPrefs();
        timerState.status = "idle";
        timerState.remainingMs = prefs.timerMinutes * 60_000;
        timerState.endTimeMs = null;
        timerState.announcement = "";
        persistPrefs();
        renderRow();
        renderPicker('[data-widget-reset="true"]');
      },
      { signal: pickerSignal },
    );

    const doneBtn = makeEl(doc, "button", {
      type: "button",
      className: "astra-widgets-picker-btn",
      textContent: "Done",
    });
    doneBtn.addEventListener("click", () => closePicker(true), { signal: pickerSignal });

    const noteText = storageBlocked
      ? "Storage blocked — changes apply for this session only."
      : "Saved locally in this browser.";
    const footerEl = makeEl(
      doc,
      "div",
      { className: "astra-widgets-picker-footer" },
      makeEl(doc, "p", { className: "astra-widgets-picker-note", textContent: noteText }),
      makeEl(doc, "div", { className: "astra-widgets-picker-actions" }, resetBtn, doneBtn),
    );

    pickerDialog.replaceChildren(titleBar, bodyEl, footerEl);
    if (focusTarget) {
      pickerDialog.querySelector(focusTarget)?.focus?.();
    }
  }

  function openPicker() {
    if (destroyed) return;
    renderPicker();
    if (typeof pickerDialog.showModal === "function") {
      if (!pickerDialog.open) pickerDialog.showModal();
    } else {
      pickerDialog.open = true;
      pickerDialog.setAttribute?.("open", "");
    }
    openBtn.setAttribute("aria-expanded", "true");
    pickerDialog.querySelector("input[type='checkbox']")?.focus?.();
  }

  function closePicker(restoreFocus = false) {
    if (typeof pickerDialog.close === "function") {
      if (pickerDialog.open) pickerDialog.close();
    } else {
      pickerDialog.open = false;
      pickerDialog.removeAttribute?.("open");
    }
    openBtn.setAttribute("aria-expanded", "false");
    if (restoreFocus && openBtn.isConnected !== false && !openBtn.hidden) {
      openBtn.focus?.();
    }
  }

  function toggleWidget(id, nextEnabled, toggleOptions = {}) {
    if (!WIDGET_IDS.includes(id)) return false;
    const focusTarget =
      toggleOptions?.focusTarget ??
      (doc.activeElement?.dataset?.widgetToggle
        ? `[data-widget-toggle="${doc.activeElement.dataset.widgetToggle}"]`
        : null);
    prefs = {
      ...prefs,
      enabled: {
        ...prefs.enabled,
        [id]: typeof nextEnabled === "boolean" ? nextEnabled : !prefs.enabled[id],
      },
    };
    persistPrefs();
    renderRow();
    if (pickerDialog.open) renderPicker(focusTarget);
    return prefs.enabled[id];
  }

  function moveWidget(id, direction) {
    const nextOrder = moveOrder(prefs.order, id, direction);
    prefs = { ...prefs, order: nextOrder };
    persistPrefs();
    renderRow();
    if (pickerDialog.open) renderPicker();
    return [...prefs.order];
  }

  function setTimerMinutes(minutes) {
    if (timerState.status === "running") return prefs.timerMinutes;
    const clamped = clampTimerMinutes(minutes);
    prefs = { ...prefs, timerMinutes: clamped };
    timerState.status = "idle";
    timerState.remainingMs = clamped * 60_000;
    timerState.endTimeMs = null;
    timerState.announcement = `Focus duration set to ${clamped} minutes.`;
    persistPrefs();
    updateTimerDom();
    return clamped;
  }

  function startTimer() {
    if (timerState.status === "running") return;
    if (timerState.status === "finished" || timerState.remainingMs <= 0) {
      timerState.remainingMs = prefs.timerMinutes * 60_000;
    }
    timerState.status = "running";
    timerState.endTimeMs = now() + timerState.remainingMs;
    timerState.announcement = "Focus timer started.";
    updateTimerDom();
    ensureTimerInterval();
  }

  function pauseTimer() {
    if (timerState.status !== "running") return;
    syncTimerRemaining();
    if (timerState.status === "running") {
      timerState.status = "paused";
      timerState.endTimeMs = null;
      timerState.announcement = "Focus timer paused.";
    }
    stopTimerInterval();
    updateTimerDom();
  }

  function resetTimer() {
    stopTimerInterval();
    timerState.status = "idle";
    timerState.remainingMs = prefs.timerMinutes * 60_000;
    timerState.endTimeMs = null;
    timerState.announcement = "Focus timer reset.";
    updateTimerDom();
  }

  function finishTimer() {
    stopTimerInterval();
    timerState.status = "finished";
    timerState.remainingMs = 0;
    timerState.endTimeMs = null;
    timerState.announcement = "Focus session complete.";
    updateTimerDom();
  }

  function suspend() {
    suspended = true;
    stopClockInterval();
    stopTimerInterval();
  }

  function resume() {
    if (destroyed || isDocHidden()) return;
    suspended = false;
    if (prefs.enabled.clock) ensureClockInterval();
    if (prefs.enabled.calendar) updateCalendarDom();
    if (prefs.enabled.timer) {
      updateTimerDom();
      if (timerState.status === "running") ensureTimerInterval();
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    activeControllers.delete(openBtn);
    suspend();
    closePicker(false);
    rowAbortController?.abort();
    pickerAbortController?.abort();
    abortController.abort();
    clockRefs = null;
    calendarRefs = null;
    timerRefs = null;
  }

  openBtn.addEventListener(
    "click",
    () => {
      if (pickerDialog.open) closePicker(true);
      else openPicker();
    },
    { signal },
  );

  pickerDialog.addEventListener(
    "cancel",
    (event) => {
      event.preventDefault?.();
      closePicker(true);
    },
    { signal },
  );

  pickerDialog.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        event.preventDefault?.();
        event.stopPropagation?.();
        closePicker(true);
      }
    },
    { signal },
  );

  doc.addEventListener?.(
    "visibilitychange",
    () => {
      if (isDocHidden()) suspend();
      else resume();
    },
    { signal },
  );

  win?.addEventListener?.("pagehide", suspend, { signal });
  win?.addEventListener?.(
    "pageshow",
    (event) => {
      if (!isDocHidden() && (event?.persisted || suspended)) resume();
    },
    { signal },
  );

  renderRow();

  const controller = {
    openPicker,
    closePicker,
    toggleWidget,
    moveWidget,
    setTimerMinutes,
    startTimer,
    pauseTimer,
    resetTimer,
    finishTimer,
    suspend,
    resume,
    destroy,
    getState() {
      return {
        prefs: sanitizePrefs(prefs),
        storageBlocked,
        suspended,
        destroyed,
        pickerOpen: Boolean(pickerDialog.open),
        rowHidden: Boolean(rowEl.hidden),
        timer: {
          status: timerState.status,
          remainingMs: timerState.remainingMs,
        },
        calendar: { ...calendarView },
      };
    },
  };
  activeControllers.set(openBtn, controller);
  return controller;
}
