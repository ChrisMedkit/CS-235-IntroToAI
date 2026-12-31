// Regex Builder page. Explanation runs here (cheap); matching runs in regex-worker.js with a
// time limit, because some patterns take exponential time and would freeze the page.
import { explainRegex, PRESETS } from "./cs-lib.js";
import { registerCSAdapter } from "./cs-bridge.js";

const TIMEOUT_MS = 1000;
const TABLE_ROWS = 200; // the table lists the first 200 matches; the count and highlight show all
const LIMIT = 1000; // findMatches' default cap
const ALLOWED_FLAGS = new Set(["d", "g", "i", "m", "s", "u", "v", "y"]);

const state = {
  suspended: false,
  closed: false,
  resumeMatch: false,
};

let ac = null;
let initialized = false;

const $ = (id) => document.getElementById(id);
const hostWindow = () =>
  (typeof document !== "undefined" ? document.defaultView : null) ??
  (typeof window !== "undefined" ? window : null);

/* ---------------- Building blocks ---------------- */

/** Group blocks wrap the selected text; set blocks select their placeholder so you can type over it. */
const WRAP = {
  "()": ["(", ")"],
  "(?:)": ["(?:", ")"],
  "(?<name>)": ["(?<name>", ")"],
  "(?=)": ["(?=", ")"],
  "(?!)": ["(?!", ")"],
};
const PLACEHOLDER = { "[abc]": "abc", "[^abc]": "abc", "[a-z]": "a-z", "(?<name>)": "name" };

/** Insert a building block at the cursor in #regex-pattern (or around the selection, for groups). */
function insertToken(token) {
  if (state.closed) return;
  const input = $("regex-pattern");
  const { selectionStart: start, selectionEnd: end, value } = input;
  input.focus();
  if (WRAP[token]) {
    const [open, close] = WRAP[token];
    const selected = value.slice(start, end);
    input.setRangeText(open + selected + close, start, end, "end");
    // Empty group: put the cursor inside it.
    if (!selected) input.setSelectionRange(start + open.length, start + open.length);
  } else {
    input.setRangeText(token, start, end, "end");
  }
  const placeholder = PLACEHOLDER[token];
  if (placeholder) {
    const at = start + token.indexOf(placeholder);
    input.setSelectionRange(at, at + placeholder.length);
  }
  update();
}

/* ---------------- Rendering ---------------- */

function renderExplanation(pattern) {
  const list = $("regex-explain");
  const tokens = pattern ? explainRegex(pattern) : [];
  if (!tokens.length) {
    list.replaceChildren(
      Object.assign(document.createElement("li"), {
        textContent: "Type a pattern or click a building block.",
      }),
    );
    return;
  }
  list.replaceChildren(
    ...tokens.map(({ token, meaning }) => {
      const li = document.createElement("li");
      li.append(
        Object.assign(document.createElement("code"), { textContent: token }),
        ` ${meaning}`,
      );
      return li;
    }),
  );
}

/** Test string with <mark> around each match, built from text nodes (never innerHTML). */
function renderHighlight(text, matches) {
  const nodes = [];
  let pos = 0;
  for (const { match, index } of matches) {
    if (index > pos) nodes.push(document.createTextNode(text.slice(pos, index)));
    if (match === "") {
      // An empty match is a position, not text: show it as a thin bar.
      nodes.push(
        Object.assign(document.createElement("span"), {
          className: "empty-match",
          title: `empty match at index ${index}`,
        }),
      );
    } else {
      nodes.push(Object.assign(document.createElement("mark"), { textContent: match }));
    }
    pos = Math.max(pos, index + match.length);
  }
  nodes.push(document.createTextNode(text.slice(pos)));
  $("regex-highlight").replaceChildren(...nodes);
}

function renderTable(matches) {
  const cell = (content) => {
    const td = document.createElement("td");
    td.append(content);
    return td;
  };
  const code = (text) => Object.assign(document.createElement("code"), { textContent: text });
  const rows = matches.slice(0, TABLE_ROWS).map(({ match, index, groups }, i) => {
    const tr = document.createElement("tr");
    const groupText = groups.length
      ? groups.map((g, k) => `$${k + 1} = ${g === undefined ? "(no match)" : `"${g}"`}`).join(", ")
      : "-";
    tr.append(
      cell(String(i + 1)),
      cell(match === "" ? "(empty)" : code(match)),
      cell(String(index)),
      cell(groupText),
    );
    return tr;
  });
  if (matches.length > TABLE_ROWS) {
    const tr = document.createElement("tr");
    const td = cell(`…and ${matches.length - TABLE_ROWS} more (all are highlighted above).`);
    td.colSpan = 4;
    tr.append(td);
    rows.push(tr);
  }
  $("regex-matches").tBodies[0].replaceChildren(...rows);
}

