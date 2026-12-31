// Minimal runtime adapter bridge for Christopia's CS tool pages.
// Keeps full document validation/serialization (cs-documents.js) off the startup path.

export const CS_ADAPTER_SYMBOL = Symbol.for("christopia.csAdapter");
export const CS_APP_IDS = Object.freeze(["sorting", "structures", "graphs", "bigo", "regex", "cs-lab"]);

export function registerCSAdapter(appId, adapter, win = globalThis.window) {
  if (typeof appId !== "string" || !CS_APP_IDS.includes(appId)) {
    throw new RangeError(`Unknown CS app: ${String(appId)}`);
  }
  if (!win || typeof win !== "object") return;
  win[CS_ADAPTER_SYMBOL] = { appId, ...adapter };
}

export function getCSAdapter(appId, doc) {
  const adapter = doc?.defaultView?.[CS_ADAPTER_SYMBOL];
  if (!adapter) return null;
  if (adapter.appId !== appId) {
    throw new RangeError(`Document belongs to "${adapter.appId}", expected "${appId}".`);
  }
  return adapter;
}
