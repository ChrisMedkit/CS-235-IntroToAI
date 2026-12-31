export const SHORTCUTS = [
  { id: "next-window", keys: "Alt + Shift + ] or F6", label: "Focus next open app window" },
  {
    id: "prev-window",
    keys: "Alt + Shift + [ or Shift + F6",
    label: "Focus previous open app window",
  },
  { id: "focus-window-n", keys: "Alt + Shift + 1..9", label: "Focus open app window 1-9" },
  { id: "pin-window", keys: "Alt + Shift + T", label: "Toggle Always on Top for active window" },
  { id: "tile-windows", keys: "Alt + Shift + G", label: "Tile visible windows on this desktop" },
  { id: "cascade-windows", keys: "Alt + Shift + D", label: "Cascade visible windows on this desktop" },
  { id: "restore-minimized", keys: "Alt + Shift + R", label: "Restore all minimized windows on this desktop" },
  { id: "close-window", keys: "Alt + Shift + W", label: "Close active app window (warns if unsaved)" },
  { id: "start-menu", keys: "Alt + Shift + S", label: "Toggle Start menu" },
  { id: "preferences", keys: "Alt + Shift + P", label: "Open Desktop Preferences" },
  { id: "task-manager", keys: "Alt + Shift + M", label: "Open Task Manager" },
  { id: "catalog", keys: "Alt + Shift + C", label: "Open Bundled Apps Catalog" },
  { id: "notifications", keys: "Alt + Shift + K", label: "Open Notifications" },
  { id: "commands", keys: "Alt + Shift + F", label: "Search desktop commands" },
  { id: "shortcuts", keys: "Alt + Shift + / (or ?)", label: "Open Keyboard Shortcuts" },
  { id: "dismiss", keys: "Escape", label: "Close active controls dialog, Start menu, or sequence" },
];

export function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = target.tagName?.toUpperCase?.() ?? "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.isContentEditable);
}

const CODE_SHORTCUTS = new Map([
  ["BracketRight", "next-window"],
  ["BracketLeft", "prev-window"],
  ["KeyT", "pin-window"],
  ["KeyG", "tile-windows"],
  ["KeyD", "cascade-windows"],
  ["KeyR", "restore-minimized"],
  ["KeyW", "close-window"],
  ["KeyS", "start-menu"],
  ["KeyF", "commands"],
  ["KeyP", "preferences"],
  ["KeyM", "task-manager"],
  ["KeyC", "catalog"],
  ["KeyK", "notifications"],
  ["Slash", "shortcuts"],
]);

const KEY_SHORTCUTS = new Map([
  ["]", "next-window"],
  ["}", "next-window"],
  ["[", "prev-window"],
  ["{", "prev-window"],
  ["t", "pin-window"],
  ["g", "tile-windows"],
  ["d", "cascade-windows"],
  ["r", "restore-minimized"],
  ["w", "close-window"],
  ["s", "start-menu"],
  ["f", "commands"],
  ["p", "preferences"],
  ["m", "task-manager"],
  ["c", "catalog"],
  ["k", "notifications"],
  ["/", "shortcuts"],
  ["?", "shortcuts"],
]);

/** Match desktop keyboard shortcuts without hijacking browser, journal, or plain text input keys. */
export function matchShortcut(event, { inFrame = false } = {}) {
  if (!event || event.defaultPrevented) return null;
  if (event.ctrlKey || event.metaKey) return null;

  const key = typeof event.key === "string" ? event.key : "";
  const code = typeof event.code === "string" ? event.code : "";

  if (!inFrame && key === "Escape" && !event.altKey && !event.shiftKey) {
    return { action: "dismiss" };
  }

  if ((code === "F6" || key === "F6") && !event.altKey) {
    return { action: event.shiftKey ? "prev-window" : "next-window" };
  }

  if (event.altKey && event.shiftKey) {
    const digitMatch = /^Digit([1-9])$/.exec(code) || /^([1-9])$/.exec(key);
    if (digitMatch) {
      return { action: "focus-window-n", index: Number(digitMatch[1]) - 1 };
    }
    const byCode = CODE_SHORTCUTS.get(code);
    if (byCode) return { action: byCode };
    const byKey = KEY_SHORTCUTS.get(key.toLowerCase());
    if (byKey) return { action: byKey };
  }

  if (!inFrame && !event.altKey && key === "?" && !isEditableTarget(event.target)) {
    return { action: "shortcuts" };
  }

  return null;
}
