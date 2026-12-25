// Christopia offline Service Worker (A10).
// Scoped to the project subpath (`./`); never intercepts sibling paths, external pages,
// personal data endpoints, or unbundled external OCR downloads.

const CACHE_PREFIX = "christopia-offline-";

// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-03ce7ffcbb30";
const PRECACHE_ASSETS = [
  "arcade.html",
  "assistant.html",
  "cs/big-o.html",
  "cs/data-structures.html",
  "cs/graphs.html",
  "cs/lab.html",
  "cs/regex.html",
  "cs/sorting.html",
  "css/arcade-adventure.css",
  "css/arcade-draw.css",
  "css/arcade-puzzle.css",
  "css/arcade-simulation.css",
  "css/arcade.css",
  "css/assistant-actions.css",
  "css/assistant.css",
  "css/controls.css",
  "css/cs-tools.css",
  "css/drive-preview.css",
  "css/drive.css",
  "css/embedded.css",
  "css/experiment-editor.css",
  "css/experiment-report.css",
  "css/experiments.css",
  "css/files.css",
  "css/journal.css",
  "css/labs.css",
  "css/me.css",
  "css/media-gallery.css",
  "css/media-music.css",
  "css/media-tv.css",
  "css/media.css",
  "css/online-sharing.css",
  "css/online.css",
  "css/services.css",
  "css/social-pages.css",
  "css/style.css",
  "css/universe-expedition.css",
  "css/universe-scene.css",
  "css/universe.css",
  "css/widgets.css",
  "css/windows.css",
  "fonts/digit-lo-fi.woff",
  "fonts/minecraft.ttf",
  "fonts/rocketpop.woff",
  "fonts/rocketpopital.woff",
  "home.html",
  "images/assistant-mascot.svg",
  "images/badges/any-browser.svg",
  "images/badges/christopia.svg",
  "images/badges/made-with-claude.svg",
  "images/badges/math-inside.svg",
  "images/bigo.svg",
  "images/cs-lab.svg",
  "images/events.svg",
  "images/forum.svg",
  "images/friends.svg",
  "images/graphs.svg",
  "images/hero.jpg",
  "images/hero.webp",
  "images/icons/bigo.svg",
  "images/icons/cs-lab.svg",
  "images/icons/folder.svg",
  "images/icons/graphs.svg",
  "images/icons/latex.svg",
  "images/icons/math-lab.svg",
  "images/icons/matrix.svg",
  "images/icons/plotter.svg",
  "images/icons/regex.svg",
  "images/icons/scanner.svg",
  "images/icons/sorting.svg",
  "images/icons/structures.svg",
  "images/journal.svg",
  "images/latex.svg",
  "images/math-lab.svg",
  "images/matrix.svg",
  "images/me/calculator.svg",
  "images/me/headphones.svg",
  "images/me/me.jpg",
  "images/me/me.webp",
  "images/me/notebook.svg",
  "images/me/phone.svg",
  "images/me/polaroid.svg",
  "images/plotter.svg",
  "images/real-analysis-bg.png",
  "images/real-analysis-bg.webp",
  "images/regex.svg",
  "images/scanner.svg",
  "images/sorting.svg",
  "images/stickers/cd.svg",
  "images/stickers/floppy.svg",
  "images/stickers/new-burst.svg",
  "images/stickers/sparkle.svg",
  "images/stickers/under-construction-still.svg",
  "images/stickers/under-construction.svg",
  "images/structures.svg",
  "index.html",
  "js/app-layout.js",
  "js/arcade/adventure-view.js",
  "js/arcade/adventures.js",
  "js/arcade/challenges.js",
  "js/arcade/draw-view.js",
  "js/arcade/life.js",
  "js/arcade/orbit.js",
  "js/arcade/puzzle-view.js",
  "js/arcade/saves.js",
  "js/arcade/secrets.js",
  "js/arcade/shell.js",
  "js/arcade/simulation-view.js",
  "js/arcade/sprites.js",
  "js/assistant-actions.js",
  "js/assistant-core.js",
  "js/assistant-graphs.js",
  "js/assistant-tutor.js",
  "js/assistant-ui.js",
  "js/bigo.js",
  "js/chart2d.js",
  "js/controls.js",
  "js/cs-documents.js",
  "js/cs-lib.js",
  "js/desktop.js",
  "js/dom.js",
  "js/drive-preview.js",
  "js/drive-search.js",
  "js/drive-store.js",
  "js/drive-sync.js",
  "js/drive-ui.js",
  "js/embedded.js",
  "js/events.js",
  "js/experiment-editor.js",
  "js/experiment-records.js",
  "js/experiment-recovery.js",
  "js/experiment-report-ui.js",
  "js/experiment-report.js",
  "js/experiment-sync.js",
  "js/experiments.js",
  "js/expr2d.js",
  "js/files.js",
  "js/forum.js",
  "js/friends-page.js",
  "js/friends.js",
  "js/graphs.js",
  "js/journal.js",
  "js/labs/cs.js",
  "js/labs/ids.js",
  "js/labs/math.js",
  "js/labs/playback.js",
  "js/labs/render.js",
  "js/labs/ui.js",
  "js/labs/worker.js",
  "js/latex.js",
  "js/math-documents.js",
  "js/matrix.js",
  "js/media/gallery.js",
  "js/media/library.js",
  "js/media/music.js",
  "js/media/shell.js",
  "js/media/soundtrack.js",
  "js/media/tv.js",
  "js/offline.js",
  "js/online-client.js",
  "js/online-sharing.js",
  "js/online-ui.js",
  "js/plotter.js",
  "js/records.js",
  "js/regex-worker.js",
  "js/regex.js",
  "js/scanner.js",
  "js/script.js",
  "js/service-catalog.js",
  "js/service-windows.js",
  "js/services.js",
  "js/session.js",
  "js/social-lib.js",
  "js/sorting.js",
  "js/stickers.js",
  "js/storage.js",
  "js/structures.js",
  "js/tools.js",
  "js/universe-expedition.js",
  "js/universe-model.js",
  "js/universe-navigation.js",
  "js/universe-renderer.js",
  "js/universe-scene.js",
  "js/universe.js",
  "js/utils.js",
  "js/vendor-loader.js",
  "js/widgets-launcher.js",
  "js/widgets.js",
  "math/lab.html",
  "math/latex.html",
  "math/matrix.html",
  "math/plotter.html",
  "math/scanner.html",
  "me.html",
  "media.html",
  "social/events.html",
  "social/forum.html",
  "social/friends.html",
  "social/index.html",
  "social/journal.html",
  "social/online.html",
  "tools.html",
  "vendor/98.css/98.css",
  "vendor/98.css/ms_sans_serif.woff",
  "vendor/98.css/ms_sans_serif.woff2",
  "vendor/98.css/ms_sans_serif_bold.woff",
  "vendor/98.css/ms_sans_serif_bold.woff2",
  "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-greek.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin-ext.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-101.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-107.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-108.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-58.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-94.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-95.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-greek.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin-ext.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-101.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-107.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-108.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-58.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-94.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-95.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-greek.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-latin-ext.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-latin.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-101.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-107.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-108.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-58.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-94.woff2",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-95.woff2",
  "vendor/katex/contrib/auto-render.min.js",
  "vendor/katex/fonts/KaTeX_AMS-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Main-Bold.woff2",
  "vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2",
  "vendor/katex/fonts/KaTeX_Main-Italic.woff2",
  "vendor/katex/fonts/KaTeX_Main-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2",
  "vendor/katex/fonts/KaTeX_Math-Italic.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2",
  "vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Script-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size1-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size2-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size3-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Size4-Regular.woff2",
  "vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2",
  "vendor/katex/katex.min.css",
  "vendor/katex/katex.min.js",
  "vendor/mathjs/math.min.js",
  "vendor/plotly/plotly-2.35.2.min.js",
  "vendor/tesseract/lang/eng.traineddata.gz",
  "vendor/tesseract/tesseract-core-lstm.js",
  "vendor/tesseract/tesseract-core-lstm.wasm",
  "vendor/tesseract/tesseract.min.js",
  "vendor/tesseract/worker.min.js",
];
// END GENERATED MANIFEST