function showResults(text, matches, replaced) {
  $("regex-count").textContent =
    matches.length >= LIMIT ? `${LIMIT}+ (stopped counting)` : matches.length;
  renderHighlight(text, matches);
  renderTable(matches);
  $("regex-replaced").textContent = replaced;
}

/* ---------------- Matching in a worker, with a time limit ---------------- */

let worker = null;
let inFlight = null; // {id, text, timer} of the request the worker is busy with
let nextId = 0;
let debounce = null;
let copyTimer = null;

function setMatching(active) {
  const bar = $("regex-match-bar");
  const cancelBtn = $("regex-cancel");
  const status = $("regex-status");
  if (bar) bar.hidden = !active;
  if (cancelBtn) cancelBtn.hidden = !active;
  if (status) status.textContent = active ? "Matching…" : "";
}

function startWorker() {
  if (state.closed || typeof Worker === "undefined") return;
  worker = new Worker(new URL("./regex-worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    if (state.closed) return;
    if (!inFlight || data.id !== inFlight.id) return; // an answer to an older request
    clearTimeout(inFlight.timer);
    const { text } = inFlight;
    inFlight = null;
    setMatching(false);
    if (data.error) {
      $("regex-error").textContent = data.error;
      showResults(text, [], "");
    } else {
      showResults(text, data.matches, data.replaced);
    }
  };
  worker.onerror = (event) => {
    if (state.closed || !inFlight) return;
    const { text } = inFlight;
    killWorker({ restart: !state.suspended });
    $("regex-error").textContent = event?.message || "Regex worker failed.";
    showResults(text, [], "");
  };
}

/** Terminate the running worker and optionally spin up a clean replacement. */
function killWorker({ restart = true } = {}) {
  clearTimeout(inFlight?.timer);
  inFlight = null;
  setMatching(false);
  if (worker) {
    worker.terminate();
    worker = null;
  }
  if (restart && !state.closed) startWorker();
}

function cancelMatch() {
  if (state.closed) return;
  clearTimeout(debounce);
  debounce = null;
  state.resumeMatch = false;
  const text = $("regex-text").value;
  if (inFlight) killWorker({ restart: !state.suspended });
  else setMatching(false);
  $("regex-error").textContent = "Cancelled matching. Edit the pattern or test string to try again.";
  showResults(text, [], "");
  $("regex-pattern")?.focus();
}

function runMatch(pattern, flags, text, replacement) {
  if (state.closed || state.suspended) return;
  if (!worker) startWorker();
  if (!worker) return;
  if (inFlight) killWorker(); // still busy with an old pattern: don't let it delay this one
  const id = ++nextId;
  setMatching(true);
  const timer = setTimeout(() => {
    if (state.closed) return;
    killWorker({ restart: !state.suspended });
    $("regex-error").textContent =
      `Stopped after ${TIMEOUT_MS / 1000} s: this pattern backtracks too much on this text ` +
      "(nested quantifiers like (a+)+ are the usual cause). Make it more specific.";
    showResults(text, [], "");
  }, TIMEOUT_MS);
  inFlight = { id, text, timer };
  worker.postMessage({ id, pattern, flags, text, replacement });
}

/** Re-run everything after any input. Syntax errors show at once; matching waits for a typing pause. */
function update({ immediate = false } = {}) {
  if (state.closed) return;
  const pattern = $("regex-pattern").value;
  const flags = $("regex-flags").value.trim();
  const text = $("regex-text").value;
  const replacement = $("regex-replace").value;
  $("regex-error").textContent = "";
  renderExplanation(pattern);
  clearTimeout(debounce);
  debounce = null;
  if (!pattern) {
    state.resumeMatch = false;
    if (inFlight) killWorker({ restart: !state.suspended });
    showResults(text, [], text);
    return;
  }
  try {
    new RegExp(pattern, flags); // compiling is fast and safe; only matching can run away
  } catch (error) {
    state.resumeMatch = false;
    if (inFlight) killWorker({ restart: !state.suspended });
    $("regex-error").textContent = error.message;
    showResults(text, [], "");
    return;
  }
  if (state.suspended) {
    state.resumeMatch = true;
    return;
  }
  if (immediate) {
    runMatch(pattern, flags, text, replacement);
  } else {
    debounce = setTimeout(() => {
      debounce = null;
      if (!state.closed && !state.suspended) runMatch(pattern, flags, text, replacement);
    }, 120);
  }
}

/* ---------------- Copy ---------------- */

/** The pattern as a JS literal: escape any "/" that isn't already escaped. */
function asLiteral(pattern, flags) {
  let body = "";
  let escaped = false;
  for (const ch of pattern) {
    if (escaped) escaped = false;
    else if (ch === "\\") escaped = true;
    else if (ch === "/") {
      body += "\\/";
      continue;
    }
    body += ch;
  }
  return `/${body || "(?:)"}/${flags}`;
}

async function copyAsJs() {
  if (state.closed) return;
  const button = $("regex-copy");
  const literal = asLiteral($("regex-pattern").value, $("regex-flags").value.trim());
  try {
    await navigator.clipboard.writeText(literal);
    button.textContent = "Copied!";
  } catch {
    button.textContent = "Couldn't copy";
    $("regex-error").textContent = `Copy this yourself: ${literal}`;
  }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => {
    copyTimer = null;
    if (!state.closed && button) button.textContent = "Copy as JavaScript";
  }, 1500);
}

