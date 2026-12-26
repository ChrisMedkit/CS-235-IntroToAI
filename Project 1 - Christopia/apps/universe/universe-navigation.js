import { TOOLS } from "../../shared/contracts/tools.js";

const TOOL_MAP = new Map(TOOLS.map((tool) => [tool.id, tool]));

/**
 * Return true when the Universe view should default to the lightweight list
 * layout rather than an animated spatial view.
 */
export function preferList(win = globalThis.window) {
  if (!win) return true;
  if (win.navigator?.connection?.saveData) return true;

  const mem = win.navigator?.deviceMemory;
  if (typeof mem === "number" && Number.isFinite(mem) && mem <= 2) return true;

  const supportsTransform =
    typeof win.CSS?.supports === "function"
      ? win.CSS.supports("transform", "none")
      : typeof win.document?.documentElement?.style?.transform === "string";
  if (!supportsTransform) return true;

  try {
    if (win.matchMedia?.("(max-width: 600px)")?.matches) return true;
  } catch {
    // Ignore matchMedia failures in restricted environments.
  }

  return false;
}

/**
 * Return true when either the OS/browser media query or Christopia's own
 * `data-astra-motion="reduce"` preference requests reduced motion.
 */
export function prefersReducedMotion(win = globalThis.window) {
  if (!win) return false;

  let systemReduced = false;
  try {
    systemReduced = Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    systemReduced = false;
  }
  if (systemReduced) return true;

  return win.document?.documentElement?.dataset?.astraMotion === "reduce";
}

function isExternalLink(link, win) {
  const winOrigin = win?.location?.origin;
  if (link.origin && winOrigin && winOrigin !== "null" && link.origin !== winOrigin) {
    return true;
  }

  const rawHref = link.getAttribute?.("href") ?? link.href;
  if (!rawHref) return false;

  const baseHref = win?.location?.href || win?.document?.baseURI || "https://christopia.local/";
  try {
    const baseUrl = new URL(baseHref);
    const resolved = new URL(rawHref, baseUrl);
    if (baseUrl.protocol === "file:" && resolved.protocol === "file:") {
      return false;
    }
    return resolved.origin !== baseUrl.origin;
  } catch {
    return true;
  }
}

/**
 * Delegate clicks on `a[data-universe-tool]` under `root` to launch desktop
 * windows via `shell.open(tool.id, { launcher })` while preserving standalone
 * href navigation, modified clicks, `_blank`, downloads, external links, and
 * keyboard activation.
 */
export function bindUniverseLinks({ root, shell, launcher, onLaunch, notify } = {}) {
  if (!root || typeof root.addEventListener !== "function") {
    return () => {};
  }

  const handleClick = (event) => {
    if (
      !event ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const link = event.target?.closest?.("a[data-universe-tool]");
    if (!link) return;
    if (typeof root.contains === "function" && !root.contains(link)) return;
    if (link.target && link.target.toLowerCase() !== "_self") return;
    if (link.hasAttribute?.("download") || Boolean(link.download)) return;

    const doc = root.ownerDocument || globalThis.document;
    const win = doc?.defaultView || globalThis.window;
    if (isExternalLink(link, win)) return;

    const toolId = link.dataset?.universeTool ?? link.getAttribute?.("data-universe-tool");
    const tool = TOOL_MAP.get(toolId);
    if (!tool) return;

    if (!shell || typeof shell.open !== "function" || tool.lifecycle?.launch !== "window") {
      return;
    }

    if (typeof shell.enabled === "function" && !shell.enabled(tool.id)) {
      event.preventDefault();
      const notifyFn =
        typeof notify === "function"
          ? notify
          : typeof shell.notify === "function"
            ? shell.notify
            : null;
      notifyFn?.(`${tool.name} is disabled in Bundled Apps.`, { kind: "warn" });
      return;
    }

    const resolvedLauncher = typeof launcher === "function" ? launcher(link) : (launcher ?? link);
    const appWin = shell.open(tool.id, { launcher: resolvedLauncher });
    if (!appWin) return;

    event.preventDefault();
    onLaunch?.(tool.id, appWin);
  };

  root.addEventListener("click", handleClick);

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    root.removeEventListener?.("click", handleClick);
  };
}
