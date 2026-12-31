# Christopia

[AI Personalized study engine, SM-2 spaced repetition, and contextual tool handoffs](docs/ai-study-engine.md)

[AH Desktop power features, window arrangement, and taskbar customization](docs/ah-desktop-power.md)

[AG Accessibility, keyboard navigation, and visual customization](docs/ag-accessibility.md)

[AF Drive version history diff, verified portable backups, and storage recovery](docs/af-drive.md)

[AE security hardening, integrity checks, and adversarial recovery](docs/ae-security.md)

[AC and AD developer experience, production bundling and performance checks](docs/ac-ad.md)

[AA and AB architecture, security and performance checks](docs/aa-ab.md)

[Christopia 3.0 — desktop commands, release verification and rollback](docs/release-yz.md)

[Save workspace layouts and review your study history](docs/release-wx.md)

[Arrange windows across desktops and plan a week of practice](docs/release-uv.md)

[Performance measurements, account access and backup verification](docs/release-st.md)

[Personalize the desktop and find files in Drive](docs/release-qr.md)

[Install Christopia 2.0, use offline scanning and recover drafts](docs/release-op.md)

An indie-web home for an applied math + CS major and their friends, dressed as a Windows 98 desktop: a Tools desktop (Math and CS tools), Social (forum, events, journal, friends + guestbook), a Me desk, and a Services control panel on Home for what's next.

**Live:** https://chrismedkit.github.io/CS-235-IntroToAI/Project%201%20-%20Christopia/

CS235 Project 1: Personal Interest Website with an LLM. See [OUTLINE.md](archive/OUTLINE.md), [DIAGRAM.md](archive/DIAGRAM.md), [REDESIGN_PLAN.md](archive/REDESIGN_PLAN.md) and [ART_LIST.md](archive/ART_LIST.md) (every picture on the site, to swap for your own).

## Run
Static site, no build. Open `index.html` (the splash) with VS Code Live Preview, or:

```bash
python3 -m http.server 8124
```

Run `npm test` with Node 24. See the [release guide](docs/release-mn.md) for packaging and recovery.

## Try the Astra desktop

On **Tools**, open **Math → Matrix Lab** twice, then **Function Plotter**. Each
numbered window has its own inputs and results. Drag the title bars with a mouse
or scroll through the stack on a phone. Use **Close** to remove just that window.
The Start menu on Tools also opens these two apps in windows.

**Open in new tab** starts a fresh copy of the standalone page. The original
bookmarks and Home links still work. Edits stay in the open window until you
close it or leave Tools. Tools restores window layout and saved file references. Save edits to Drive before leaving.

See the [desktop checks and screenshots](tests/astra/README.md) for the optional
Playwright journey.

## Layout

See the [architecture guide](docs/architecture.md) and [dependency graph](docs/dependency-graph.md) for module boundaries, naming conventions and packaging checks.

- `index.html` (splash: big chrome title + a spinning CD-ROM "autorun" button), `home.html` (Home portal with the Services control panel), `tools.html` (the Tools desktop: Math and CS folder windows) and `me.html` (Me: the whole page is a desk with link objects and two sticky notes) at the root.
- `math/`, `cs/`: one page per tool; the Tools desktop is their overview, and each page has a 98 address bar (`C:\Tools\Math\Plotter`).
- `social/`: an `index.html` overview plus one page per tool, linked by a sub-nav.
- Shared: `shared/styles/style.css`, `core/shell/script.js`, `assets/fonts/`, `assets/images/`. Pages in folders link up with `../`.

## Add a tool
1. Add a unique `id`, name, summary, project-relative `href` and category (`math`, `cs` or
   `social`) to `TOOLS` in `shared/contracts/tools.js`. Home, Start and the relevant folder or section use
   that entry. Reserve future services in `PLANNED_SERVICES` for the Home rack.
2. Add a card image at `assets/images/<id>.svg` and a 48×48 icon at `assets/images/icons/<id>.svg` for
   Math or CS. Social uses the card image. Copy a standalone page in the section, update
   its address bar or sub-nav and add the page script.
3. Add matching fallback anchors in Home and Tools or Social. Run `npm test` to check for
   duplicate IDs, missing assets and broken fallback links.

### Desktop contract

The catalog supplies default, minimum and maximum window dimensions in CSS pixels.
`fileTypes` describes inputs the app understands. An empty list has no file association.
Matrix and function describe the editors' data. Use the File menu to save and reopen supported documents in Drive.

Ordinary pages use browser navigation. Set `launch` to `"window"` only for apps with a
compact embedded view. Each launch keeps its original link and gets an instance ID from
`createInstance`. Math and CS can have independent documents. Social reserves one ID per
app within the desktop. This does not restrict standalone browser tabs.

The lifecycle specifies whether the browser owns the page or the desktop hides and
shows the same frame on suspend and resume. Closing a window removes only its frame.
The save policy describes existing behavior (`none`, `export`, `local` or `vault`).
The desktop does not save document contents.

Every push to `main` updates the live site within a minute or two (GitHub Pages).