/* ---------------- Lifecycle & state adapter ---------------- */

function readState() {
  if (state.closed) throw new Error("Regex instance is closed.");
  const rawFlags = ($("regex-flags").value ?? "").trim();
  const flags = [...new Set(rawFlags)]
    .filter((c) => ALLOWED_FLAGS.has(c))
    .slice(0, 7)
    .join("");
  return {
    pattern: $("regex-pattern").value,
    flags,
    preset: $("regex-preset").value,
    text: $("regex-text").value,
    replacement: $("regex-replace").value,
  };
}

async function writeState(rawState, options) {
  if (state.closed) throw new Error("Regex instance is closed.");
  const next =
    options?.validated === true
      ? rawState
      : (await import("./cs-documents.js")).validateCSState("regex", rawState);
  clearTimeout(debounce);
  debounce = null;
  if (inFlight) killWorker({ restart: !state.suspended });
  $("regex-pattern").value = next.pattern;
  $("regex-flags").value = next.flags;
  $("regex-preset").value = next.preset;
  $("regex-text").value = next.text;
  $("regex-replace").value = next.replacement;
  update({ immediate: true });
}

function suspend() {
  if (state.suspended || state.closed) return;
  state.suspended = true;
  const hadPending = Boolean(debounce || inFlight);
  clearTimeout(debounce);
  debounce = null;
  if (inFlight) killWorker({ restart: false });
  if (hadPending) state.resumeMatch = true;
}

function resume() {
  if (state.closed) return;
  const shouldMatch = state.suspended && state.resumeMatch;
  state.suspended = false;
  state.resumeMatch = false;
  if (!initialized) return;
  if (!worker) startWorker();
  if (shouldMatch) update({ immediate: true });
}

function close() {
  if (state.closed) return;
  state.closed = true;
  state.suspended = false;
  state.resumeMatch = false;
  clearTimeout(debounce);
  debounce = null;
  clearTimeout(copyTimer);
  copyTimer = null;
  killWorker({ restart: false });
  ac?.abort();
  ac = null;
}

const win = hostWindow();
if (win) {
  win.christopiaSuspend = suspend;
  win.christopiaResume = resume;
  win.christopiaClose = close;
}

function init() {
  if (initialized || state.closed) return;
  initialized = true;
  ac = new AbortController();
  const { signal } = ac;

  startWorker();
  document.querySelector(".token-palette").addEventListener(
    "click",
    (e) => {
      const button = e.target.closest("button[data-token]");
      if (button) insertToken(button.dataset.token);
    },
    { signal },
  );
  $("regex-preset").addEventListener(
    "change",
    (e) => {
      const preset = PRESETS[e.target.value];
      if (!preset) return;
      $("regex-pattern").value = preset.pattern;
      $("regex-flags").value = preset.flags;
      update({ immediate: true });
    },
    { signal },
  );
  for (const id of ["regex-pattern", "regex-flags", "regex-text", "regex-replace"]) {
    $(id).addEventListener("input", () => update(), { signal });
  }
  $("regex-copy").addEventListener("click", copyAsJs, { signal });
  $("regex-cancel")?.addEventListener("click", cancelMatch, { signal });

  win?.addEventListener?.(
    "pagehide",
    (e) => {
      if (!e.persisted) close();
      else suspend();
    },
    { signal },
  );

  registerCSAdapter("regex", { read: readState, write: writeState }, hostWindow());
  update({ immediate: true });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