const CDN_ALIASES = {
  "https://unpkg.com/98.css@0.1.21/dist/98.css": {
    vendorPath: "vendor/98.css/98.css",
    contentType: "text/css; charset=utf-8",
  },
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif.woff2": {
    vendorPath: "vendor/98.css/ms_sans_serif.woff2",
    contentType: "font/woff2",
  },
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif.woff": {
    vendorPath: "vendor/98.css/ms_sans_serif.woff",
    contentType: "font/woff",
  },
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif_bold.woff2": {
    vendorPath: "vendor/98.css/ms_sans_serif_bold.woff2",
    contentType: "font/woff2",
  },
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif_bold.woff": {
    vendorPath: "vendor/98.css/ms_sans_serif_bold.woff",
    contentType: "font/woff",
  },
  "https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@400;700;800&display=swap": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css",
    contentType: "text/css; charset=utf-8",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.58.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-58.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.94.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-94.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.95.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-95.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.101.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-101.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.107.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-107.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuPWDzrkC76y6xQwhKyPOzVM3THyvqCUY2X5AHDM.108.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-108.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuMWCxL4g7eau9x0.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-greek.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuMWPxL4g7eau9x0.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-latin-ext.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGEAYIAV6gnpUpoWwNkYvrugw9RuMWBxL4g7eau.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-400-latin.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.58.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-58.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.94.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-94.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.95.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-95.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.101.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-101.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.107.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-107.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064ZsPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.108.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-108.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064asOz-uEzRRLclI.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-greek.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064asDz-uEzRRLclI.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-latin-ext.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM064asNz-uEzRRL.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-700-latin.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.58.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-58.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.94.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-94.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.95.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-95.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.101.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-101.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.107.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-107.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4psPxeymz15fQEPFwkYlR0a4qBwdyXRVeV9klkI.108.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-108.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4qsOz-uEzRRLclI.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-greek.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4qsDz-uEzRRLclI.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-latin-ext.woff2",
    contentType: "font/woff2",
  },
  "https://fonts.gstatic.com/s/mplusrounded1c/v22/VdGBAYIAV6gnpUpoWwNkYvrugw9RuM0m4qsNz-uEzRRL.woff2": {
    vendorPath: "vendor/fonts/m-plus-rounded-1c/mplus-800-latin.woff2",
    contentType: "font/woff2",
  },
  "https://cdnjs.cloudflare.com/ajax/libs/mathjs/13.2.0/math.min.js": {
    vendorPath: "vendor/mathjs/math.min.js",
    contentType: "application/javascript; charset=utf-8",
  },
  "https://cdn.plot.ly/plotly-2.35.2.min.js": {
    vendorPath: "vendor/plotly/plotly-2.35.2.min.js",
    contentType: "application/javascript; charset=utf-8",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css": {
    vendorPath: "vendor/katex/katex.min.css",
    contentType: "text/css; charset=utf-8",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js": {
    vendorPath: "vendor/katex/katex.min.js",
    contentType: "application/javascript; charset=utf-8",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js": {
    vendorPath: "vendor/katex/contrib/auto-render.min.js",
    contentType: "application/javascript; charset=utf-8",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_AMS-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_AMS-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Caligraphic-Bold.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Caligraphic-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Fraktur-Bold.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Fraktur-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Main-Bold.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Main-Bold.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Main-BoldItalic.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Main-Italic.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Main-Italic.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Main-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Main-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Math-BoldItalic.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Math-Italic.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Math-Italic.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_SansSerif-Bold.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_SansSerif-Italic.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_SansSerif-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Script-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Script-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Size1-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Size1-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Size2-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Size2-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Size3-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Size3-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Size4-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Size4-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/fonts/KaTeX_Typewriter-Regular.woff2": {
    vendorPath: "vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2",
    contentType: "font/woff2",
  },
  "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js": {
    vendorPath: "vendor/tesseract/tesseract.min.js",
    contentType: "application/javascript; charset=utf-8",
  },
};

