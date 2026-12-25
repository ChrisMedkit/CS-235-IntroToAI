// Christopia offline Service Worker (A10).
// Scoped to the project subpath (`./`); never intercepts sibling paths, external pages,
// personal data endpoints, or unbundled external OCR downloads.

const CACHE_PREFIX = "christopia-offline-";

// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-df7aec78ec1b";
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
  "css/study-plan.css",
  "css/style.css",
  "css/universe-expedition.css",
  "css/universe-scene.css",
  "css/universe.css",
  "css/widgets.css",
  "css/windows.css",
  "css/workspaces.css",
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
  "js/command-palette.js",
  "js/controls.js",
  "js/cs-documents.js",
  "js/cs-lib.js",
  "js/desktop.js",
  "js/dom.js",
  "js/drive-import.js",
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
  "js/named-layouts.js",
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
  "js/study-coach.js",
  "js/study-history.js",
  "js/study-plan.js",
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
  "js/workspace-bar.js",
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
const PRECACHE_HASHES = {
  "arcade.html": "0bb3a86756483530538c26edc9d1d78aba225351c28dd35c43c92cd69f12475b",
  "assistant.html": "832770ea284a4ea58387e76afcba8eb6f4042deb9477a5af05d1129aa011c482",
  "cs/big-o.html": "341e59984fc1e137cee0579d4cdd8f029127bc5f43eef92d77193bd8a1927381",
  "cs/data-structures.html": "79b60699c763bd78290d874d89084769de38fea1ced0ea9a82ada829a28a08f0",
  "cs/graphs.html": "610946fd91017c9eabae02a66a9b7a10810e5a265ae45071d81401b8a0262e5c",
  "cs/lab.html": "529e3c7d2c627fdd83ae47cce11e32f524d400088b57b4b1e4713f6cc0b4220e",
  "cs/regex.html": "a982fa0136f7bd33638b0061fe860ad8ab9ed8edfd603e66b2adca58b1fc2f24",
  "cs/sorting.html": "d54025a51ae3245c7149415df6dd7112e5352aba0c5f2c1e1bcb1112a79ad760",
  "css/arcade-adventure.css": "73f23e18cce33944104c626e2c392796f3a3bfd183ae6f9b10ba5c901eafa874",
  "css/arcade-draw.css": "4206b3a73d387e88ec03181197a8c68215770604ba2060dc6ef47ab9b47f7e27",
  "css/arcade-puzzle.css": "491c7d8d3e130a54a5dc5c5de53be47939e279aa43e297e0fb58a3fa24ad5f08",
  "css/arcade-simulation.css": "3c07967ec2ca4ef5b1a0bdc800834a247494d1a2b663be9a9b9341d3274d015c",
  "css/arcade.css": "1587b08226782e91d3089a9a7e98ed7cfcc81da2568bb64ecb851065887a49ce",
  "css/assistant-actions.css": "6130e77b2c60e8f8484d0a71e795090c84c4ef3c6c4edcaf3b84e59706191616",
  "css/assistant.css": "d5b5bd2681ab51f0e9379eeca7022fb10738b2adaa2c1cb93216ec075fc8ee61",
  "css/controls.css": "7fb0d6b8b0ba7303cd8cb927c764a5d7f65486407e39f915a4f31b857715d11f",
  "css/cs-tools.css": "bdb41f0fb9093a48934aec634247f0a2433f9087e73ed20eccaab80d8823455d",
  "css/drive-preview.css": "3629f324e299d1ba10da731775abd22ec30e82f9a1e25f6ae4e262519fff3cbb",
  "css/drive.css": "5c6e71bb955ec189756798a6b4810f18fc2d179d8ba4957cd0bcf1c2bcf8bb04",
  "css/embedded.css": "ace13d996ca7e6b8cc17984878f8a2fc3d3a62a3acd49f0bf90d026c0c58286d",
  "css/experiment-editor.css": "4f33503c5fd2e2d3d060c7bc6ec34afff6ba9ef51802d6eff1cbe2126bac5496",
  "css/experiment-report.css": "a5cbe1a8207c8921bb316121f7cf1940cecc3df5357ba4a07d590c48bd467b0f",
  "css/experiments.css": "a71a499cb790c050af40a13fab4096444f71b50960d8c9b00100a8dc77e25aec",
  "css/files.css": "1bab5defc5703b2f32cf34ae21cb70968ae1978459a97fc9809421c4c5b477a4",
  "css/journal.css": "964f0573378ac98880c00135e231084dfd79ef5e2150c6814ec0d2be5e93d62d",
  "css/labs.css": "713dab4af1c73b2bee3a604b423dad16bff09531d09f2c56277a69bef24a3b89",
  "css/me.css": "908ea3726000448b54251155ac7d694c7668a273eaa7d4b4f3224740dacd4809",
  "css/media-gallery.css": "d6a7c92b85ac0b26d29110740ca18ee04ee33b0ac76d71e9614aeb79e736a4e8",
  "css/media-music.css": "a91c294a397e1b341d2e78a7047db469cde5574dc70d9e2d1791886e726fa39e",
  "css/media-tv.css": "bfc5bc12b8650b545efad2ae2850dc89cee6538967de5948b075ebe5eb346190",
  "css/media.css": "47f85d89dd1785cd2052701b51c917c1baa148a312491d2418d2d9f8e6b2b31c",
  "css/online-sharing.css": "1eed929e5aac804a7302f1f6c372245eba2e0f01654e3bb4711de42243fe2aae",
  "css/online.css": "82b69047fd135c5d9e40f9fe4b954de9ad770d43b1359cafd5451ab5aa637daf",
  "css/services.css": "8187e1a9f197eac5ac0f8337cb3465cdef989b336d4cef5ec79d5a8ef07f0845",
  "css/social-pages.css": "fef14db171653a46b53f45762af71cefe4ee92c2afe97c9d673874d46afca5e9",
  "css/study-plan.css": "322479522b4734972b732a316b6ef98f83970ff81474a74a0ea378690d40bc67",
  "css/style.css": "f96f15566a629a62f8a3a4660baacab53307ff3c1e62dc68667743ca3b0fc5b8",
  "css/universe-expedition.css": "70bd7bef478877cf4674945870be9f5a4b854bf7883c585f027c0068f43a89f4",
  "css/universe-scene.css": "b50632df8a721dd0423aa7eb205de9c988464bd829ac79f01d7359c08f652aca",
  "css/universe.css": "8f641eeadf01518ef59a7dc3683bfe91ca1c66e766f5f0592bee343a7dd88769",
  "css/widgets.css": "0a23a958235dab0b7a2637c2cfb320c2b0de1bc42c8fb716aae6b5a3d7c0d27d",
  "css/windows.css": "70614827e09a800d0385a8bd7af3258b8736d4fbc344056617af3933704aaa59",
  "css/workspaces.css": "c441586de79709bc322a45c0950061f3cfa58b749201a6815ac68c328117d9fe",
  "fonts/digit-lo-fi.woff": "a65f5cae98bd6870de497f3bd16457a42804c4881ebec12c78320563479c6155",
  "fonts/minecraft.ttf": "bd47314d301e50ff4d109bff28dfcf637cb7eb13945480259878b848875acc65",
  "fonts/rocketpop.woff": "30c18b0c72567ac5f9d080bbfec76c74aaad1c670c0620b3b3e79cec15b99532",
  "fonts/rocketpopital.woff": "e10df29fc7d129c347852eeca96b1f35827bd3e1600a52f07b5171776eee1b26",
  "home.html": "e9314a3da10836eaf4ac7b7bc59ca0fd13bdd7a0a395bcba0193ed68ac34e424",
  "images/assistant-mascot.svg": "6e92e29948a3b1ec7389755a1ec3d2e21f1eaf6ea264abc213d594c7e3bdf5cd",
  "images/badges/any-browser.svg": "c1c26c228c3e6c1543dca3bbc8c042c3e444f2c8c43b64e3f6728f291771257d",
  "images/badges/christopia.svg": "00d7b7c9c0be4e86d9729a523281b0a01f0c5e33f585c92127bc3c352e8157e1",
  "images/badges/made-with-claude.svg": "30695d30c4e111942294128b3c996b92ee5408d77b0ad25e58a4d7377cf23ffb",
  "images/badges/math-inside.svg": "8c575a8d9cdf17cb60353c5b4fbc126df69cccf408d6019ab8ff952ccd64e05f",
  "images/bigo.svg": "c4a59fe46025711dc0ad1be08a29404f923b1b092ff75b8d386ef1081322be2f",
  "images/cs-lab.svg": "37a83a4a4767ed61fe1c4c486eb93083d33c2eeb4d8a4df09f114b27903bc74c",
  "images/events.svg": "078132a78475adc37a1beaef1130cf010354565250ced5668dd05b4d31815dc9",
  "images/forum.svg": "4b50942d356744b0d69b46e774ead4fa6423a2606252136a1268120fc58c8095",
  "images/friends.svg": "d2b0a307ce5f05908b05850292e4b1244284eb78f870a49b563e8fd6b4ac665a",
  "images/graphs.svg": "9b9658ecf26e2779f16194aeffa421331bbfd37385031e5d15628793d569254f",
  "images/hero.jpg": "b3a4609385fa845179d24e2ce4845371f8232196729a8c8625f09ab567df22dc",
  "images/hero.webp": "acefce49fd86a521c3a8da14190581f1264b601459b6ff226a1e9b8360e5a856",
  "images/icons/bigo.svg": "5cb00496ddf8b74269c5d671be277796fd06dd784bbf8efe032a726be21c9263",
  "images/icons/cs-lab.svg": "8f1610176506b4ceaece520e488443feca8b28fbd3f19a4d74a1fdde3836b3e7",
  "images/icons/folder.svg": "de6574f8afb7f032a5cca58afdfdee8cf32953ec5f9e0d21fb99c15591bd58df",
  "images/icons/graphs.svg": "7e6bfe331dce28bb386fed2476e44d0cc94f96d9477f3eb9769f632c291ee760",
  "images/icons/latex.svg": "55879f091b0602fcda123731d0fd91ab07e89c46d5dd774d6693450ff1936d36",
  "images/icons/math-lab.svg": "ac0cab351b3495afcdc6b77908d3257f5940d5a9cfd702b97efba4160a848d4d",
  "images/icons/matrix.svg": "3f5df865217b7f55cd761c12bd4f83ff08444a5a3dc6274b39dcfe77c8048ef1",
  "images/icons/plotter.svg": "bbe77146d85343235a4c43c3758dc807ef6dc80231207fd7ce4068b8f904fb47",
  "images/icons/regex.svg": "139ab523fda56d6f718e28ca0533c396f3a5cd31c06d1024177f77a06962ff3c",
  "images/icons/scanner.svg": "9702592a5ea322d9f3b86d4c7b2e74017850b864c38bab0920b7c22dc966faac",
  "images/icons/sorting.svg": "40de70a44225bcbfc2697eca9d36cb200e634ac4f7f52fb334cf44db4b67813a",
  "images/icons/structures.svg": "61f61517f55f55c6db87086f6ef4be146c6be8b02d579b7d9ce874dfeebc9894",
  "images/journal.svg": "7182cec7dd1f500183cfc3a75728f9e661375a4607e6ce75375872e1a283de10",
  "images/latex.svg": "d5769470ade9b7d1e6336c715168e7051bcd61215e8081b20b652f325434c3b5",
  "images/math-lab.svg": "722ef081754a50da35fc0d4a7efb89e606a8c3d6212a18756588b345777b0880",
  "images/matrix.svg": "9a041e7d67a85506071f5a5c29f8537e7b6a33910dc0467645acc47f98a62799",
  "images/me/calculator.svg": "f730ee61f48c27368c2dee2652a2bafc010f1750cab670b7b2a4498b75373aa8",
  "images/me/headphones.svg": "1f34f6fceeec8e8e55f3473d1beef1830a1c11e382f7427e01dfd281f9b04117",
  "images/me/me.jpg": "1f1a289f8b0d97e1dd9001b4397cc79e8ac81b5f1a9eb438045581a8ba525465",
  "images/me/me.webp": "a064fdb1e438b2ae621b0a05a2c72c0e857ebd728615a0b71be43dae7e7229d7",
  "images/me/notebook.svg": "4ab50c434fde04c863f0970e8966c37ba5de8893206a7c497d328c3dbde2b300",
  "images/me/phone.svg": "d154a83c20301d5279529f55a2de3c421117a4c0d200d97517f1861d30f9de7d",
  "images/me/polaroid.svg": "6f6edae2f13660cdb1b65f6c0c773c06cd49ff4968b81bbf182e4199b3c6f0f6",
  "images/plotter.svg": "d958b3f2687f133792f8e34521b93409451e4db35c0c0b2f4112444cd725c0ea",
  "images/real-analysis-bg.png": "1ec47ef9ff9d80172e58e6b2b6b27c7015da4ed8f254d7f01512b637f7135e8f",
  "images/real-analysis-bg.webp": "afbce7a8506565a114fdc2bf0f295416cb26c5f769c6d4dd71e8ae4ac79be011",
  "images/regex.svg": "bb098d04b99023c84a91a9e5f1141f0e7991ac10cabeed546e7ad5afb104e0ed",
  "images/scanner.svg": "c73d886fca689710c947f93796a29d3a7b6138deeb24427bebed0dcb16492371",
  "images/sorting.svg": "d9a4dab21a63cd6c1a86730fc86433d9217444f9a26a7abf323aa8beaaf1f30d",
  "images/stickers/cd.svg": "00a5d26c70fec7c8be7b3e26f31c2d9f8e2e11352de35e838ba3c1cefaf31a41",
  "images/stickers/floppy.svg": "a166a9863dcdec9c64f69e9c921b071ed381ef676d0278a14448a2a038b4fa55",
  "images/stickers/new-burst.svg": "c27575194056cac17b87c8c7df22ad4b27ab3132d7d9f64efa4b4680fabd30b8",
  "images/stickers/sparkle.svg": "759fbd90a073a431554b6ca09f0e614e4400108d39d4a9741f9791fc5276f3cf",
  "images/stickers/under-construction-still.svg": "8346498f51392f4a8b27fcb2c3d511aa9333cae612610e2ce2cb9560ac33a5ed",
  "images/stickers/under-construction.svg": "7dcee474e4da0979b4e456a1ff5a8d39ced3d930f46af6d831b58c0f95336297",
  "images/structures.svg": "2a684afef2a9669c477525cdd3bf2c0179cdc57f073c45c9e67546151988155b",
  "index.html": "c771d9249eae6dab66a437360093f778e6621b1f8d77ff678da6699f8851d1be",
  "js/app-layout.js": "752c30a0b56f327e09eb389f23a3629c842e373be15f60089c49c50087716169",
  "js/arcade/adventure-view.js": "c202edc639a5a61e0dd53e311d785d48e8059a74512f9b61967d4d74cf9547f8",
  "js/arcade/adventures.js": "ac6a786577fa06e5bf2fa6315982bb778d6019a8cdaaf8a52cd210f077dfd056",
  "js/arcade/challenges.js": "3b03f8de9cdcee12dc64422b032d2e450d5e8627562fd42061aa16d10b1a202d",
  "js/arcade/draw-view.js": "a39a9f68769ef576720a6e7be4404d719ae6016aff030e8761aa36e1176b6b86",
  "js/arcade/life.js": "9f2477c9f7c16eb21e483e2ce31828e886d0eebf8b2056969395ea6c4cf350b8",
  "js/arcade/orbit.js": "94f50b0e772c80c4fc65dac21f90a50cd03018a8f39929256a8af00f73c8fe56",
  "js/arcade/puzzle-view.js": "4212bfcc3a5b4fd6845cf1381f4745d70683c004240da896dd177983111cea83",
  "js/arcade/saves.js": "d410322f7739a1a2a7be3b8735a2151bdb309e4ca9889426d79207e2dd7d5b75",
  "js/arcade/secrets.js": "098efd2709fccb6a2a1429c41c6f976a672abe1c9d041dd7cb5f2f002b581310",
  "js/arcade/shell.js": "9090ec62bdbc0720ee5344d6c88d9b87185a0ac82fe1a9b4015cfbb424b315a8",
  "js/arcade/simulation-view.js": "93219b5e638600300cb524694398a3d329a343b5a0b13d6db18ec82822d7a02a",
  "js/arcade/sprites.js": "59722d5a67519c27edd9f98e6f699d2884642a8730cb8a772a746a3eb4f6c7a1",
  "js/assistant-actions.js": "658a97dc7c1580c4067fd89788bbe78b468ee6bf1021cc4ad92d399b931ca72a",
  "js/assistant-core.js": "a568b52d9433b5b49dfa29865aa030ba310e418ed123f5e705339a128ef1d059",
  "js/assistant-graphs.js": "22a554cdf7b901ae58e966723113e62212e6b9d49d7259d3427775a264bc5145",
  "js/assistant-tutor.js": "b410ce79d5738947d2aea297feedfc27e6670d4093f9d312f3c24d27fc733ea9",
  "js/assistant-ui.js": "6d036bf61f2668565d2be4a4689a707c0708fcfb1601fdfa8d6ce7a7f5d0a369",
  "js/bigo.js": "6de24c335e28e1f24b5f1a14969e6a06e786ec6dc3ce10fbd4f0364a11236fa3",
  "js/chart2d.js": "371a8cb1aaab70574a9e6f603fb6f4b6fbac330ef4c2fd0a17574ea32f6b0234",
  "js/command-palette.js": "2929d906991723294caabe535c31d2c6ef5b9ff2509516ee58f81622f4be790b",
  "js/controls.js": "280591ffcfb06da2e94201282e5df35abee6a175c44aa82951647a6bf01a31b8",
  "js/cs-documents.js": "bb881839a8f5c43947ebbe2e464c2d9ca1a26f97bd71b3ef2c4d4f0f580f87a8",
  "js/cs-lib.js": "1b5defcda04cd792da6ba7a3cbea147738ace8e121a06b889fb0390897c07859",
  "js/desktop.js": "ae99e44232125af059d5768318c198d44814cfbb622edb55d6fd22243e500ae3",
  "js/dom.js": "c92b298021c9140c19f9569b4f495523b4bf60a8f8da11eee2b04acc9470add7",
  "js/drive-import.js": "513f2ab67479354730bdb8c531945cb2f50cb95ec8a7f99e98cfea214df06bb3",
  "js/drive-preview.js": "48fa7fbce7a3938e4c3f959f9c86870f333df04845ba9459b631899f7b220b88",
  "js/drive-search.js": "674a4e275f784c4021942c946b13228a3396e0d874d4d8b12c2b32bcc130a6ac",
  "js/drive-store.js": "aef84569328c6befa5df90029f5d0618fc342bcb5ca1f6330d06bf721780351d",
  "js/drive-sync.js": "e77e0b584b27842fd64909f86c3b85d042bc3a024d6f9479e4348dd083008c50",
  "js/drive-ui.js": "dfae32d418e2574d59bfd6d3095c8932592b18afde38db11fd9bc02a58a1b191",
  "js/embedded.js": "580698f6c01b513bf10d8ecae462dcb767ce1fb6fb586a4e01c497e6f95554e5",
  "js/events.js": "807d3d81fe4188244f4819282ea54a5b2c6d5c32c25577eb4877c36185f3a437",
  "js/experiment-editor.js": "b38bedcd86056397749b8a59aeca347499c7e9dad6d2564e436705cc18415f57",
  "js/experiment-records.js": "49c6dc788fdf54b6a9e865a053d9cb1541234f5c5a841e772d1466e8c687e200",
  "js/experiment-recovery.js": "0cd0e61b5a88a4c8aaca85057a93548572c2d30747237ec1c9ebac3697895969",
  "js/experiment-report-ui.js": "4a894425cda409628858902d4d95981a7916f57dfd358df6c5e8903133c48e29",
  "js/experiment-report.js": "76e480f466388b27869b88896718b661f1264153d9bd5a85988a26e449cdcefc",
  "js/experiment-sync.js": "d5b30bd097487d0e858ec0ea20c6327acd2816dd7e88dbbabed242c9c42238a5",
  "js/experiments.js": "0c1cf52606611a5aed2aecb91e80b472001271db27a1da4df8de1e99cd6db5f1",
  "js/expr2d.js": "65b0601f3e0685fe735106b051e0946291235188cf7bd9282efccfdeb7e79d02",
  "js/files.js": "b85754ec51fa6bfb1e687e35e271f4ceff7b526e66a2f6af35aebe72cf10ef85",
  "js/forum.js": "890fa6a03a9a978b58cbfe0c02fbaa6bf032d1bef2a41b6159fe6fa08542cb91",
  "js/friends-page.js": "f6713e6f5de8ac6ef9af412a79398b95f833f19305c1b5b8e9376a03375ce1f3",
  "js/friends.js": "e552d7b9bf4d42f41314d8ee7d2d2dc5cf416bcd0292e3bd0c3296331b3f7f35",
  "js/graphs.js": "2b27752f32406300186d6e1ebd56ec4d0e0abf85e3f4a00b4f8d10822aa4a94b",
  "js/journal.js": "3d265df68e5d3b4e9adf0f16be679b472bf54a4d7944fd4ccbe18024595f8313",
  "js/labs/cs.js": "a787ce0641c1b4f30e1cab3b07f89b02825eb492ae404a245550755cb993d3cb",
  "js/labs/ids.js": "105b940b482292e53437aa474756356327cec61a3bab53e4a5fcdfbbc5b3ac75",
  "js/labs/math.js": "00f38d388e79b1027940e31a229c7c62cc326796b76fb92887fb3978b973ef64",
  "js/labs/playback.js": "572429a8f1a431eb6d318e2396cc8be4405aaa7aa19577ae7e98244d7bcd8f31",
  "js/labs/render.js": "1796e732fe7e2be2999168da4f1aec087357e4af2342e6a68824f523895f65a0",
  "js/labs/ui.js": "698e135222b03a710b0e2125828dc8d3a3ea9d4f1379743d15ba4a18e9c2e098",
  "js/labs/worker.js": "5077da9699384184693340f9c283ec7f16eb2c8decd3dbac869f968726304ba7",
  "js/latex.js": "6f054e758663c0a40b77abc5c027866921d278501a04f716ad217d693b4e43fd",
  "js/math-documents.js": "42f6f33481de9f68a30b4a3645587d53598d74a4b96746f707290c27b06483a9",
  "js/matrix.js": "81764f7958c6dc62c31b3ae752e5356b73a3f03f61aadee1b72990f307e93154",
  "js/media/gallery.js": "0d2d706786d74ca1d04a1781fa434660caf497ca10b53b143a438aee93e3cfbe",
  "js/media/library.js": "749b86e7949a11380ee95f7a4b345619878c737a832d5db50cd6aafa3b7b9e17",
  "js/media/music.js": "14d9a17d559f3276f461f393273e6cebb424c9cf213e3ee7abef2146d078a61b",
  "js/media/shell.js": "8fcb76bc6ce12e6e806169ea4500fd903e31446b738bdce63b4ae09623683e09",
  "js/media/soundtrack.js": "977ebce9fd48e826ec3c183a2e2365927c3c3729b27680facdf85cf24abde61b",
  "js/media/tv.js": "359d357b5ad404b7a28feb9925e55999034ad3967dacc2ed803327bcdf23c4dc",
  "js/named-layouts.js": "ca6d320e304c8c41f2aa5d8d9c1605b212500afb5f99abcc42d2227d46d2444d",
  "js/offline.js": "829f1347cda57bcc97bbd763c6354c97029f577cba295615595b7579581d570c",
  "js/online-client.js": "2a13f794b1993452a9443994a697a9c9dc7d2f4000008e2abb69453471131143",
  "js/online-sharing.js": "0612ff03f7e6520a561c23656cc066b9126763cd33640baf8d38f4d01f2c5f97",
  "js/online-ui.js": "fb1ce46b48d9362c62d389c271103b62eba75662401d8af3c20bf42d959667d4",
  "js/plotter.js": "9ae0fc00e97cae2d81ccb93fbfc9d6833a9324c8e93aed1cc8f4efcea8bdfaee",
  "js/records.js": "061723b5b21d07769e4c3029d427b6ba7fcd45ce7a428a4ee5fefa268bdf46d8",
  "js/regex-worker.js": "ab1674931b38135643268bac55fde5a41f85973ad23344abc0fcfdee5da5a1e0",
  "js/regex.js": "a64e574e5e89c802c3dbf98e9161ceefad61b6b40fd06292af34cb4bde305033",
  "js/scanner.js": "5531e84e36cdfe41f99730c2ac7d38e33ead7f0c746ffee8aacb883dbc754e86",
  "js/script.js": "f937090d8f638df4f9c38e84e236312a2366cb0ad5703d9bef4875f60352a138",
  "js/service-catalog.js": "28dcbc79e3acb0b64596cdb0713c8415c3f0409311684100b148c15d965f8974",
  "js/service-windows.js": "5b7dd49a5025150920445e3456857a5a58162c9195336501c32b54b388cc8f90",
  "js/services.js": "2246fc4c790d050db0a522ac36c150bda83a8d910ac1eeb1623688b4883cd20c",
  "js/session.js": "7f320dbf4a3dd933893d130630c65c1213ef3e0ff331520b6754f21c10b4df43",
  "js/social-lib.js": "e3e1107b3cf585a4f706ac1ad25aca2d1ed9f4bd830011511972a973e5437a78",
  "js/sorting.js": "74993d2db042576de8507c8bd1c92277a1605ac414aba0b9ef1c09b81d8140a1",
  "js/stickers.js": "e47a2d580d9a42329a9686569c49f33b0bcaec5588a194f06191b8d3c58bf37d",
  "js/storage.js": "7711192514dfe28df522877ae929831cd8c0ea8d342a73b3bb93348c38efd2ee",
  "js/structures.js": "49384aa05b693e8f7192514025d6450141b44bf58115f4f0d3984f3fd6d01b54",
  "js/study-coach.js": "8a0303f3118ea1e631265d5e85e05854508358a98eaaddb92440d0b8bdef5e2c",
  "js/study-history.js": "8f6a1c1e929cf68078f95041c4600b793fb45da38af1ec09680315023939cfb4",
  "js/study-plan.js": "840ff1f512872349df7b298f84e8b4987cf15dff8dc5f66f8b23f2bd7d0b7099",
  "js/tools.js": "84003d3c6bc30a46a4afde7ac5eacb59f479e8e5c8d39bbabb7183ce0ff61bb4",
  "js/universe-expedition.js": "455473dfd1f5d46768fdfa8ad0681face0867585f785d75c7e4824c20adb6451",
  "js/universe-model.js": "01a84a2972d3cb6862093ad23e8f48309a415db580f76c5547d547fa0e75eee0",
  "js/universe-navigation.js": "fc5fd1723f750a961b9e9466a4aadf63e0e86464d61e4af196a105b95e83575e",
  "js/universe-renderer.js": "28264e82f91d9117ea6cbc6ffa49cbd9c37fa830a4c51830379ba2a57a75f0a6",
  "js/universe-scene.js": "4a9676aa0cf6a49635ccf656c55e6626ca618a7f580fe8f9d330c2d157c59116",
  "js/universe.js": "cd33f407c5983357464ce7c9ea4d4ec44ca9bb597894493d06c7c21814712947",
  "js/utils.js": "11ef71c88f18906c11572729fe24943429a11e9b9026af6f7744e878bf58805a",
  "js/vendor-loader.js": "c5c33bd34eb13ddaf622e7a6013408b972ac8727150895e8e88f1294d18e0747",
  "js/widgets-launcher.js": "53d49aa99dd3f0876dafe053cb4875e3657c71118b89a487da0d38cedcf5be55",
  "js/widgets.js": "0999abe9de3a4ae254b624ed2aaea0929e803e31aa35bc5b427d414e292a43db",
  "js/workspace-bar.js": "43bf77ca28d105173c0d9fdc6f560fdd1348a03ca18208668734b1566a140fc7",
  "math/lab.html": "cc178934fced12023eea102722e3753d79525a749b7d11f1f203c1dc55c56be6",
  "math/latex.html": "5a71e799356fbbefdcf8af74b0261237d84889dd34a9eaddbdd1942ed11ae8ba",
  "math/matrix.html": "2c912568c08156601373944ce00e2fbc19e890a6cd5f128c2ccc8bce5b4c7cf4",
  "math/plotter.html": "64246a573cb19537750651de00ffe6aee415af6725bb3e1fd60c6909d579ab70",
  "math/scanner.html": "4379ff48b47f6ee3868ef490127285f3972527a681c48af58fa47358356bb298",
  "me.html": "413e17ef3670243b18e2128d53b940a9b4e9d2ecb8ae7c2cbd4e6f978fd18fd7",
  "media.html": "127a02793f830bf5a851511a88620ca4e34dc542138d50a970b11998b634a40d",
  "social/events.html": "05d37dd6629a9e0935e29a5d3d89b7deafe055364f80ff98129a78557a5cb0ba",
  "social/forum.html": "51231699272da9f48c0ac1414383266e1b7eaa7278cd8f7c4b1c5dacf3284119",
  "social/friends.html": "03d5e8ae1f6757413520c3e1f5a6791e01f62f583c858a660c67eef7dd91d284",
  "social/index.html": "6c1080caf4528f24cd8df70804acf3b60e64e4dfb4f94b85a33a8285c910e11d",
  "social/journal.html": "5d99ed8ac0e52406ab9d19b46593cbc975d11ec663816087ecf051dddaa55327",
  "social/online.html": "525b62de43161ced60425d0de75ff8999764705680dfc3ae7a5793f2e2e4a297",
  "tools.html": "acdbca217814132a8a27c2b51c76547950de3827ed3e56c53d549dc2298df92c",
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
