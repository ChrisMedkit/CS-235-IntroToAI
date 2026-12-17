// Set this before the first paint. A standalone tab always gets the full page.
if (window.frameElement?.matches("#desktop .app-window > iframe.app-frame")) {
  document.documentElement.classList.add("embedded");
}
