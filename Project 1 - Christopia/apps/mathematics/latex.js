// LaTeX Scratchpad page. Uses globals from KaTeX CDN scripts: renderMathInElement (auto-render).
import { toLatexDocument, SCAN_STORAGE_KEY } from "../../shared/utilities/utils.js";
import { download } from "../../shared/components/dom.js";

const SCAN_HANDOFF_KEY = "christopia:openLastScan";
const $ = (id) => document.getElementById(id);

/** Copy #latex-source into #latex-preview as text, then render $...$ / $$...$$ with KaTeX. */
function renderPreview() {
  const preview = $("latex-preview");
  preview.textContent = $("latex-source").value; // textContent, never innerHTML: the text is user input
  if (typeof renderMathInElement !== "function") {
    if (!$("latex-status").textContent) {
      $("latex-status").textContent =
        "Math renderer didn't load (offline or blocked CDN); showing plain text.";
    }
    return;
  }
  renderMathInElement(preview, {
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\[", right: "\\]", display: true },
      { left: "$", right: "$", display: false },
      { left: "\\(", right: "\\)", display: false },
    ],
    throwOnError: false, // a typo shows red in place instead of blanking the preview
  });
}

/** Put the last scan (localStorage[SCAN_STORAGE_KEY]) into the editor; say so if none. */
function loadLastScan() {
  let text = null;
  try {
    text = localStorage.getItem(SCAN_STORAGE_KEY);
  } catch {
    /* storage blocked: same as no scan */
  }
  if (!text) {
    $("latex-status").textContent = "No scan yet: scan some notes on the Notes Scanner first.";
    renderPreview();
    return;
  }
  $("latex-source").value = text;
  $("latex-status").textContent = "Loaded your last scan. Wrap math in $…$ to typeset it.";
  renderPreview();
}

/** Download toLatexDocument(source) as notes.tex. */
function downloadTex() {
  download("notes.tex", toLatexDocument($("latex-source").value, "Notes"), "application/x-tex");
  $("latex-status").textContent = "Saved notes.tex: it compiles with pdflatex or on Overleaf.";
}

function consumeScannerHandoff() {
  if (new URLSearchParams(location.search).get("from") === "scanner") return true;
  try {
    const stamp = sessionStorage.getItem(SCAN_HANDOFF_KEY);
    if (!stamp) return false;
    sessionStorage.removeItem(SCAN_HANDOFF_KEY);
    return Date.now() - Number(stamp) < 30_000;
  } catch {
    return false;
  }
}

let timer = null;
const ac = new AbortController();

function cleanup() {
  clearTimeout(timer);
  timer = null;
  ac.abort();
}

document.addEventListener(
  "DOMContentLoaded",
  () => {
    const opts = { signal: ac.signal };
    $("latex-source").addEventListener(
      "input",
      () => {
        clearTimeout(timer);
        timer = setTimeout(renderPreview, 150);
      },
      opts,
    );
    $("load-scan").addEventListener("click", loadLastScan, opts);
    $("download-tex").addEventListener("click", downloadTex, opts);
    $("clear-latex").addEventListener(
      "click",
      () => {
        $("latex-source").value = "";
        $("latex-status").textContent = "";
        renderPreview();
        $("latex-source").focus();
      },
      opts,
    );
    if (consumeScannerHandoff()) loadLastScan();
    else renderPreview();
  },
  { signal: ac.signal },
);

if (typeof window !== "undefined") {
  window.christopiaClose = cleanup;
  window.addEventListener(
    "pagehide",
    (e) => {
      if (!e?.persisted) {
        cleanup();
      } else {
        clearTimeout(timer);
        timer = null;
      }
    },
    { signal: ac.signal },
  );
}
