// Set this before the first paint. A standalone tab always gets the full page.
let embedded = false;
try {
  embedded = Boolean(window.frameElement?.matches("#desktop .app-window > iframe.app-frame"));
} catch {
  embedded = false;
}

if (embedded) {
  document.documentElement.classList.add("embedded");
  // Prevent links inside an embedded window from replacing the app iframe with another page.
  document.addEventListener("click", (event) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = event.target.closest("a[href]");
    if (!link || link.hasAttribute("download")) return;
    const raw = link.getAttribute("href");
    if (!raw || raw.startsWith("#")) return;
    if (link.origin !== location.origin || link.pathname !== location.pathname) {
      event.preventDefault();
      if (link.origin !== location.origin || link.target === "_blank") {
        window.open(link.href, "_blank", "noopener,noreferrer");
      }
    }
  });
}