## Add a sticker, GIF or button
**Stickers** (characters, photos of your things, doodles, GIFs) float over the pages.
1. Put the image in `assets/images/stickers/` (PNG with a transparent background, GIF, or SVG). Animated? Also save a still copy (first frame as a PNG).
2. Add one line to `shared/components/stickers.js`, for example:
   ```js
   { src: "assets/images/stickers/my-cat.png", page: "home", x: "6%", y: 600, w: 140, r: -8 },
   ```
   - `page`: `"home"`, `"index"` (splash), `"tools"`, `"me"`, `"cs/regex"`, … or `"*"` for every page.
   - `x` (or `right`) from the edge, `y` in px from the top of the page, `w` width in px, `r` tilt.
   - `front: true` puts it over the windows (use corners and empty spots, never over text); the default is behind them.
   - `phone: true` also shows it on phones; `still: "assets/images/stickers/my-cat-still.png"` for GIFs; `pixel: true` for pixel art; `href` + `alt` to make it a link.
3. `npm test` checks the file exists and the entry is complete. Refresh the page and nudge `x`/`y` until it sits right.

**Friends (Social → Friends):** add one line per friend to `apps/social/friends.js`:
`{ name: "Sam", url: "https://sam.neocities.org", button: "assets/images/buttons/sam.gif", note: "pixel art" }`.
With a `button` (their 88×31, saved in `assets/images/buttons/` with permission) they appear on the buttons wall;
without one they get a text link. `NEIGHBORS` in the same file lists sites that inspired Christopia.
The guestbook saves in each visitor's browser until the home server exists (only `core/storage/storage.js` changes then).

**Your desk (Me page):** each object on the desk in `me.html` is a link. To use photos of your own things:
cut each one out (transparent PNG), save it in `assets/images/me/`, and change that object's `src` in `me.html`
(keep its label text). Move or resize it with its rule in `apps/me/me.css`: `.desk-calculator { --x: 7%; --y: 12%; --w: 10%; --r: -8deg; }`
(position from the desk's top-left, width as a share of the desk, tilt). On phones the objects line up in a grid automatically.

**88×31 buttons**: your own in `images/badges/` (footer), friends' in `assets/images/buttons/` (Friends page); **blinkies** (150×20) in `assets/images/blinkies/`; **stamps** (99×56) in `assets/images/stamps/`. Credit art you didn't make, and download it rather than hotlinking someone else's site.

## Background
- **Collage (every page except Math):** browsers can't show `.psd` files. Export a flattened JPEG from
  Photoshop (File → Export → Export As → JPG, about 2560 px wide, quality ~70, aim under 1 MB) to
  `assets/images/bg-collage.jpg`, or convert on the Mac without opening Photoshop:

  ```bash
  sips -s format jpeg -s formatOptions 70 -Z 2560 "path/to/collage.psd" --out assets/images/bg-collage.jpg
  ```

  Then in `shared/styles/style.css` set `--bg-collage: url("../../assets/images/bg-collage.jpg");`.
- **Math pages (all of `math/`):** `assets/images/real-analysis-bg.png` is pages 2–9 of the
  Real Analysis portfolio, tiled 4×2, ink only (transparent). CSS rotates it −30° at 9% opacity
  (`body.math-bg::before`) on plain paper.

## Look
Windows, buttons, inputs and scrollbars come from [98.css](https://github.com/jdan/98.css) 0.1.21 (MIT, bundled locally, loaded before `shared/styles/style.css`). Wrap new content in its markup:

```html
<section class="window" aria-labelledby="my-heading">
  <div class="title-bar"><h2 class="title-bar-text" id="my-heading">My window</h2></div>
  <div class="window-body">…</div>
</section>
```

Radio buttons and checkboxes must be `<input id="x" …><label for="x">…</label>` (98.css draws the box on the label).

A tool page's main title bar carries its icon and a program name that screen readers skip:
`<h1 class="title-bar-text" id="…"><img src="../assets/images/icons/plotter.svg" alt="" width="16" height="16" /> Function Plotter<span class="title-bar-program" aria-hidden="true"> - plotter.exe</span></h1>`.
Panels inside windows use 98's sunken look: `box-shadow: var(--bevel-in)` on a white background.

The glass and blue are overrides on top of 98.css, set by tokens at the top of `shared/styles/style.css`: `--sky` (page background), `--glass` (window face), `--title-bar`, `--gloss` (buttons), `--pressed`, `--select` and `--accent`. Change a token to recolor the whole site; keep white text on blue at 4.5:1 contrast or better.

## Fonts and credits
- [98.css](https://github.com/jdan/98.css) by Jordan Scales (MIT), including its Pixelated MS Sans Serif font, served from `vendor/`.

Self-hosted in `assets/fonts/`, declared at the top of `shared/styles/style.css`:
- Rocket Pop + Rocket Pop Italic (Daniel Zadorozny / Iconian, via cufonfonts Y2K collection): free for personal use.
- Digit Lo-Fi (cufonfonts Y2K collection): no license listed on the download page.
- Minecraft (Craftron Gaming, dafont): 100% free.
- M PLUS Rounded 1c (Google Fonts, SIL Open Font License) for reading text.

The icons, stickers and desk objects in `assets/images/` and the 88×31 badges in `images/badges/` were drawn for this site (SVG).
