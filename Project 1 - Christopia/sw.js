// Christopia offline Service Worker (A10).
// Scoped to the project subpath (`./`); never intercepts sibling paths, external pages,
// personal data endpoints, or unbundled external OCR downloads.

const CACHE_PREFIX = "christopia-offline-";

// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-481b9488e14a";
const PRECACHE_ASSETS = [
  "apps/arcade/adventure-view.js",
  "apps/arcade/adventures.js",
  "apps/arcade/arcade-adventure.css",
  "apps/arcade/arcade-draw.css",
  "apps/arcade/arcade-puzzle.css",
  "apps/arcade/arcade-simulation.css",
  "apps/arcade/arcade.css",
  "apps/arcade/challenges.js",
  "apps/arcade/draw-view.js",
  "apps/arcade/life.js",
  "apps/arcade/orbit.js",
  "apps/arcade/puzzle-view.js",
  "apps/arcade/saves.js",
  "apps/arcade/secrets.js",
  "apps/arcade/shell.js",
  "apps/arcade/simulation-view.js",
  "apps/arcade/sprites.js",
  "apps/assistant/assistant-actions.css",
  "apps/assistant/assistant-actions.js",
  "apps/assistant/assistant-core.js",
  "apps/assistant/assistant-graphs.js",
  "apps/assistant/assistant-tutor.js",
  "apps/assistant/assistant-ui.js",
  "apps/assistant/assistant.css",
  "apps/assistant/study-coach.js",
  "apps/assistant/study-history.js",
  "apps/assistant/study-plan.css",
  "apps/assistant/study-plan.js",
  "apps/computer-science/bigo.js",
  "apps/computer-science/cs-documents.js",
  "apps/computer-science/cs-lib.js",
  "apps/computer-science/cs-tools.css",
  "apps/computer-science/graphs.js",
  "apps/computer-science/regex-worker.js",
  "apps/computer-science/regex.js",
  "apps/computer-science/sorting.js",
  "apps/computer-science/structures.js",
  "apps/desktop/command-palette.js",
  "apps/desktop/controls.css",
  "apps/desktop/controls.js",
  "apps/desktop/desktop.js",
  "apps/desktop/files.css",
  "apps/desktop/files.js",
  "apps/desktop/named-layouts.js",
  "apps/desktop/preferences.js",
  "apps/desktop/shortcuts.js",
  "apps/desktop/widgets-launcher.js",
  "apps/desktop/widgets.css",
  "apps/desktop/widgets.js",
  "apps/desktop/window-chrome.js",
  "apps/desktop/windows.css",
  "apps/desktop/workspace-bar.js",
  "apps/desktop/workspaces.css",
  "apps/drive/drive-forms.js",
  "apps/drive/drive-preview.css",
  "apps/drive/drive-preview.js",
  "apps/drive/drive-records.js",
  "apps/drive/drive-search.js",
  "apps/drive/drive-ui.js",
  "apps/drive/drive.css",
  "apps/drive/record-fields.js",
  "apps/experiments/experiment-editor.css",
  "apps/experiments/experiment-editor.js",
  "apps/experiments/experiment-records.js",
  "apps/experiments/experiment-recovery.js",
  "apps/experiments/experiment-report-ui.js",
  "apps/experiments/experiment-report.css",
  "apps/experiments/experiment-report.js",
  "apps/experiments/experiment-sync.js",
  "apps/experiments/experiments.css",
  "apps/experiments/experiments.js",
  "apps/home/services.css",
  "apps/home/services.js",
  "apps/labs/cs-catalog.js",
  "apps/labs/cs.js",
  "apps/labs/cs/algorithm-debugger.js",
  "apps/labs/cs/compiler-stages.js",
  "apps/labs/cs/cpu-simulator.js",
  "apps/labs/cs/data-structures.js",
  "apps/labs/cs/finite-automata.js",
  "apps/labs/cs/git-dag.js",
  "apps/labs/cs/helpers.js",
  "apps/labs/cs/neural-network.js",
  "apps/labs/cs/os-scheduling.js",
  "apps/labs/cs/pushdown-automata.js",
  "apps/labs/cs/sql-engine.js",
  "apps/labs/cs/turing-machine.js",
  "apps/labs/labs.css",
  "apps/labs/math-catalog.js",
  "apps/labs/math.js",
  "apps/labs/math/calculus.js",
  "apps/labs/math/chaos.js",
  "apps/labs/math/complex-map.js",
  "apps/labs/math/expressions.js",
  "apps/labs/math/fourier-audio.js",
  "apps/labs/math/fractals.js",
  "apps/labs/math/helpers.js",
  "apps/labs/math/lsystem.js",
  "apps/labs/math/ode.js",
  "apps/labs/math/proofs.js",
  "apps/labs/math/statistics.js",
  "apps/labs/math/surface3d.js",
  "apps/labs/math/transform.js",
  "apps/labs/playback.js",
  "apps/labs/render.js",
  "apps/labs/seed.js",
  "apps/labs/ui.js",
  "apps/labs/worker.js",
  "apps/mathematics/latex.js",
  "apps/mathematics/math-documents.js",
  "apps/mathematics/matrix.js",
  "apps/mathematics/plotter.js",
  "apps/mathematics/scanner.js",
  "apps/me/me.css",
  "apps/media/gallery.js",
  "apps/media/library.js",
  "apps/media/media-gallery.css",
  "apps/media/media-music.css",
  "apps/media/media-tv.css",
  "apps/media/media.css",
  "apps/media/music.js",
  "apps/media/shell.js",
  "apps/media/soundtrack.js",
  "apps/media/tv.js",
  "apps/social/calendar.js",
  "apps/social/event-calendar.js",
  "apps/social/events.js",
  "apps/social/forum.js",
  "apps/social/friends-page.js",
  "apps/social/friends.js",
  "apps/social/journal-snapshots.js",
  "apps/social/journal.css",
  "apps/social/journal.js",
  "apps/social/online-sharing.css",
  "apps/social/online-sharing.js",
  "apps/social/online-ui.js",
  "apps/social/online.css",
  "apps/social/sharing-common.js",
  "apps/social/social-lib.js",
  "apps/social/social-pages.css",
  "apps/universe/universe-expedition.css",
  "apps/universe/universe-expedition.js",
  "apps/universe/universe-model.js",
  "apps/universe/universe-navigation.js",
  "apps/universe/universe-renderer.js",
  "apps/universe/universe-scene.css",
  "apps/universe/universe-scene.js",
  "apps/universe/universe.css",
  "apps/universe/universe.js",
  "arcade.html",
  "assets/fonts/digit-lo-fi.woff",
  "assets/fonts/minecraft.ttf",
  "assets/fonts/rocketpop.woff",
  "assets/fonts/rocketpopital.woff",
  "assets/images/assistant-mascot.svg",
  "assets/images/bigo.svg",
  "assets/images/cs-lab.svg",
  "assets/images/events.svg",
  "assets/images/forum.svg",
  "assets/images/friends.svg",
  "assets/images/graphs.svg",
  "assets/images/hero.jpg",
  "assets/images/hero.webp",
  "assets/images/icons/bigo.svg",
  "assets/images/icons/cs-lab.svg",
  "assets/images/icons/folder.svg",
  "assets/images/icons/graphs.svg",
  "assets/images/icons/latex.svg",
  "assets/images/icons/math-lab.svg",
  "assets/images/icons/matrix.svg",
  "assets/images/icons/plotter.svg",
  "assets/images/icons/regex.svg",
  "assets/images/icons/scanner.svg",
  "assets/images/icons/sorting.svg",
  "assets/images/icons/structures.svg",
  "assets/images/journal.svg",
  "assets/images/latex.svg",
  "assets/images/math-lab.svg",
  "assets/images/matrix.svg",
  "assets/images/me/calculator.svg",
  "assets/images/me/headphones.svg",
  "assets/images/me/me.jpg",
  "assets/images/me/me.webp",
  "assets/images/me/notebook.svg",
  "assets/images/me/phone.svg",
  "assets/images/me/polaroid.svg",
  "assets/images/plotter.svg",
  "assets/images/real-analysis-bg.png",
  "assets/images/real-analysis-bg.webp",
  "assets/images/regex.svg",
  "assets/images/scanner.svg",
  "assets/images/sorting.svg",
  "assets/images/stickers/cd.svg",
  "assets/images/stickers/floppy.svg",
  "assets/images/stickers/new-burst.svg",
  "assets/images/stickers/sparkle.svg",
  "assets/images/stickers/under-construction-still.svg",
  "assets/images/stickers/under-construction.svg",
  "assets/images/structures.svg",
  "assistant.html",
  "core/networking/drive-sync.js",
  "core/networking/online-client.js",
  "core/networking/vendor-loader.js",
  "core/offline/offline.js",
  "core/security/drive-import.js",
  "core/security/frame-access.js",
  "core/shell/app-layout.js",
  "core/shell/embedded.js",
  "core/shell/script.js",
  "core/shell/service-windows.js",
  "core/shell/session.js",
  "core/storage/drive-store.js",
  "core/storage/storage.js",
  "cs/big-o.html",
  "cs/data-structures.html",
  "cs/graphs.html",
  "cs/lab.html",
  "cs/regex.html",
  "cs/sorting.html",
  "home.html",
  "images/badges/any-browser.svg",
  "images/badges/christopia.svg",
  "images/badges/made-with-claude.svg",
  "images/badges/math-inside.svg",
  "index.html",
  "math/lab.html",
  "math/latex.html",
  "math/matrix.html",
  "math/plotter.html",
  "math/scanner.html",
  "me.html",
  "media.html",
  "shared/components/chart2d.js",
  "shared/components/dom.js",
  "shared/components/stickers.js",
  "shared/contracts/ids.js",
  "shared/contracts/journal-vault.js",
  "shared/contracts/records.js",
  "shared/contracts/service-catalog.js",
  "shared/contracts/tools.js",
  "shared/styles/embedded.css",
  "shared/styles/style.css",
  "shared/utilities/expr2d.js",
  "shared/utilities/utils.js",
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
const PRECACHE_HASHES = {
  "apps/arcade/adventure-view.js": "c202edc639a5a61e0dd53e311d785d48e8059a74512f9b61967d4d74cf9547f8",
  "apps/arcade/adventures.js": "ac6a786577fa06e5bf2fa6315982bb778d6019a8cdaaf8a52cd210f077dfd056",
  "apps/arcade/arcade-adventure.css": "73f23e18cce33944104c626e2c392796f3a3bfd183ae6f9b10ba5c901eafa874",
  "apps/arcade/arcade-draw.css": "4206b3a73d387e88ec03181197a8c68215770604ba2060dc6ef47ab9b47f7e27",
  "apps/arcade/arcade-puzzle.css": "491c7d8d3e130a54a5dc5c5de53be47939e279aa43e297e0fb58a3fa24ad5f08",
  "apps/arcade/arcade-simulation.css": "3c07967ec2ca4ef5b1a0bdc800834a247494d1a2b663be9a9b9341d3274d015c",
  "apps/arcade/arcade.css": "1587b08226782e91d3089a9a7e98ed7cfcc81da2568bb64ecb851065887a49ce",
  "apps/arcade/challenges.js": "3b03f8de9cdcee12dc64422b032d2e450d5e8627562fd42061aa16d10b1a202d",
  "apps/arcade/draw-view.js": "efd765c1e2e4452edbd02e4b8d176e48bb15d486034be99d69611c63bda47b98",
  "apps/arcade/life.js": "9f2477c9f7c16eb21e483e2ce31828e886d0eebf8b2056969395ea6c4cf350b8",
  "apps/arcade/orbit.js": "94f50b0e772c80c4fc65dac21f90a50cd03018a8f39929256a8af00f73c8fe56",
  "apps/arcade/puzzle-view.js": "4212bfcc3a5b4fd6845cf1381f4745d70683c004240da896dd177983111cea83",
  "apps/arcade/saves.js": "1ef9e8c18f5daeedb02d4ea1170fc24f90f3b190f8ec539c231b347356fa8821",
  "apps/arcade/secrets.js": "098efd2709fccb6a2a1429c41c6f976a672abe1c9d041dd7cb5f2f002b581310",
  "apps/arcade/shell.js": "b335d6bf728a5db6c14cd6acfae726546f7ded72f772e9ffa9725bda9580c844",
  "apps/arcade/simulation-view.js": "93219b5e638600300cb524694398a3d329a343b5a0b13d6db18ec82822d7a02a",
  "apps/arcade/sprites.js": "59722d5a67519c27edd9f98e6f699d2884642a8730cb8a772a746a3eb4f6c7a1",
  "apps/assistant/assistant-actions.css": "6130e77b2c60e8f8484d0a71e795090c84c4ef3c6c4edcaf3b84e59706191616",
  "apps/assistant/assistant-actions.js": "a2a02befae2cf011b6518a51aeda97dee4fa84895281533a88693ee8cd0779d7",
  "apps/assistant/assistant-core.js": "c5cd8186ac6dc56168164e8ec7f81e02af4315b77a88d9b2e0373ca0283c29c1",
  "apps/assistant/assistant-graphs.js": "14ba7b5a813203726929ea2a7f31dc6a265665d75a42404bc10c57e15aa7cbe3",
  "apps/assistant/assistant-tutor.js": "b410ce79d5738947d2aea297feedfc27e6670d4093f9d312f3c24d27fc733ea9",
  "apps/assistant/assistant-ui.js": "f8c9ace69cef4535824116668c491577a2efa1d2ac36aa5a0f9b90066eaa1d54",
  "apps/assistant/assistant.css": "d5b5bd2681ab51f0e9379eeca7022fb10738b2adaa2c1cb93216ec075fc8ee61",
  "apps/assistant/study-coach.js": "8a0303f3118ea1e631265d5e85e05854508358a98eaaddb92440d0b8bdef5e2c",
  "apps/assistant/study-history.js": "3e5734d64f9f092635fa85427b777669a7fd7c5184389a12bd5e5275f5685422",
  "apps/assistant/study-plan.css": "322479522b4734972b732a316b6ef98f83970ff81474a74a0ea378690d40bc67",
  "apps/assistant/study-plan.js": "9997bc9b028ae13f02959c25d2dc2c44b8b48c38ce4f3ffd9d2258f6003e088e",
  "apps/computer-science/bigo.js": "a4f0c23c8b36eb5ce7198691773656fcb16c307b085b47c4b253f6714d22a099",
  "apps/computer-science/cs-documents.js": "eaabe0d45e5cd8e2f08ff9619bdac694be591de5cf1521296640d3738fcc8da7",
  "apps/computer-science/cs-lib.js": "1b5defcda04cd792da6ba7a3cbea147738ace8e121a06b889fb0390897c07859",
  "apps/computer-science/cs-tools.css": "bdb41f0fb9093a48934aec634247f0a2433f9087e73ed20eccaab80d8823455d",
  "apps/computer-science/graphs.js": "2b27752f32406300186d6e1ebd56ec4d0e0abf85e3f4a00b4f8d10822aa4a94b",
  "apps/computer-science/regex-worker.js": "ab1674931b38135643268bac55fde5a41f85973ad23344abc0fcfdee5da5a1e0",
  "apps/computer-science/regex.js": "a64e574e5e89c802c3dbf98e9161ceefad61b6b40fd06292af34cb4bde305033",
  "apps/computer-science/sorting.js": "74993d2db042576de8507c8bd1c92277a1605ac414aba0b9ef1c09b81d8140a1",
  "apps/computer-science/structures.js": "49384aa05b693e8f7192514025d6450141b44bf58115f4f0d3984f3fd6d01b54",
  "apps/desktop/command-palette.js": "c3f3b29a100fbdd1c61cd18405fbe1a4ea0edd9811a480d157af86e0231b2422",
  "apps/desktop/controls.css": "bc98a4e7d40eae39a6a179b23fecabbb4afcd3414f743f59fd3d8b05405f05ec",
  "apps/desktop/controls.js": "373589afc6d091bb44a8f9da6be2283af7c660c192c7250644923dbb94d9b479",
  "apps/desktop/desktop.js": "0d0ca27b853400015ca348661ae96a3969b526a53260c856d7a43e7f990548dd",
  "apps/desktop/files.css": "1bab5defc5703b2f32cf34ae21cb70968ae1978459a97fc9809421c4c5b477a4",
  "apps/desktop/files.js": "56555e6ca978a291b4e22c32d76575b339470aef4bcb4a9472ec9141e6c8eb8a",
  "apps/desktop/named-layouts.js": "3a6c31a5304dfe1fd0d49362395575bc5d8851a57558aa7849fd9fb15881e4d8",
  "apps/desktop/preferences.js": "fe951acf9d97cf8e745efa3b557e822aa4bc98631dc33e2eb23134a0aaa45bbb",
  "apps/desktop/shortcuts.js": "b05a49f063fd52873ed7d3992739501d9a0523a73ebf765cd9f8ea38b3048985",
  "apps/desktop/widgets-launcher.js": "de6e225e51cd9bf32fb19f900ec0a42e2199a84019831b138ea6b5fbe31f2ea0",
  "apps/desktop/widgets.css": "0a23a958235dab0b7a2637c2cfb320c2b0de1bc42c8fb716aae6b5a3d7c0d27d",
  "apps/desktop/widgets.js": "0999abe9de3a4ae254b624ed2aaea0929e803e31aa35bc5b427d414e292a43db",
  "apps/desktop/window-chrome.js": "7aae5bf8e4a9246db3862c5857f999d71b3bbe4ae893246e39bffc8404a22dad",
  "apps/desktop/windows.css": "3188e3e1a444e5fe05d9ca3bd931d5705cd070dd6770f2f7680892be13ce26c0",
  "apps/desktop/workspace-bar.js": "43bf77ca28d105173c0d9fdc6f560fdd1348a03ca18208668734b1566a140fc7",
  "apps/desktop/workspaces.css": "c441586de79709bc322a45c0950061f3cfa58b749201a6815ac68c328117d9fe",
  "apps/drive/drive-forms.js": "c3459fae420b3ff87f6290d336f554a1b87dc6906229ab9c112faa6b90e66b1d",
  "apps/drive/drive-preview.css": "a8bb140fa284f405c01d038dafabd37534e6d06412b47de1501dbb4959ce3863",
  "apps/drive/drive-preview.js": "9195af753d42ed87a3be673e742891118e85f3adad6465e61612e68d4c9f7644",
  "apps/drive/drive-records.js": "bda42d1e33cb6ab1b985ec8ad04e1b684817f96587f291569ff6cd3cabe3fd69",
  "apps/drive/drive-search.js": "b0ba5b8d2c563d58614d689f36ee643b63eb9d0dd34c710e488f6a8bd4e09d4e",
  "apps/drive/drive-ui.js": "a78961127ffc2287c2522719575a4e2b7a95732b71e259dcacb8d715da6c3c8f",
  "apps/drive/drive.css": "4ac5009d904088eaea098ac825a99ed2480b0a55635ec798a880f8e8c3b343bd",
  "apps/drive/record-fields.js": "a4fea72225fa96a33c37a97ee3a37e10d99c0ee1109a8d622a57f48c93400a80",
  "apps/experiments/experiment-editor.css": "4f33503c5fd2e2d3d060c7bc6ec34afff6ba9ef51802d6eff1cbe2126bac5496",
  "apps/experiments/experiment-editor.js": "5e3640c73e1bbf316c13c2532db386a7ce6c5e2e272cd99cbb94eef9fd71825d",
  "apps/experiments/experiment-records.js": "2875bd48eadf020d2639042c380413cbf4e87e4c2f767dc1572d57f833696450",
  "apps/experiments/experiment-recovery.js": "34240c48201f7c64555995175d704270c4a5b59abb0d3ee81e726843ac250153",
  "apps/experiments/experiment-report-ui.js": "4a894425cda409628858902d4d95981a7916f57dfd358df6c5e8903133c48e29",
  "apps/experiments/experiment-report.css": "a5cbe1a8207c8921bb316121f7cf1940cecc3df5357ba4a07d590c48bd467b0f",
  "apps/experiments/experiment-report.js": "ff51e1424083cc410b885c808a4a2324387084b4ade93cc86ef291db16daf33c",
  "apps/experiments/experiment-sync.js": "d5b30bd097487d0e858ec0ea20c6327acd2816dd7e88dbbabed242c9c42238a5",
  "apps/experiments/experiments.css": "a71a499cb790c050af40a13fab4096444f71b50960d8c9b00100a8dc77e25aec",
  "apps/experiments/experiments.js": "0c1cf52606611a5aed2aecb91e80b472001271db27a1da4df8de1e99cd6db5f1",
  "apps/home/services.css": "8187e1a9f197eac5ac0f8337cb3465cdef989b336d4cef5ec79d5a8ef07f0845",
  "apps/home/services.js": "a76e88236d442bcb5beaa46339c41753e9a7db902cffe41a8471271384286283",
  "apps/labs/cs-catalog.js": "69e2eaf338fdfee8a1f7fa843974bb6e0ca9baa23aa21f40ec32086534bfc775",
  "apps/labs/cs.js": "4e6d644083f1f4faebe534d4e1dab2b87d6ddc9bb8012c976e54cf23a4ba7a61",
  "apps/labs/cs/algorithm-debugger.js": "362ca4568e9de894bcd98261ce698093283132a073d5bcf748d6a4eca186ea96",
  "apps/labs/cs/compiler-stages.js": "ed72d99792fba42c113e36ca6e49cb3b7b47e5d6cb3487e9210c71a4c5f81388",
  "apps/labs/cs/cpu-simulator.js": "a6dbe54cff55a50dc3011344b5125c66e9f1342510fc9ba0a39c47da83897310",
  "apps/labs/cs/data-structures.js": "cfdb324358993c7d12570f0f2ec5eee1ab02376919647c40d8bb825196cb2439",
  "apps/labs/cs/finite-automata.js": "9747793baf779d469b16c00296d6f90df33306a7bab015b0ceed6db0201ba4be",
  "apps/labs/cs/git-dag.js": "3400a1bb369459f6d751a0032dcd3c1f3daf3cabb086bcf1229990a7ca27e03c",
  "apps/labs/cs/helpers.js": "9570802c16582478b62f51a87b1806977d6cb95a44cfa703df63d5b0bfce7419",
  "apps/labs/cs/neural-network.js": "5d91eee71911206d6331d2a91bee9cffb46be28633dd8adb87a1ec3da3b46f83",
  "apps/labs/cs/os-scheduling.js": "91b407541158c6055fe18bdc97de079d6ee468c415c534ad71690521b9359f44",
  "apps/labs/cs/pushdown-automata.js": "ca2c1856eb9fbefcfe2b29b48dff2d37543793a4c19a3baafcfa66c08ba93d8b",
  "apps/labs/cs/sql-engine.js": "cac0f2da1f5e4a10817c0e41f150b533eca748bbad858c979b87e93707eafadb",
  "apps/labs/cs/turing-machine.js": "9bd4911902258702b58720625c07bb8cce0c5643fc4b6f161f7e4835aa0609e2",
  "apps/labs/labs.css": "713dab4af1c73b2bee3a604b423dad16bff09531d09f2c56277a69bef24a3b89",
  "apps/labs/math-catalog.js": "ecf2d643ffcf15c30573f2962183e44f3a0bd042eac7c2c7f53b88486cc85037",
  "apps/labs/math.js": "145a0de0c5032f32b00169fcb6e1cef2f90b5f3a43cf082c4341bd08063594ab",
  "apps/labs/math/calculus.js": "1da75c29852f957177d4b181033e092a75979efaf7b2c337c482b607df41e3b3",
  "apps/labs/math/chaos.js": "284f1d4ef28a883010522e4f403fbe1719bb115b1f774f12b854de2d82f5ef26",
  "apps/labs/math/complex-map.js": "6d74994ded75496479163fe5e0f7d72c941532d6c52de57f4bb7994b64ee9266",
  "apps/labs/math/expressions.js": "117684bfba53f720c94e93521de391c0e3f8541f42ef661b23fd43302e5e053a",
  "apps/labs/math/fourier-audio.js": "cfc2918dd7cc93f5aab8a332694541bcb3d98648dd62cdfca163e16fb103443a",
  "apps/labs/math/fractals.js": "74d8bbe4638448a2ee3ad294a11ab48e9099411a67aea050539dc2bacbc541c3",
  "apps/labs/math/helpers.js": "f9b81b501fa04f0ce6f33748e047c3026968719bd08aad3e2614f48feedb82db",
  "apps/labs/math/lsystem.js": "fe4148f4c98c19fba084000f230b23489124e5975e19d95755ead1e806ab9501",
  "apps/labs/math/ode.js": "3b2cd9218ae97360b63abec22a7e3d02c1126f3e3a363f6f7c467365e18e499e",
  "apps/labs/math/proofs.js": "e17f4d2294be80ad7e74280666326fd5ef7b4c66b8c11b8fb98db2bd88ce60e1",
  "apps/labs/math/statistics.js": "8526d490bc280411c020fe19b5b5e297862eff9747a764010c65bd5c8f96369a",
  "apps/labs/math/surface3d.js": "ca8a060cf1f862536e7c1f7f7b02b147ff9eedfbb7c6631386f7d8fd6598df6d",
  "apps/labs/math/transform.js": "1bd04ef7d98434bde8a67b7190a0c72635ca0ce4244877535bbabd28e9d90a39",
  "apps/labs/playback.js": "572429a8f1a431eb6d318e2396cc8be4405aaa7aa19577ae7e98244d7bcd8f31",
  "apps/labs/render.js": "1796e732fe7e2be2999168da4f1aec087357e4af2342e6a68824f523895f65a0",
  "apps/labs/seed.js": "5a0bb545e8c582757ddbe3320e3bfd53eb7b9f5f1c097b882e6e14aa06a6c784",
  "apps/labs/ui.js": "37b20f7d36868f8c81f2cb29390711ae64eda93218872e17286b95d1b90f3520",
  "apps/labs/worker.js": "cdcad9e3dc23e45ddf4da9700a91f35139e0c4e7557f5718ef8550caf1437d19",
  "apps/mathematics/latex.js": "b26873f7a8e984232604b341547b7d42ed8ce8a2650c32d4526182070f2a64f0",
  "apps/mathematics/math-documents.js": "99c466bc84a22e23f01cb62c8b0d080b6500c18f52722a48e051ae67dd88a16d",
  "apps/mathematics/matrix.js": "b88683ff6f265ef07a6c19deaa8f92e9dbbfa92729184bbee30fefd2a79aeb43",
  "apps/mathematics/plotter.js": "cb2cd8fed1d30d2ff6613f037de3116fcf3632f7138d97fe7d9b1849f88b8b4e",
  "apps/mathematics/scanner.js": "e22b716184fc28c4e9d0d4b202f66b7be07e0724d1ad064c46763575165f54f7",
  "apps/me/me.css": "908ea3726000448b54251155ac7d694c7668a273eaa7d4b4f3224740dacd4809",
  "apps/media/gallery.js": "7d5c24fb3c93d873430f25653ecb946f85a74dc6ccc13d3d3966818b22891dfa",
  "apps/media/library.js": "4ba99b022abab1368131ca6e4aa00e27ef2f3ba0494a7f2667957b58c362660a",
  "apps/media/media-gallery.css": "d6a7c92b85ac0b26d29110740ca18ee04ee33b0ac76d71e9614aeb79e736a4e8",
  "apps/media/media-music.css": "a91c294a397e1b341d2e78a7047db469cde5574dc70d9e2d1791886e726fa39e",
  "apps/media/media-tv.css": "bfc5bc12b8650b545efad2ae2850dc89cee6538967de5948b075ebe5eb346190",
  "apps/media/media.css": "47f85d89dd1785cd2052701b51c917c1baa148a312491d2418d2d9f8e6b2b31c",
  "apps/media/music.js": "14d9a17d559f3276f461f393273e6cebb424c9cf213e3ee7abef2146d078a61b",
  "apps/media/shell.js": "8fcb76bc6ce12e6e806169ea4500fd903e31446b738bdce63b4ae09623683e09",
  "apps/media/soundtrack.js": "977ebce9fd48e826ec3c183a2e2365927c3c3729b27680facdf85cf24abde61b",
  "apps/media/tv.js": "359d357b5ad404b7a28feb9925e55999034ad3967dacc2ed803327bcdf23c4dc",
  "apps/social/calendar.js": "0a1280d8a77f4760188d6ba50f12c56e0dd5defe4ccf4308e621d618664d6224",
  "apps/social/event-calendar.js": "5993e2c4b60eae0c29b84f7326dc5cf9008b6d76a51d36719aaad1e5ca4081fd",
  "apps/social/events.js": "183120083730d2dd62eb9a5371dac2c58e155fb821a12883fd6058bc44097fc2",
  "apps/social/forum.js": "cf963bda0e124995295fa17a96e2235325e0f4ccd15f8cd05601d3ca9afe9dfa",
  "apps/social/friends-page.js": "b0973e442772c169b14a2a91fac9b20086828897dfe97d9c19a534f20c4dd50d",
  "apps/social/friends.js": "523bdd8b026953fedd6b6da71db055f60d06b76565bc2862969c69a0f1b5274c",
  "apps/social/journal-snapshots.js": "3ab3efd6c551aec3b037f763c28fb9b678d7ca7d452e6575e631e581cc125bd5",
  "apps/social/journal.css": "964f0573378ac98880c00135e231084dfd79ef5e2150c6814ec0d2be5e93d62d",
  "apps/social/journal.js": "71ffd6681175379ed8b1f55856ae8cc2547db583476304853697e5b921315330",
  "apps/social/online-sharing.css": "1eed929e5aac804a7302f1f6c372245eba2e0f01654e3bb4711de42243fe2aae",
  "apps/social/online-sharing.js": "37dc6c81c618574398882cc2fa4d9197589bce5c8099427371f086dcebc44e76",
  "apps/social/online-ui.js": "ec89aea946a308f30496c8060a1c88b44b96189982b09da8f32d9c98ce37a904",
  "apps/social/online.css": "82b69047fd135c5d9e40f9fe4b954de9ad770d43b1359cafd5451ab5aa637daf",
  "apps/social/sharing-common.js": "befefb80d23bfb2095560ec4f55db0596f78938dc5bf0c4138fd1bee89fb5e19",
  "apps/social/social-lib.js": "e3e1107b3cf585a4f706ac1ad25aca2d1ed9f4bd830011511972a973e5437a78",
  "apps/social/social-pages.css": "fef14db171653a46b53f45762af71cefe4ee92c2afe97c9d673874d46afca5e9",
  "apps/universe/universe-expedition.css": "70bd7bef478877cf4674945870be9f5a4b854bf7883c585f027c0068f43a89f4",
  "apps/universe/universe-expedition.js": "455473dfd1f5d46768fdfa8ad0681face0867585f785d75c7e4824c20adb6451",
  "apps/universe/universe-model.js": "2ea3cec5e423cf89a99b36c01b807fc5d1277993d090ab989bf63ae98d892cdd",
  "apps/universe/universe-navigation.js": "18e9105850250859f400b4f20538947b511cdf78158677943bf8a186bb929dfc",
  "apps/universe/universe-renderer.js": "28264e82f91d9117ea6cbc6ffa49cbd9c37fa830a4c51830379ba2a57a75f0a6",
  "apps/universe/universe-scene.css": "b50632df8a721dd0423aa7eb205de9c988464bd829ac79f01d7359c08f652aca",
  "apps/universe/universe-scene.js": "4a9676aa0cf6a49635ccf656c55e6626ca618a7f580fe8f9d330c2d157c59116",
  "apps/universe/universe.css": "8f641eeadf01518ef59a7dc3683bfe91ca1c66e766f5f0592bee343a7dd88769",
  "apps/universe/universe.js": "ff3e1312fa850b4adbbc45e0bf20d02c9fa951706470a8c6b4cc59d54653f3ec",
  "arcade.html": "fa42a880418aac815c02fe07ae8aba96e31c2f6a525f8d460bfaffffb8adc930",
  "assets/fonts/digit-lo-fi.woff": "a65f5cae98bd6870de497f3bd16457a42804c4881ebec12c78320563479c6155",
  "assets/fonts/minecraft.ttf": "bd47314d301e50ff4d109bff28dfcf637cb7eb13945480259878b848875acc65",
  "assets/fonts/rocketpop.woff": "30c18b0c72567ac5f9d080bbfec76c74aaad1c670c0620b3b3e79cec15b99532",
  "assets/fonts/rocketpopital.woff": "e10df29fc7d129c347852eeca96b1f35827bd3e1600a52f07b5171776eee1b26",
  "assets/images/assistant-mascot.svg": "6e92e29948a3b1ec7389755a1ec3d2e21f1eaf6ea264abc213d594c7e3bdf5cd",
  "assets/images/bigo.svg": "c4a59fe46025711dc0ad1be08a29404f923b1b092ff75b8d386ef1081322be2f",
  "assets/images/cs-lab.svg": "37a83a4a4767ed61fe1c4c486eb93083d33c2eeb4d8a4df09f114b27903bc74c",
  "assets/images/events.svg": "078132a78475adc37a1beaef1130cf010354565250ced5668dd05b4d31815dc9",
  "assets/images/forum.svg": "4b50942d356744b0d69b46e774ead4fa6423a2606252136a1268120fc58c8095",
  "assets/images/friends.svg": "d2b0a307ce5f05908b05850292e4b1244284eb78f870a49b563e8fd6b4ac665a",
  "assets/images/graphs.svg": "9b9658ecf26e2779f16194aeffa421331bbfd37385031e5d15628793d569254f",
  "assets/images/hero.jpg": "b3a4609385fa845179d24e2ce4845371f8232196729a8c8625f09ab567df22dc",
  "assets/images/hero.webp": "acefce49fd86a521c3a8da14190581f1264b601459b6ff226a1e9b8360e5a856",
  "assets/images/icons/bigo.svg": "5cb00496ddf8b74269c5d671be277796fd06dd784bbf8efe032a726be21c9263",
  "assets/images/icons/cs-lab.svg": "8f1610176506b4ceaece520e488443feca8b28fbd3f19a4d74a1fdde3836b3e7",
  "assets/images/icons/folder.svg": "de6574f8afb7f032a5cca58afdfdee8cf32953ec5f9e0d21fb99c15591bd58df",
  "assets/images/icons/graphs.svg": "7e6bfe331dce28bb386fed2476e44d0cc94f96d9477f3eb9769f632c291ee760",
  "assets/images/icons/latex.svg": "55879f091b0602fcda123731d0fd91ab07e89c46d5dd774d6693450ff1936d36",
  "assets/images/icons/math-lab.svg": "ac0cab351b3495afcdc6b77908d3257f5940d5a9cfd702b97efba4160a848d4d",
  "assets/images/icons/matrix.svg": "3f5df865217b7f55cd761c12bd4f83ff08444a5a3dc6274b39dcfe77c8048ef1",
  "assets/images/icons/plotter.svg": "bbe77146d85343235a4c43c3758dc807ef6dc80231207fd7ce4068b8f904fb47",
  "assets/images/icons/regex.svg": "139ab523fda56d6f718e28ca0533c396f3a5cd31c06d1024177f77a06962ff3c",
  "assets/images/icons/scanner.svg": "9702592a5ea322d9f3b86d4c7b2e74017850b864c38bab0920b7c22dc966faac",
  "assets/images/icons/sorting.svg": "40de70a44225bcbfc2697eca9d36cb200e634ac4f7f52fb334cf44db4b67813a",
  "assets/images/icons/structures.svg": "61f61517f55f55c6db87086f6ef4be146c6be8b02d579b7d9ce874dfeebc9894",
  "assets/images/journal.svg": "7182cec7dd1f500183cfc3a75728f9e661375a4607e6ce75375872e1a283de10",
  "assets/images/latex.svg": "d5769470ade9b7d1e6336c715168e7051bcd61215e8081b20b652f325434c3b5",
  "assets/images/math-lab.svg": "722ef081754a50da35fc0d4a7efb89e606a8c3d6212a18756588b345777b0880",
  "assets/images/matrix.svg": "9a041e7d67a85506071f5a5c29f8537e7b6a33910dc0467645acc47f98a62799",
  "assets/images/me/calculator.svg": "f730ee61f48c27368c2dee2652a2bafc010f1750cab670b7b2a4498b75373aa8",
  "assets/images/me/headphones.svg": "1f34f6fceeec8e8e55f3473d1beef1830a1c11e382f7427e01dfd281f9b04117",
  "assets/images/me/me.jpg": "1f1a289f8b0d97e1dd9001b4397cc79e8ac81b5f1a9eb438045581a8ba525465",
  "assets/images/me/me.webp": "a064fdb1e438b2ae621b0a05a2c72c0e857ebd728615a0b71be43dae7e7229d7",
  "assets/images/me/notebook.svg": "4ab50c434fde04c863f0970e8966c37ba5de8893206a7c497d328c3dbde2b300",
  "assets/images/me/phone.svg": "d154a83c20301d5279529f55a2de3c421117a4c0d200d97517f1861d30f9de7d",
  "assets/images/me/polaroid.svg": "6f6edae2f13660cdb1b65f6c0c773c06cd49ff4968b81bbf182e4199b3c6f0f6",
  "assets/images/plotter.svg": "d958b3f2687f133792f8e34521b93409451e4db35c0c0b2f4112444cd725c0ea",
  "assets/images/real-analysis-bg.png": "1ec47ef9ff9d80172e58e6b2b6b27c7015da4ed8f254d7f01512b637f7135e8f",
  "assets/images/real-analysis-bg.webp": "afbce7a8506565a114fdc2bf0f295416cb26c5f769c6d4dd71e8ae4ac79be011",
  "assets/images/regex.svg": "bb098d04b99023c84a91a9e5f1141f0e7991ac10cabeed546e7ad5afb104e0ed",
  "assets/images/scanner.svg": "c73d886fca689710c947f93796a29d3a7b6138deeb24427bebed0dcb16492371",
  "assets/images/sorting.svg": "d9a4dab21a63cd6c1a86730fc86433d9217444f9a26a7abf323aa8beaaf1f30d",
  "assets/images/stickers/cd.svg": "00a5d26c70fec7c8be7b3e26f31c2d9f8e2e11352de35e838ba3c1cefaf31a41",
  "assets/images/stickers/floppy.svg": "a166a9863dcdec9c64f69e9c921b071ed381ef676d0278a14448a2a038b4fa55",
  "assets/images/stickers/new-burst.svg": "c27575194056cac17b87c8c7df22ad4b27ab3132d7d9f64efa4b4680fabd30b8",
  "assets/images/stickers/sparkle.svg": "759fbd90a073a431554b6ca09f0e614e4400108d39d4a9741f9791fc5276f3cf",
  "assets/images/stickers/under-construction-still.svg": "8346498f51392f4a8b27fcb2c3d511aa9333cae612610e2ce2cb9560ac33a5ed",
  "assets/images/stickers/under-construction.svg": "7dcee474e4da0979b4e456a1ff5a8d39ced3d930f46af6d831b58c0f95336297",
  "assets/images/structures.svg": "2a684afef2a9669c477525cdd3bf2c0179cdc57f073c45c9e67546151988155b",
  "assistant.html": "2c4d7e47bc467e3038be474a82e03ff57216855016f79be2dfd19654eef7565e",
  "core/networking/drive-sync.js": "c3b9fae4bbb85c7ccc84b776efac114b7992cc895d7b0f886ff0e0b285c68e2e",
  "core/networking/online-client.js": "017823d54aed4daa8fce1f54780d29cb128ba701106a0f79e75e9c45c294a51b",
  "core/networking/vendor-loader.js": "6a65a3a98070795f514e717a3c1f34129e021d941aaec8d9f07dd620f821c6c2",
  "core/offline/offline.js": "e9c8945fbbd0c7dc1993fff0baafd1d1c8cfa72f268e9d292a99b79bf7d6e3df",
  "core/security/drive-import.js": "433acf3385831fc5ceacf61b63eaed6fbfc5474db8ffb0bc7aff3cdd7bd6f62e",
  "core/security/frame-access.js": "1915bf89a8d844eaf9cc28af83f28819da2babcf6c470ff514b1257cb0ab12b4",
  "core/shell/app-layout.js": "d3e63d3f7eadfea435a35201661f759031f315a334f56de5c17c52302b78548e",
  "core/shell/embedded.js": "580698f6c01b513bf10d8ecae462dcb767ce1fb6fb586a4e01c497e6f95554e5",
  "core/shell/script.js": "b11d307cfabafc90a1fc6e254ee271c514b2e8cef6a8e423cdf38b267a420abb",
  "core/shell/service-windows.js": "bd28f287e14789924f299e73f4a2963a9cd089b90e8f424bd9a6bdb2c847d687",
  "core/shell/session.js": "c8cbaee08a9a4b37f31f9cdb553370a057e064ca3c5275707c301d9e4722b773",
  "core/storage/drive-store.js": "aef84569328c6befa5df90029f5d0618fc342bcb5ca1f6330d06bf721780351d",
  "core/storage/storage.js": "7711192514dfe28df522877ae929831cd8c0ea8d342a73b3bb93348c38efd2ee",
  "cs/big-o.html": "6a21016da63ebbf26e6328eeeba12c6f7609f6e78064c878cb9dd2e632333cd6",
  "cs/data-structures.html": "6e3673f1ef16b37853470ef1c8da582b50999faf2967983b39e1aa3ea3945281",
  "cs/graphs.html": "3c34151d26c99fccbfa6636a115ca3037b87b7a98bc59efc380d0dc02d5c5efd",
  "cs/lab.html": "d9109752ec5f6dddf11faaf19a55acbbca3ddff7cedf0ab43348218f85c6da5d",
  "cs/regex.html": "c8177e4ee440b82d9bc4694afd3dffff6f06ff88861291115f70bdf60d9ee1b5",
  "cs/sorting.html": "34ef467c4f9812fac3a977a3937e45fdc69e736dcb6e42ebff13dcaa4640e31a",
  "home.html": "861c6225e12fe1cfbe93b31e329581764e87dfd5641bd42e44210eb9a9fe031d",
  "images/badges/any-browser.svg": "c1c26c228c3e6c1543dca3bbc8c042c3e444f2c8c43b64e3f6728f291771257d",
  "images/badges/christopia.svg": "00d7b7c9c0be4e86d9729a523281b0a01f0c5e33f585c92127bc3c352e8157e1",
  "images/badges/made-with-claude.svg": "30695d30c4e111942294128b3c996b92ee5408d77b0ad25e58a4d7377cf23ffb",
  "images/badges/math-inside.svg": "8c575a8d9cdf17cb60353c5b4fbc126df69cccf408d6019ab8ff952ccd64e05f",
  "index.html": "fe610c2fbe5ca14e19eeb16c9d831e49d12a5c282e0135e5fe9c60117af97e34",
  "math/lab.html": "14759f1931506d4f26749861561bec12e06af3e4e6a44369c88b4a1418a4f508",
  "math/latex.html": "f1b535dc27ea6c7d0e05dcbea65995f4e90788ec3a31cb3ec85a68ade614997d",
  "math/matrix.html": "aae1e8017f81f77ac06b20869790dcdacc9f571e1b10de1ca9333f6ee56467ef",
  "math/plotter.html": "0f3bbefe1947fb6ee99e3911cc2f56929bddaefb4c37807cd95d0435b4cbcfd0",
  "math/scanner.html": "112d7d3b7c8b3d7cf3e6d33ca81d156db6cf2e75a058e8abac830fb63cc4976f",
  "me.html": "e67ae1429482ecc8d356d1603dc6f6be5037d4b64e1fb4c6c48e1061a1b23d59",
  "media.html": "98bbc3e134917d0791feca1d14f06902b52367f2b74ec6fbb8b2890e1801439c",
  "shared/components/chart2d.js": "371a8cb1aaab70574a9e6f603fb6f4b6fbac330ef4c2fd0a17574ea32f6b0234",
  "shared/components/dom.js": "c92b298021c9140c19f9569b4f495523b4bf60a8f8da11eee2b04acc9470add7",
  "shared/components/stickers.js": "8597effa543e130d01110a4a7c0803a129d46c84f2723e5a048c313d92efe44b",
  "shared/contracts/ids.js": "001d1c0d8db316b43b426c676a74634e708d4a822ae43803fcc2e39a96355a22",
  "shared/contracts/journal-vault.js": "620a14f6bbff6e2a94fd9dc468a5c91e9ef52fd1318a3256079c36760e3f25ae",
  "shared/contracts/records.js": "7aaa5d7c727980168f0280e05eb33a275b141a268e0ba84a603ff09e3207b3b7",
  "shared/contracts/service-catalog.js": "780c44d3044c82e61f3a86ce67e408c4502fa2ff1b8c7930aad77234dbf40f18",
  "shared/contracts/tools.js": "b771098cb5548384d20dc695ecf3f939532c0688524171bc97ab0d29b1245852",
  "shared/styles/embedded.css": "ace13d996ca7e6b8cc17984878f8a2fc3d3a62a3acd49f0bf90d026c0c58286d",
  "shared/styles/style.css": "cae8d038d745e69b9e1cef1889b8d1c515a3639cb14d5402081310be2419893f",
  "shared/utilities/expr2d.js": "65b0601f3e0685fe735106b051e0946291235188cf7bd9282efccfdeb7e79d02",
  "shared/utilities/utils.js": "11ef71c88f18906c11572729fe24943429a11e9b9026af6f7744e878bf58805a",
  "social/events.html": "a1122f4f31d4be6cb943e48ddce9e74e39c476c0eff7107ce9ba97584bc200da",
  "social/forum.html": "95fe9ff9b783ad0a66f3862f4df2e4fb236c8606b59c00c02300bb16467e927b",
  "social/friends.html": "64efb7164008cc8ec15e84b3cf52333c101afc7b0c9d3c24a23e5487cdabf37a",
  "social/index.html": "ddc1c46f67db969597418a030698db6e206d853b51bc56076c6cec83b7489c88",
  "social/journal.html": "63616a0f762641dc5068b2f9252a3fc3ef0618773a8303479dd304df8fee1ec6",
  "social/online.html": "3c2193cea8ca4912270d3e483beb07afc75fe8ac729e8bfbfbe58dd1e0f7cf92",
  "tools.html": "69582c016cb7e43df0246f262792a76befa8ab9b8973f9ff1484663e85d9a85e",
  "vendor/98.css/98.css": "2201559a3d41c645ca7ca3142d9488e68e6f3d79fb912f5acac6021ac75e66c0",
  "vendor/98.css/ms_sans_serif.woff": "11318ea166b8c0112088af3fa038da18071a3fe93d0a39c894998a940e804ba0",
  "vendor/98.css/ms_sans_serif.woff2": "11b5a68acb6b967d1faa5a3f58432028e9c9cada37c8778d9dcc7415dca73a32",
  "vendor/98.css/ms_sans_serif_bold.woff": "e7b28b601df431c5f7b62c466380ac9869395eacf4c9fafec5f4d7a67040e963",
  "vendor/98.css/ms_sans_serif_bold.woff2": "5f3fbc5790b315fc158b749078e7fd1d74e1f9b463f6b7266c1908cb82a450ae",
  "vendor/fonts/m-plus-rounded-1c/m-plus-rounded-1c.css": "e482a08ee734a75088b29f5aae1f4f98c880c6c85139815c9967a0e517af6145",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-greek.woff2": "3f47dd2e36959a68ec9267d41595f3206f13353ff7d74a8b3f587f5e0a05e5bd",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin-ext.woff2": "a434c3f56ed9d818b5f2c537f56b3e74404c3129f72758c321e38531647e8802",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin.woff2": "2071edce3675ed9c2e79563a08c3f399a290c4c439a4f2ae6f330283e0bf9fba",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-101.woff2": "6f024480d4ae6e2dfbf5d1249d5fc6f17ded9e6d96829d37dcc99ec19ae053f5",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-107.woff2": "f38d163556b2aa4a374a111f328f19eccc21f019ff9ab225839f28bc011bb75e",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-108.woff2": "f51f4eca24b16f5f370479d17a2ddd9f9489bee167ec0b07a26419d2444a2aca",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-58.woff2": "705f94c86c6ac3ca15aca0af5e9b82d7dcfc7918c426979d981271b9ac3887bc",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-94.woff2": "9fe3a29ed461b83772c7214ac5d8ba2c252de0767025ec74622f61442abd4dfe",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-sub-95.woff2": "491b41e4b89d806d3f3607cb089ebf651bdd6b58addc8771e0cbab5f55f069bb",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-greek.woff2": "acb58f85c9a06413a794566eaabd27a8946c4b4e3c642898d26e50f873a5d543",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin-ext.woff2": "5860a2baf383367298534e2444b21a27f30c7ac31fbc01ed4689d81e711e3ba4",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin.woff2": "5bc9f941391ac451c8857ea5ec138b29d64ab144c24c7504f92285f2581fc6a3",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-101.woff2": "06bb1250151c81150e2efb8e5596897769e4af00ab7fc8a175d795a68e7d1fa5",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-107.woff2": "e95c4bcae6ed684825156c6cf424ffe0a43b3030eb3e8c95afe55be982e0ca38",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-108.woff2": "d41053b47649ecd1c52749157492bfd97ffbb54b921db9157bfbaf374f01dcf6",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-58.woff2": "4bf0c50bf1c2963a6b2f8dd4bcaf52ca046b0054f4cbb14d8ed8846f997c5dc5",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-94.woff2": "21e0ab01fa27b62605bf3be6fcef19713a007b1ff1e8fad544a7129c677fb413",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-sub-95.woff2": "487f77adcbf0c9fb4de2be5a267bf418adcc20c9229d488c2a3700dbf9ca75be",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-greek.woff2": "6a8ab85be8e047968c83d9b67d929653c7af30096aa389ada83383625221d7d5",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-latin-ext.woff2": "534fd529eb9da86d302b560b809bfb6304cdf4f47ca1466c7c4d75e0f80d3dde",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-latin.woff2": "73247529dc06b255b6b85dd3e42a7af5f2f516761a468003765d421e212140ac",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-101.woff2": "75d8910b2008793f041c612125dd485849946dcf55380926b3b9d5169c870170",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-107.woff2": "872f9669ee45d16431d9f3ea0d807b2024f5e71c0032083dff5277858ac97dea",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-108.woff2": "c5fd4d921fe2f73178f2b1971d395c8fde407dacf6c9f9640edb201b6cb0527b",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-58.woff2": "d601739d8e40f21862814353285d4a1d1b969336cf4b6bc334bbfa0f56ce0a67",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-94.woff2": "345b3986801cdf8a02a89de7d54ae99dd4fffdd5b56f441e0d3486ef2ad9d212",
  "vendor/fonts/m-plus-rounded-1c/mplus-800-sub-95.woff2": "7f684726b5454bf41a141c79860a20a5dc6e89193f7e0e77c68404844b720277",
  "vendor/katex/contrib/auto-render.min.js": "7b57d427ac6270677daf8d8380ded2cc73336f9149a167b8e1fe0d6ef66604ae",
  "vendor/katex/fonts/KaTeX_AMS-Regular.woff2": "0cdd387c9590a1a9f9794560022dbb59654a7d86f187aa0c81495ad42d3a7308",
  "vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2": "de7701e42cf1f4cf0b766c03fb27977207eee2f4fd5d76fa82188406da43ea4c",
  "vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2": "5d53e70ad607c2352162dec9e0923fb54ecdafaccbf604cd8dcf7d00facb989b",
  "vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2": "74444efd593c005e3f4573b44524704c0af0a937fe911cca9e94068d0d140d3f",
  "vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2": "51814d270d06ff0255dba0799994fa4d8c84d11f09951d47595f4abb1f3602dc",
  "vendor/katex/fonts/KaTeX_Main-Bold.woff2": "0f60d1b897938ec918c8ce073092411baf9438f6739465693ff18b0f9d20b021",
  "vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2": "99cd42a3c072d918f2f44984a807cf7aa16e13545fd0875fc07c6c65f99e715b",
  "vendor/katex/fonts/KaTeX_Main-Italic.woff2": "97479ca6cce906abc961ecac96faa5f9ca2e61b8e7670d475826bcdee9a7c267",
  "vendor/katex/fonts/KaTeX_Main-Regular.woff2": "c2342cd8b869e01752a9321dc17213fc40d4d04c79688c1d43f2cf316abd7866",
  "vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2": "dc47344dbb6cb5b655c8460d561f4df5f501b90c804ad3c6cec65fe322351ab1",
  "vendor/katex/fonts/KaTeX_Math-Italic.woff2": "7af58c5ec8f132a2ddde9027c6d7814decce4d3b822a11192a42a20e2e973264",
  "vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2": "e99ae51144bf1232efcc1bfe5add36262c6866b0faab24fa75740e1b98577a62",
  "vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2": "00b26ac825e2095056396e0553b8ac26d3f8ad158c3826e28b4c45b385c4714a",
  "vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2": "68e8c73ef42afd3ccec58bf0fba302cce448938e7fc020a5e31f8a952eee1342",
  "vendor/katex/fonts/KaTeX_Script-Regular.woff2": "036d4e95149b69ff9bcc0cd55771efeb25ffa3947293e69acd78d5ac328c684b",
  "vendor/katex/fonts/KaTeX_Size1-Regular.woff2": "6b47c40166b6dbe21a5dfca7718413f2147fd2399be1ba605d8ad39cedf25dfe",
  "vendor/katex/fonts/KaTeX_Size2-Regular.woff2": "d04c54219f9eaec6d4d4fd42dfb28785975a4794d6b2fc71e566b9cd6db842dd",
  "vendor/katex/fonts/KaTeX_Size3-Regular.woff2": "73d591271b1604960cb10bb90fee021670af7297017e0e98480b332d11f51995",
  "vendor/katex/fonts/KaTeX_Size4-Regular.woff2": "a4af7d414440a1c1790825cfb700cf9cf43b0f2c4b04f0ebc523011ad9853ec0",
  "vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2": "71d517d67827787cfabdf186914cc3358eda539e37931941f2b2fd4a21f68c0b",
  "vendor/katex/katex.min.css": "717bc9ae7853b61f0f76455dddf0ecd4f527a783f42de2ac24684899c1c46258",
  "vendor/katex/katex.min.js": "e6bfe5deebd4c7ccd272055bab63bd3ab2c73b907b6e6a22d352740a81381fd4",
  "vendor/mathjs/math.min.js": "6d39af7a747493210e9a2c74c30815c3101a2cba8d6e62173cbb0a4f1e6cbbf9",
  "vendor/plotly/plotly-2.35.2.min.js": "6d21266ce1bd7d9e5ab4e115989c70c20de0382fd973a8f26ab58619eba4d603",
  "vendor/tesseract/lang/eng.traineddata.gz": "45b4cb346724ac1774f1c36f42f182b887bcdb28ebe63e6fff90ac41f3fcff91",
  "vendor/tesseract/tesseract-core-lstm.js": "fc54a973687325599214294ec90ea9665309cbdf6ca727c43a64651f24e923f7",
  "vendor/tesseract/tesseract-core-lstm.wasm": "5db58ea4d1bd4256be81e8ae3b4fa226c4625dfba1850b1b3308dbf3700e9929",
  "vendor/tesseract/tesseract.min.js": "a8e29918d098b2b06e1012bdaeffb4aec0445c5d5654709023e0bd1f442a80e8",
  "vendor/tesseract/worker.min.js": "aca1229639fc9907d86f96e825955a2b7c5716d17f3bc3acd71f9c7ab66181fc",
};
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

function bufferToHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

async function tryReuseVerifiedAsset(prevCaches, url, expectedHash) {
  if (!expectedHash || !prevCaches.length || !globalThis.crypto?.subtle?.digest) {
    return null;
  }
  for (const prevCache of prevCaches) {
    try {
      const cached = await prevCache.match(url);
      if (!cached || !cached.ok || cached.status !== 200 || cached.redirected) continue;
      if (cached.type !== "basic" && cached.type !== "default") continue;
      const bodyBuffer = await cached.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", bodyBuffer);
      if (bufferToHex(digest) !== expectedHash) continue;

      const headers = new Headers(cached.headers);
      if (headers.has("content-encoding")) {
        headers.delete("content-encoding");
        headers.delete("content-length");
      }
      return new Response(bodyBuffer, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
    } catch {
      /* fall through to next cache or network fetch */
    }
  }
  return null;
}

async function precacheAll() {
  const cache = await getCache();
  const assetHashes =
    typeof PRECACHE_HASHES === "object" && PRECACHE_HASHES !== null ? PRECACHE_HASHES : null;
  let prevCaches = [];
  if (assetHashes) {
    const keys = await caches.keys();
    const prevKeys = keys.filter(isOwnedPreviousCacheKey);
    if (prevKeys.length) {
      prevCaches = await Promise.all(prevKeys.map((key) => caches.open(key)));
    }
  }

  // Precache core HTML/CSS/JS/fonts before multi-MB vendor blobs so app shell is ready fastest.
  const ordered = [
    ...PRECACHE_ASSETS.filter((rel) => !HEAVY_VENDOR_RE.test(rel)),
    ...PRECACHE_ASSETS.filter((rel) => HEAVY_VENDOR_RE.test(rel)),
  ];
  const batchSize = 16;
  for (let i = 0; i < ordered.length; i += batchSize) {
    const batch = ordered.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (rel) => {
        const url = new URL(rel, SCOPE_URL).href;
        const expectedHash =
          assetHashes && Object.hasOwn(assetHashes, rel) ? assetHashes[rel] : null;
        const reused = await tryReuseVerifiedAsset(prevCaches, url, expectedHash);
        if (reused) {
          await cache.put(url, reused);
          return;
        }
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
