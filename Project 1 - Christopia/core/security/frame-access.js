import { TOOLS } from "../../shared/contracts/tools.js";

export function getTool(appId) {
  return TOOLS.find((tool) => tool.id === appId) ?? null;
}

/** Social apps are never accessible to file exchange, Drive, clipboard, or menus. */
export function isAllowedApp(appId) {
  const tool = getTool(appId);
  return Boolean(tool && tool.category !== "social");
}

/** Verify the window's iframe is non-social and strictly same-origin before touching its DOM. */
export function getSameOriginDoc(win) {
  if (!win || !isAllowedApp(win.dataset?.appId)) {
    throw new Error("This window is not eligible for document operations.");
  }
  const frame = win.querySelector("iframe.app-frame");
  if (!frame) throw new Error("Window frame is missing.");
  const src = frame.getAttribute("src");
  if (src && src !== "about:blank") {
    let parsedOrigin;
    try {
      parsedOrigin = new URL(src, window.location.href).origin;
    } catch {
      throw new Error("Blocked document with invalid frame URL.");
    }
    if (parsedOrigin !== window.location.origin) {
      throw new Error("Blocked cross-origin document.");
    }
  }
  try {
    const cwin = frame.contentWindow;
    if (cwin?.location) {
      const href = cwin.location.href;
      const origin = cwin.location.origin;
      if (href && href !== "about:blank" && origin !== "null" && origin !== window.location.origin) {
        throw new Error("Blocked cross-origin document.");
      }
    }
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Document is not loaded yet.");
    return doc;
  } catch (err) {
    if (err?.message?.startsWith("Blocked cross-origin")) throw err;
    throw new Error("Blocked cross-origin or inaccessible document.");
  }
}

export async function waitForWindowDoc(win) {
  if (!win || !isAllowedApp(win.dataset?.appId)) {
    throw new Error("This window is not eligible for document operations.");
  }
  if (win.ready && typeof win.ready.then === "function") {
    await win.ready;
  } else {
    const frame = win.querySelector("iframe.app-frame");
    if (frame && frame.contentDocument?.readyState !== "complete") {
      await new Promise((resolve) => {
        frame.addEventListener("load", resolve, { once: true });
      });
    }
  }
  return getSameOriginDoc(win);
}
