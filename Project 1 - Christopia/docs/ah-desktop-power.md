# AH Desktop Power Features & Taskbar Customization

Milestone AH adds desktop power-user features and taskbar customization across the Astra desktop (`tools.html`) and every standalone Christopia page while keeping default startup cost unchanged.

## Taskbar Customization (Quick Launch, Clock & Compact Density)

- **Shared preferences v1 extension (`shared/contracts/preferences.js`, `apps/desktop/preferences.js`, `apps/desktop/controls.js`)**:
  - `quickLaunchApps`: array of up to `MAX_QUICK_LAUNCH = 8` deduplicated, window-launchable tool IDs (empty by default).
  - `clockFormat`: `"auto"` (system default), `"12h"` (AM/PM), or `"24h"` via `CLOCK_FORMATS`.
  - `clockShowSeconds`: boolean (`false` by default). When enabled, the taskbar clock ticks every second; otherwise it keeps its low-overhead 15-second cadence.
  - `taskbarCompact`: boolean (`false` by default). When enabled, `applyPreferencesAttributes` sets `data-astra-taskbar="compact"` on `<html>` (omitted when disabled) for a denser desktop taskbar while preserving touch target sizes on coarse pointers.
- **Quick Launch bar (`core/shell/script.js`, `apps/desktop/desktop.js`)**:
  - Renders `.taskbar .quick-launch` with `a.quick-launch-btn[data-app-id]` links immediately after the Start button whenever at least one enabled app is pinned (and omits `.quick-launch` when empty).
  - On `tools.html`, clicking a Quick Launch icon opens the app in an Astra desktop window cleanly without leaving the page. On standalone pages (`home.html`, tool pages, etc.), clicking navigates directly to the tool.
  - Live-updates immediately on preference edits via the `window` `"astra:preferences"` event as well as cross-tab `"storage"` events.
  - Pin or unpin apps either from **Desktop Preferences → Quick Launch** (showing live `N / 8 pinned` count) or from any running window's system menu (**Pin to Quick Launch** / **Unpin from Quick Launch**).

## Window Arrangement (Cascade, Tile & Restore Minimized)

- **Pure layout geometry (`core/shell/app-layout.js`)**:
  - `computeCascadeRects(items, desktopWidth, usableHeight, firstRow = 0)` computes classic Win98 diagonal staggered window rects that wrap columns cleanly within desktop bounds.
  - `computeTileRects(items, desktopWidth, usableHeight, mode = "grid", firstRow = 0)` computes deterministic non-overlapping tile rects in `"grid"`, `"horizontal"` (side-by-side columns), or `"vertical"` (stacked rows) mode.
- **Desktop shell & toolbar (`apps/desktop/desktop.js`, `apps/desktop/workspace-bar.js`, `apps/desktop/window-chrome.js`, `apps/desktop/command-palette.js`)**:
  - `shell.cascadeWindows(workspace)`, `shell.tileWindows(workspace, mode)`, and `shell.restoreAllMinimized(workspace)` arrange or restore windows on the active workspace without affecting other workspaces.
  - The workspace toolbar includes a `.workspace-arrange-group` (`Cascade`, `Tile`, `Restore`) with ArrowLeft/ArrowRight keyboard navigation and smart disablement guards (`Cascade`/`Tile` require wide desktop + visible windows; `Restore` enables when minimized windows exist on the active desktop).
  - The Command Palette (`Alt + Shift + F`) adds six `"Window"` commands: **Cascade Windows**, **Tile Windows (Grid)**, **Tile Windows Side-by-Side**, **Tile Windows Stacked**, **Restore Minimized Windows**, and **Toggle Always on Top**.

## Always on Top (`pin`)

- **Two-band z-order inside isolated `.desktop` stacking context (`apps/desktop/desktop.js`, `apps/desktop/windows.css`)**:
  - Normal desktop windows and folders stay in the `10..999` z-index band; pinned windows (`data-pinned="true"`) stay in the `1000..1999` band, always floating above every normal window while staying below the taskbar and menus.
  - Toggle via a window's system menu (**Always on Top** checkbox item), the Command Palette, or `Alt + Shift + T`.
  - Pinned state persists across page reloads in `core/shell/session.js` and across saved presets in `apps/desktop/named-layouts.js`.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt + Shift + T` | Toggle Always on Top for active window |
| `Alt + Shift + G` | Tile visible windows on this desktop |
| `Alt + Shift + D` | Cascade visible windows on this desktop |
| `Alt + Shift + R` | Restore all minimized windows on this desktop |

All four shortcuts work both on the desktop and inside focused app iframes without conflicting with existing desktop or editor shortcuts.

## Named Layouts JSON Export & Import

- **Portable layout library (`apps/desktop/named-layouts.js`)**:
  - **Export JSON** downloads `christopia-layouts.json` in `{ version: 1, layouts: [...] }` format (preserving optional `pinned: true` flags and stripping any non-allowlisted fields).
  - **Import JSON** validates UTF-8 size (`<= 128 KiB`), JSON nesting depth (`<= 16`), prototype-pollution keys (`__proto__`, `constructor`, `prototype`), schema version, tool catalog IDs, workspace bounds, and the 12-layout library cap, merging imported presets by case-insensitive layout name.

## Verification

- Unit tests: [`tests/desktop-power.test.js`](../tests/desktop-power.test.js), [`tests/controls.test.js`](../tests/controls.test.js), [`tests/workspace-bar.test.js`](../tests/workspace-bar.test.js), [`tests/command-palette.test.js`](../tests/command-palette.test.js), [`tests/layout-history.test.js`](../tests/layout-history.test.js)
- Real browser Playwright journey: [`tests/desktop-power.browser.mjs`](../tests/desktop-power.browser.mjs)
