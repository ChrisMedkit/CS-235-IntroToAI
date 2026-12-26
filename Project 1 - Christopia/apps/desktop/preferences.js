import { TOOLS } from "../../shared/contracts/tools.js";

export const PREFS_KEY = "christopia:controls:v1";
export const PREFS_VERSION = 1;

export const THEMES = {
  "glass-blue": { label: "Glass Blue 98 (Default)", note: "Approved frosted blue 98 chrome" },
  "aqua-mint": { label: "Aqua Mint 98", note: "Cool teal glass chrome" },
  "sunset-coral": { label: "Sunset Glass", note: "Warm rose glass chrome" },
  "classic-98": { label: "Classic 98 Silver", note: "Opaque silver 98 windows" },
  "midnight-glass": { label: "Midnight Glass", note: "Deep navy night glass" },
  "lavender-dusk": { label: "Lavender Dusk", note: "Soft violet frosted 98 chrome" },
  "forest-moss": { label: "Forest Moss 98", note: "Crisp pine & sage glass chrome" },
};

export const WALLPAPERS = {
  "sky-bubbles": "Sky Bubbles (Default)",
  "teal-98": "Classic Teal",
  "aero-grid": "Cyber Grid",
  starfield: "Starlight Night",
  "sunset-horizon": "Sunset Horizon",
  "minimal-mist": "Soft Mist",
  "dusk-mountains": "Dusk Mountains",
  "midnight-observatory": "Midnight Observatory",
  "mint-archipelago": "Mint Archipelago",
};

const VALID_APP_IDS = new Set(TOOLS.map(tool => tool.id));

export function defaultPreferences() {
  return {
    version: PREFS_VERSION,
    theme: "glass-blue",
    wallpaper: "sky-bubbles",
    highContrast: false,
    reducedMotion: false,
    startupSequence: false,
    shutdownSequence: false,
    notificationsEnabled: true,
    disabledApps: [],
  };
}

/** Validate and normalize stored preferences; reject corrupt or future-version payloads safely. */
export function sanitizePreferences(raw) {
  const base = defaultPreferences();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  if (raw.version !== undefined && raw.version !== PREFS_VERSION) return base;

  const disabledSet = new Set();
  if (Array.isArray(raw.disabledApps)) {
    for (const id of raw.disabledApps) {
      if (typeof id === "string" && VALID_APP_IDS.has(id)) disabledSet.add(id);
    }
  }

  return {
    version: PREFS_VERSION,
    theme: typeof raw.theme === "string" && raw.theme in THEMES ? raw.theme : base.theme,
    wallpaper:
      typeof raw.wallpaper === "string" && raw.wallpaper in WALLPAPERS
        ? raw.wallpaper
        : base.wallpaper,
    highContrast: typeof raw.highContrast === "boolean" ? raw.highContrast : base.highContrast,
    reducedMotion: typeof raw.reducedMotion === "boolean" ? raw.reducedMotion : base.reducedMotion,
    startupSequence:
      typeof raw.startupSequence === "boolean" ? raw.startupSequence : base.startupSequence,
    shutdownSequence:
      typeof raw.shutdownSequence === "boolean" ? raw.shutdownSequence : base.shutdownSequence,
    notificationsEnabled:
      typeof raw.notificationsEnabled === "boolean"
        ? raw.notificationsEnabled
        : base.notificationsEnabled,
    disabledApps: [...disabledSet],
  };
}

function getSafeStorage(storage) {
  if (storage) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function loadPreferences(storage) {
  const store = getSafeStorage(storage);
  if (!store) return defaultPreferences();
  try {
    const raw = store.getItem(PREFS_KEY);
    if (raw == null) return defaultPreferences();
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return defaultPreferences();
  }
}

export function savePreferences(prefs, storage) {
  const clean = sanitizePreferences(prefs);
  const store = getSafeStorage(storage);
  if (!store) return { ok: false, error: new Error("Storage unavailable") };
  try {
    store.setItem(PREFS_KEY, JSON.stringify(clean));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