function getScopeUrl() {
  return new URL(self.registration?.scope ?? "./", self.location.href);
}

function buildPrecacheMap(scopeUrl) {
  const map = new Map();
  for (const relPath of PRECACHE_ASSETS) {
    const assetUrl = new URL(relPath, scopeUrl);
    map.set(assetUrl.pathname, assetUrl.href);
    if (relPath === "index.html" || relPath.endsWith("/index.html")) {
      const dirRel = relPath === "index.html" ? "./" : relPath.slice(0, -"index.html".length);
      map.set(new URL(dirRel, scopeUrl).pathname, assetUrl.href);
    }
  }
  return map;
}

function buildScopeCacheSuffix(scopeUrl) {
  return `::${encodeURIComponent(scopeUrl.pathname)}`;
}

function isOwnedPreviousCacheKey(key) {
  return key.startsWith(CACHE_PREFIX) && key.endsWith(SCOPE_CACHE_SUFFIX) && key !== CACHE_NAME;
}

const SCOPE_URL = getScopeUrl();
const SCOPE_CACHE_SUFFIX = buildScopeCacheSuffix(SCOPE_URL);
const CACHE_NAME = `${CACHE_VERSION}${SCOPE_CACHE_SUFFIX}`;
const SW_PATH = new URL("sw.js", SCOPE_URL).pathname;
const PRECACHE_PATH_MAP = buildPrecacheMap(SCOPE_URL);

