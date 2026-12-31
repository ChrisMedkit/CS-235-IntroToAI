import { TOOLS } from "./tools.js";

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

export const TEXT_SIZES = {
  normal: "Standard (100%)",
  large: "Large (115%)",
  "x-large": "Extra Large (130%)",
};

export const CLOCK_FORMATS = {
  auto: "System default",
  "12h": "12-hour (AM/PM)",
  "24h": "24-hour",
};

export const MAX_QUICK_LAUNCH = 8;

const VALID_APP_IDS = new Set(TOOLS.map((tool) => tool.id));
const VALID_WINDOW_APP_IDS = new Set(
  TOOLS.filter((tool) => (tool.lifecycle?.launch ?? tool.launch) === "window").map((tool) => tool.id),
);

export function defaultPreferences() {
  return {
    version: PREFS_VERSION,
    theme: "glass-blue",
    wallpaper: "sky-bubbles",
    highContrast: false,
    reducedMotion: false,
    textSize: "normal",
    enhancedFocus: false,
    colorVisionAssist: false,
    startupSequence: false,
    shutdownSequence: false,
    notificationsEnabled: true,
    disabledApps: [],
    quickLaunchApps: [],
    clockFormat: "auto",
    clockShowSeconds: false,
    taskbarCompact: false,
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

  const quickLaunchSet = new Set();
  if (Array.isArray(raw.quickLaunchApps)) {
    for (const id of raw.quickLaunchApps) {
      if (typeof id === "string" && VALID_WINDOW_APP_IDS.has(id)) {
        quickLaunchSet.add(id);
        if (quickLaunchSet.size >= MAX_QUICK_LAUNCH) break;
      }
    }
  }

  return {
    version: PREFS_VERSION,
    theme: typeof raw.theme === "string" && Object.hasOwn(THEMES, raw.theme) ? raw.theme : base.theme,
    wallpaper:
      typeof raw.wallpaper === "string" && Object.hasOwn(WALLPAPERS, raw.wallpaper)
        ? raw.wallpaper
        : base.wallpaper,
    highContrast: typeof raw.highContrast === "boolean" ? raw.highContrast : base.highContrast,
    reducedMotion: typeof raw.reducedMotion === "boolean" ? raw.reducedMotion : base.reducedMotion,
    textSize:
      typeof raw.textSize === "string" && Object.hasOwn(TEXT_SIZES, raw.textSize)
        ? raw.textSize
        : base.textSize,
    enhancedFocus: typeof raw.enhancedFocus === "boolean" ? raw.enhancedFocus : base.enhancedFocus,
    colorVisionAssist:
      typeof raw.colorVisionAssist === "boolean" ? raw.colorVisionAssist : base.colorVisionAssist,
    startupSequence:
      typeof raw.startupSequence === "boolean" ? raw.startupSequence : base.startupSequence,
    shutdownSequence:
      typeof raw.shutdownSequence === "boolean" ? raw.shutdownSequence : base.shutdownSequence,
    notificationsEnabled:
      typeof raw.notificationsEnabled === "boolean"
        ? raw.notificationsEnabled
        : base.notificationsEnabled,
    disabledApps: [...disabledSet],
    quickLaunchApps: [...quickLaunchSet],
    clockFormat:
      typeof raw.clockFormat === "string" && Object.hasOwn(CLOCK_FORMATS, raw.clockFormat)
        ? raw.clockFormat
        : base.clockFormat,
    clockShowSeconds:
      typeof raw.clockShowSeconds === "boolean" ? raw.clockShowSeconds : base.clockShowSeconds,
    taskbarCompact:
      typeof raw.taskbarCompact === "boolean" ? raw.taskbarCompact : base.taskbarCompact,
  };
}

/** Apply visual and accessibility preference data attributes onto a document's root <html> element. */
export function applyPreferencesAttributes(doc, prefs, systemReduced = false) {
  const html = doc?.documentElement;
  if (!html?.dataset) return;
  const clean = sanitizePreferences(prefs);
  html.dataset.astraTheme = clean.theme;
  html.dataset.astraWallpaper = clean.wallpaper;
  if (clean.highContrast) html.dataset.astraContrast = "high";
  else delete html.dataset.astraContrast;
  if (clean.reducedMotion || systemReduced) html.dataset.astraMotion = "reduce";
  else delete html.dataset.astraMotion;
  if (clean.textSize !== "normal") html.dataset.astraTextSize = clean.textSize;
  else delete html.dataset.astraTextSize;
  if (clean.enhancedFocus) html.dataset.astraFocus = "strong";
  else delete html.dataset.astraFocus;
  if (clean.colorVisionAssist) html.dataset.astraColorAssist = "patterns";
  else delete html.dataset.astraColorAssist;
  if (clean.taskbarCompact) html.dataset.astraTaskbar = "compact";
  else delete html.dataset.astraTaskbar;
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
