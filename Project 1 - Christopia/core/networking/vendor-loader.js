// On-demand same-origin script and stylesheet loader with promise deduplication.
// Works offline via Service Worker cache; rejects cross-origin URLs.

const scriptPromises = new Map();
const stylePromises = new Map();

function resolveSameOriginUrl(relOrUrl) {
  if (typeof relOrUrl !== "string" || !relOrUrl.trim()) {
    throw new Error("Asset URL must be a non-empty string.");
  }
  const base =
    typeof window !== "undefined" && window.location?.href
      ? window.location.href
      : import.meta.url;
  const resolved = new URL(relOrUrl, base);
  if (resolved.username || resolved.password || !["http:", "https:", "file:"].includes(resolved.protocol)) {
    throw new Error("Blocked unsupported or credential-bearing asset URL.");
  }
  if (
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null" &&
    resolved.origin !== window.location.origin
  ) {
    throw new Error(`Blocked non-same-origin asset load: ${resolved.href}`);
  }
  return resolved.href;
}

/**
 * Load a same-origin classic script once, resolving when loaded.
 * @param {string} src
 * @returns {Promise<void>}
 */
export function loadScriptOnce(src) {
  let href;
  try {
    href = resolveSameOriginUrl(src);
  } catch (err) {
    return Promise.reject(err);
  }
  const existing = scriptPromises.get(href);
  if (existing) return existing;

  const promise = new Promise((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("Document is unavailable."));
      return;
    }
    const already = [...document.scripts].find((s) => s.src === href);
    if (already && already.dataset.loaded === "true") {
      resolve();
      return;
    }
    const el = already || document.createElement("script");
    const onLoad = () => {
      el.dataset.loaded = "true";
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      scriptPromises.delete(href);
      reject(new Error(`Failed to load script: ${src}`));
    };
    const cleanup = () => {
      el.removeEventListener("load", onLoad);
      el.removeEventListener("error", onError);
    };
    el.addEventListener("load", onLoad, { once: true });
    el.addEventListener("error", onError, { once: true });
    if (!already) {
      el.src = href;
      el.async = false;
      (document.head || document.documentElement).append(el);
    }
  });

  scriptPromises.set(href, promise);
  return promise;
}

/**
 * Inject a same-origin stylesheet once, resolving when loaded (or immediately if already linked).
 * @param {string} hrefInput
 * @returns {Promise<void>}
 */
export function loadStylesheetOnce(hrefInput) {
  let href;
  try {
    href = resolveSameOriginUrl(hrefInput);
  } catch (err) {
    return Promise.reject(err);
  }
  const existing = stylePromises.get(href);
  if (existing) return existing;

  const promise = new Promise((resolve) => {
    if (typeof document === "undefined") {
      resolve();
      return;
    }
    const head = document.head || document.documentElement;
    const already = [...head.querySelectorAll('link[rel="stylesheet"]')].find(
      (link) => link.href === href,
    );
    if (already) {
      resolve();
      return;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener("error", () => resolve(), { once: true });
    head.append(link);
  });

  stylePromises.set(href, promise);
  return promise;
}
