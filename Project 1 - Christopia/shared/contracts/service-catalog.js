// Lightweight catalog of the 6 services matching the Home services rack.
// Kept separate from apps/home/services.js so desktop controls can read HOME_SERVICES
// without pulling in the rack controller, window manager, or Drive sync.

/** Six services matching the 6-bay Home rack. */
export const HOME_SERVICES = [
  {
    id: "home-server",
    name: "Home Server",
    kind: "interactive",
    defaultExpanded: true,
    summary: "Health, authenticated metrics, bounded summary jobs, and last backup.",
  },
  {
    id: "smart-home",
    name: "Smart Home",
    kind: "read-only",
    defaultExpanded: false,
    summary: "Read-only view. Device controls stay disabled until devices and permissions are defined.",
  },
  {
    id: "drive",
    name: "Drive",
    kind: "local-first",
    defaultExpanded: true,
    summary: "Local-first IndexedDB files with explicit opt-in server sync.",
  },
  {
    id: "online",
    name: "Online",
    kind: "launcher",
    href: "social/online.html",
    windowTitle: "Online",
    defaultExpanded: true,
    summary: "Accounts, friends, presence, and messaging.",
  },
  {
    id: "ai",
    name: "AI",
    kind: "launcher",
    href: "assistant.html",
    windowTitle: "Assistant",
    defaultExpanded: true,
    summary: "Local model assistant and cited search.",
  },
  {
    id: "media",
    name: "Media",
    kind: "launcher",
    defaultExpanded: true,
    summary: "Retro arcade cabinets and glass-blue media center.",
    windows: [
      { id: "arcade", title: "Arcade", href: "arcade.html" },
      { id: "media-center", title: "Media Center", href: "media.html" },
    ],
  },
];
