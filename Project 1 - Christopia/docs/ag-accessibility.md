# AG Accessibility, Keyboard Navigation, and Visual Customization

Milestone AG upgrades Christopia's accessibility, keyboard operability, and visual customization across all 24 pages, the Astra desktop, embedded tool iframes, and Local Drive — while preserving zero extra startup network requests on default preferences.

## Shared Preferences Contract & Cross-Page Propagation

- **Shared contract (`shared/contracts/preferences.js`)**: Moves `PREFS_KEY`, `PREFS_VERSION`, `THEMES`, `WALLPAPERS`, `defaultPreferences`, `sanitizePreferences`, `loadPreferences`, and `savePreferences` into the `shared/` layer (re-exported unchanged by `apps/desktop/preferences.js` for backward compatibility).
- **Backward-compatible v1 schema extension**: Keeps `PREFS_VERSION = 1` so existing stored preferences upgrade seamlessly with three new visual accessibility fields:
  - `textSize`: `"normal"` (`100%`), `"large"` (`115%`), or `"x-large"` (`130%`) via `TEXT_SIZES`
  - `enhancedFocus`: `boolean` (renders high-visibility focus outlines via `data-astra-focus="strong"`)
  - `colorVisionAssist`: `boolean` (adds distinct hatch/dot patterns and non-color cues to visualizers via `data-astra-color-assist="patterns"`)
- **Unified attribute application (`applyPreferencesAttributes`)**: Applies and clears all seven root `<html>` attributes (`data-astra-theme`, `data-astra-wallpaper`, `data-astra-contrast`, `data-astra-motion`, `data-astra-text-size`, `data-astra-focus`, `data-astra-color-assist`) across `tools.html`, embedded tool iframes, and standalone pages.
- **Zero-cost default standalone propagation (`core/shell/script.js`)**:
  - Standalone pages apply stored preferences immediately on `DOMContentLoaded` and stay live-synced across tabs via `window.addEventListener("storage", ...)`.
  - On default preferences (`glass-blue`, `sky-bubbles`, `highContrast: false`), zero extra stylesheets are requested. When a non-default theme, wallpaper, or High Contrast mode is active on a standalone page, `apps/desktop/controls.css` is injected lazily once.

## Visual Customization & Desktop Preferences

Open **Desktop Preferences** from **Start → Desktop Preferences...** or with `Alt + Shift + P`:

| Setting | Control ID | Root Attribute | Reset by "Reset appearance"? |
| --- | --- | --- | --- |
| Theme (7 palettes) | `#astra-pref-theme` / swatches | `data-astra-theme` | Yes (`glass-blue`) |
| Wallpaper (9 CSS scenes) | `#astra-pref-wallpaper` / thumbs | `data-astra-wallpaper` | Yes (`sky-bubbles`) |
| Text size (`100%` / `115%` / `130%`) | `#astra-pref-text-size` | `data-astra-text-size` | Preserved |
| High contrast mode | `#astra-pref-contrast` | `data-astra-contrast="high"` | Preserved |
| Reduced motion | `#astra-pref-motion` | `data-astra-motion="reduce"` | Preserved |
| Enhanced focus outlines | `#astra-pref-enhanced-focus` | `data-astra-focus="strong"` | Preserved |
| Color-vision patterns | `#astra-pref-color-assist` | `data-astra-color-assist="patterns"` | Preserved |

Use **Reset preferences** to restore all preferences (including accessibility toggles) to defaults.

## Semantic Markup, Landmarks & Contrast Hardening

- **Skip-to-main links**: All 24 HTML pages provide a keyboard-revealed `.skip-link` as the first Tab stop targeting `<main id="..." tabindex="-1">`.
- **Heading & landmark integrity**: Eliminated heading level skips (`h1` → `h3`), labeled `#lab-load-file` inputs (`cs/lab.html`, `math/lab.html`), declared `role="region"` on `home.html`'s `#desktop` service host, and replaced hardcoded `fill="#222"` SVG fills in `social/forum.html` and `social/journal.html` with `currentColor`.
- **98.css wrapped checkbox & contrast fixes**: Restored visible geometry (`opacity: 1`) for wrapped `label > input[type="checkbox"]` controls (Widgets picker, Universe opt-in), aligned `apps/desktop/widgets.css` reduced-motion selectors to `data-astra-motion="reduce"`, added `data-astra-color-assist="patterns"` visualizer patterns in `apps/computer-science/cs-tools.css`, and styled `.start-menu .tree-view` under `midnight-glass` and High Contrast modes in `apps/desktop/controls.css`.

## Keyboard Navigation & Modal Focus Management

| Surface | Keys | Behavior |
| --- | --- | --- |
| Skip link (all 24 pages) | `Tab`, `Enter` | Reveals skip link and jumps focus directly to `<main>` |
| Start menu (`core/shell/script.js`) | `Enter` / `Alt + Shift + S`, `ArrowDown` / `ArrowUp`, `Home` / `End`, `ArrowRight` / `ArrowLeft`, `Escape` | Focuses first item on open; navigates visible items with wrap; expands/collapses `<details>` folders and moves between `<summary>` and child links; `Escape` closes and restores `.start-button` |
| Desktop Controls dialogs (`apps/desktop/controls.js`) | `Tab` / `Shift + Tab`, `Escape` | `aria-modal="true"`, wrapped focus trap inside active modal, opener focus restoration on close |
| Command Palette (`apps/desktop/command-palette.js`) | `Alt + Shift + F`, `ArrowDown` / `ArrowUp`, `Home` / `End`, `Enter`, `Escape` | `Home`/`End` jump to first/last result; `Escape` restores opener focus while `Enter` hands focus to the executed command |
| Unsaved-close & File dialogs (`apps/desktop/desktop.js`, `apps/desktop/files.js`) | `Tab` / `Shift + Tab`, `Escape` | Modal focus trap on `files.js` dialogs and opener focus restoration on cancel/dismiss |
| Desktop Widgets picker (`apps/desktop/widgets.js`) | `Space`, `Tab`, `Escape` | Preserves focus across checkbox toggle and `Reset defaults` re-renders; `Escape` restores focus to `#astra-widgets-open` |
| Named Layouts (`apps/desktop/named-layouts.js`) | `Tab`, `Escape`, `Close` | Explicit `type="button"` controls; restores focus to `#workspace-layouts` when closed without applying a layout |
| Local Drive (`apps/drive/drive-ui.js`) | `Tab` / `Shift + Tab`, `ArrowLeft` / `ArrowRight` / `Home` / `End`, `Escape` | Fallback modal focus trap, keyboard arrow navigation on revision diff tabs, and focus preservation across inspector sub-panel transitions |

## Verification

- Unit & static HTML/CSS audits: [`tests/accessibility.test.js`](../tests/accessibility.test.js), [`tests/controls.test.js`](../tests/controls.test.js), [`tests/startup-lazy.test.js`](../tests/startup-lazy.test.js), [`tests/widgets.test.js`](../tests/widgets.test.js)
- Real browser accessibility journey: [`tests/accessibility.browser.mjs`](../tests/accessibility.browser.mjs)
- Architecture & performance budgets: [`tests/architecture.test.js`](../tests/architecture.test.js), [`tests/performance-budget.test.js`](../tests/performance-budget.test.js)