let openCachePromise = null;
function getCache() {
  if (!openCachePromise) {
    openCachePromise = caches.open(CACHE_NAME).catch((err) => {
      openCachePromise = null;
      throw err;
    });
  }
  return openCachePromise;
}

const HEAVY_VENDOR_RE = /^vendor\/(?:plotly|tesseract)\//;

async function precacheAll() {
  const cache = await getCache();
  // Precache core HTML/CSS/JS/fonts before multi-MB vendor blobs so app shell is ready fastest.
  const ordered = [
    ...PRECACHE_ASSETS.filter((rel) => !HEAVY_VENDOR_RE.test(rel)),
    ...PRECACHE_ASSETS.filter((rel) => HEAVY_VENDOR_RE.test(rel)),
  ];
  const urls = ordered.map((rel) => new URL(rel, SCOPE_URL).href);
  const batchSize = 16;
  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (url) => {
        const res = await fetch(new Request(url, { cache: "reload" }));
        if (!res.ok || res.status !== 200) {
          throw new Error(`Precache failed (${res.status}) for ${url}`);
        }
        await cache.put(url, res);
      }),
    );
  }
}

function cleanCachedResponse(response) {
  if (!response?.redirected) return response;
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: new Headers(response.headers),
  });
}

async function servePrecached(canonicalUrl, request) {
  const cache = await getCache();
  const cached = await cache.match(canonicalUrl);
  if (cached) return cleanCachedResponse(cached);

  const response = await fetch(request);
  const reqUrl = new URL(request.url);
  if (response.ok && response.status === 200 && response.type === "basic" && !reqUrl.search) {
    await cache.put(canonicalUrl, response.clone());
  }
  return response;
}

async function serveVendoredCdn(alias, request) {
  const vendorUrl = new URL(alias.vendorPath, SCOPE_URL).href;
  const cache = await getCache();
  let cached = await cache.match(vendorUrl);
  if (!cached) {
    try {
      const vendorRes = await fetch(new Request(vendorUrl, { cache: "reload" }));
      if (vendorRes.ok && vendorRes.status === 200) {
        await cache.put(vendorUrl, vendorRes.clone());
        cached = vendorRes;
      }
    } catch {
      /* fall through to the original network request below */
    }
  }
  if (cached) {
    const headers = new Headers(cached.headers);
    headers.delete("content-encoding");
    headers.delete("content-length");
    if (alias.contentType) headers.set("content-type", alias.contentType);
    headers.set("access-control-allow-origin", "*");
    headers.set("cross-origin-resource-policy", "cross-origin");
    return new Response(cached.body, {
      status: cached.status,
      statusText: cached.statusText,
      headers,
    });
  }
  return fetch(request);
}

self.addEventListener("install", (event) => {
  // Never call skipWaiting() here: open tabs and drafts stay on the active version until safe.
  event.waitUntil(precacheAll());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter(isOwnedPreviousCacheKey).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.source?.url) {
    try {
      const srcUrl = new URL(event.source.url);
      if (srcUrl.origin !== SCOPE_URL.origin || !srcUrl.pathname.startsWith(SCOPE_URL.pathname)) {
        return;
      }
    } catch {
      return;
    }
  }
  const data = event.data;
  if (!data || typeof data !== "object") return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "GET_VERSION") {
    event.ports?.[0]?.postMessage({
      type: "OFFLINE_VERSION",
      version: CACHE_VERSION,
      assetCount: PRECACHE_ASSETS.length,
      scope: SCOPE_URL.href,
    });
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.headers.has("authorization")) return;
  if (request.cache === "only-if-cached" && request.mode !== "same-origin") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  if (url.origin === SCOPE_URL.origin) {
    if (!url.pathname.startsWith(SCOPE_URL.pathname)) return;
    if (url.pathname === SW_PATH) return;
    const canonicalUrl = PRECACHE_PATH_MAP.get(url.pathname);
    if (!canonicalUrl) return;
    event.respondWith(servePrecached(canonicalUrl, request));
    return;
  }

  // External pages and unbundled external OCR downloads are never cached.
  if (request.mode === "navigate") return;
  const alias = Object.hasOwn(CDN_ALIASES, url.href) ? CDN_ALIASES[url.href] : null;
  if (!alias) return;
  event.respondWith(serveVendoredCdn(alias, request));
});
