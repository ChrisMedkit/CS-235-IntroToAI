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
  // A same-origin navigation can still leave the original tool (including for
  // a private Social page). Check the live URL before reading the document.
  const expected = new URL(getTool(win.dataset.appId).href, window.location.href);
  try {
    for (const href of [frame.getAttribute("src"), frame.contentWindow?.location?.href]) {
      if (!href) throw new Error("Blocked missing frame URL.");
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname !== expected.pathname ||
          url.protocol !== expected.protocol || url.username || url.password) {
        throw new Error("Blocked frame outside the selected tool.");
      }
    }
    const doc = frame.contentDocument;
    if (!doc) throw new Error("Document is not loaded yet.");
    return doc;
  } catch (err) {
    if (err?.message?.startsWith("Blocked ")) throw err;
    throw new Error("Blocked cross-origin or inaccessible document.");
  }
}

const FRAME_LOAD_TIMEOUT_MS = 15_000;

/**
 * Wait for an iframe to finish loading, failing fast on error, window detachment, or timeout.
 * @param {HTMLIFrameElement} frame
 * @param {{ win?: Element | null, timeoutMs?: number }} [options]
 * @returns {Promise<void>}
 */
export function waitForFrameLoad(frame, { win = null, timeoutMs = FRAME_LOAD_TIMEOUT_MS } = {}) {
  if (!frame || typeof frame.addEventListener !== "function") {
    return Promise.reject(new Error("Window frame is missing."));
  }
  if (win?.isConnected === false || frame.isConnected === false) {
    return Promise.reject(new Error("Window was closed before frame finished loading."));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    let pollTimer = null;

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      frame.removeEventListener?.("load", onLoad);
      frame.removeEventListener?.("error", onError);
      if (typeof document !== "undefined" && document?.removeEventListener) {
        document.removeEventListener("astra:change", onCheckDetached);
      }
    };

    const fail = (message) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    const onLoad = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (win?.isConnected === false || frame.isConnected === false) {
        reject(new Error("Window was closed before frame finished loading."));
        return;
      }
      resolve();
    };

    const onError = () => {
      fail("Window frame failed to load.");
    };

    const onCheckDetached = () => {
      if (win?.isConnected === false || frame.isConnected === false) {
        fail("Window was closed before frame finished loading.");
      }
    };

    frame.addEventListener("load", onLoad, { once: true });
    frame.addEventListener("error", onError, { once: true });
    if (typeof document !== "undefined" && document?.addEventListener) {
      document.addEventListener("astra:change", onCheckDetached);
    }
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => fail("Timed out waiting for window frame to load."), timeoutMs);
    }
    pollTimer = setInterval(onCheckDetached, 100);
  });
}

export async function waitForWindowDoc(win) {
  if (!win || !isAllowedApp(win.dataset?.appId)) {
    throw new Error("This window is not eligible for document operations.");
  }
  if (win.isConnected === false) {
    throw new Error("Window was closed.");
  }
  if (win.ready && typeof win.ready.then === "function") {
    await win.ready;
    if (win.isConnected === false) {
      throw new Error("Window was closed.");
    }
  } else {
    const frame = win.querySelector("iframe.app-frame");
    if (frame && frame.contentDocument?.readyState !== "complete") {
      await waitForFrameLoad(frame, { win });
    }
  }
  return getSameOriginDoc(win);
}
