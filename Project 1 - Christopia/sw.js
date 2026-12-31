// Christopia offline Service Worker (A10).
// Scoped to the project subpath (`./`); never intercepts sibling paths, external pages,
// personal data endpoints, or unbundled external OCR downloads.

const CACHE_PREFIX = "christopia-offline-";

// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-001bb879592d";
const PRECACHE_HASHES = {
  "apps/arcade/arcade-adventure.css": "73f23e18cce33944104c626e2c392796f3a3bfd183ae6f9b10ba5c901eafa874",
  "apps/arcade/arcade-draw.css": "4206b3a73d387e88ec03181197a8c68215770604ba2060dc6ef47ab9b47f7e27",
  "apps/arcade/arcade-puzzle.css": "491c7d8d3e130a54a5dc5c5de53be47939e279aa43e297e0fb58a3fa24ad5f08",
  "apps/arcade/arcade-simulation.css": "3c07967ec2ca4ef5b1a0bdc800834a247494d1a2b663be9a9b9341d3274d015c",
  "apps/assistant/assistant-actions.css": "6130e77b2c60e8f8484d0a71e795090c84c4ef3c6c4edcaf3b84e59706191616",
  "apps/assistant/study-plan.css": "322479522b4734972b732a316b6ef98f83970ff81474a74a0ea378690d40bc67",
  "apps/computer-science/cs-lib.js": "1b5defcda04cd792da6ba7a3cbea147738ace8e121a06b889fb0390897c07859",
  "apps/computer-science/regex-worker.js": "ab1674931b38135643268bac55fde5a41f85973ad23344abc0fcfdee5da5a1e0",
  "apps/desktop/controls.css": "bc98a4e7d40eae39a6a179b23fecabbb4afcd3414f743f59fd3d8b05405f05ec",
  "apps/desktop/files.css": "1bab5defc5703b2f32cf34ae21cb70968ae1978459a97fc9809421c4c5b477a4",
  "apps/drive/drive-preview.css": "a8bb140fa284f405c01d038dafabd37534e6d06412b47de1501dbb4959ce3863",
  "apps/drive/drive.css": "4ac5009d904088eaea098ac825a99ed2480b0a55635ec798a880f8e8c3b343bd",
  "apps/experiments/experiment-editor.css": "4f33503c5fd2e2d3d060c7bc6ec34afff6ba9ef51802d6eff1cbe2126bac5496",
  "apps/experiments/experiment-report.css": "a5cbe1a8207c8921bb316121f7cf1940cecc3df5357ba4a07d590c48bd467b0f",
  "apps/experiments/experiments.css": "a71a499cb790c050af40a13fab4096444f71b50960d8c9b00100a8dc77e25aec",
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
  "apps/labs/seed.js": "5a0bb545e8c582757ddbe3320e3bfd53eb7b9f5f1c097b882e6e14aa06a6c784",
  "apps/labs/worker.js": "cdcad9e3dc23e45ddf4da9700a91f35139e0c4e7557f5718ef8550caf1437d19",
  "apps/media/media-gallery.css": "d6a7c92b85ac0b26d29110740ca18ee04ee33b0ac76d71e9614aeb79e736a4e8",
  "apps/media/media-tv.css": "bfc5bc12b8650b545efad2ae2850dc89cee6538967de5948b075ebe5eb346190",
  "apps/social/online-sharing.css": "1eed929e5aac804a7302f1f6c372245eba2e0f01654e3bb4711de42243fe2aae",
  "apps/universe/universe-expedition.css": "70bd7bef478877cf4674945870be9f5a4b854bf7883c585f027c0068f43a89f4",
  "apps/universe/universe-scene.css": "b50632df8a721dd0423aa7eb205de9c988464bd829ac79f01d7359c08f652aca",
  "apps/universe/universe.css": "8f641eeadf01518ef59a7dc3683bfe91ca1c66e766f5f0592bee343a7dd88769",
  "arcade.html": "ea91ed5de46d0397df022f571995d79df0a344868ffba0d7a80b170450a9b7f1",
  "assets/fonts/digit-lo-fi.woff2": "6431dd32f380449aa3195aabab104ab1a5b15e7ecd660c38e414aa764ef0ba0b",
  "assets/fonts/minecraft.woff2": "6d8e266b0e7321f82d3379992909f38514fa7a92df848b764a8e3c15347c45b5",
  "assets/fonts/rocketpop.woff2": "27909e617d415ceaba700297014ffe8e83e413763710409f9f7d325fc775fbb1",
  "assets/fonts/rocketpopital.woff2": "21bae4a15866f17bd62b5c2703707ddb9e422c8168594fef76b20f2a37ba467e",
  "assets/images/assistant-mascot.svg": "958b7d59babb5d486b5321d26cc3db2273471aee0ce6fe14be9b144915a9af3b",
  "assets/images/bigo.svg": "c2863b6cf2a8e25dab09782664ebb99a0772f29dcb523851b43879e31ea0d23d",
  "assets/images/cs-lab.svg": "0eb3c7d1ecd10dc2c52d15155810e2d20fba810be782a89fa93a09e8666279df",
  "assets/images/events.svg": "c6d040e3dc164d619e799171fb720a722c263eb6897e743143651877bb4f7b79",
  "assets/images/forum.svg": "f8c749136e94584e29dc0833f8e4b4a28d010d20f21390f8661485f24049045c",
  "assets/images/friends.svg": "d052d22c21f38564a115b2721190345486f557eeab77a837118c4b57453355f7",
  "assets/images/graphs.svg": "6d87cf41543d3481d33aeef407f4486fffdafc1529ec2123d3162ec10b406c93",
  "assets/images/hero.webp": "94160242e2b6c545f301fed8a69a735f6c01268bb4a6e8a7afe52a025325c87b",
  "assets/images/icons/bigo.svg": "c3b4127d763f7b2a307742c016eb0c2530b9fde3d662f6b0e4a65d5ca7fec85a",
  "assets/images/icons/cs-lab.svg": "8f1610176506b4ceaece520e488443feca8b28fbd3f19a4d74a1fdde3836b3e7",
  "assets/images/icons/folder.svg": "199f5d6437ab94edadc47507c07f6d83e4bb15fe986e29e76c5cd5032760498f",
  "assets/images/icons/graphs.svg": "8b8dcacd60b7d7f7387c77a93201e7af9426efa82d468d761aa4614b7056445c",
  "assets/images/icons/latex.svg": "9129c7d38ad1d684a6b44e8870e3b2076f06f2b1c3c1ef6641f14e751bcee001",
  "assets/images/icons/math-lab.svg": "ac0cab351b3495afcdc6b77908d3257f5940d5a9cfd702b97efba4160a848d4d",
  "assets/images/icons/matrix.svg": "f5dfbfd7ba3db2fa3723e8d1e2d7c9e13dddfad4d0213a2440dbe29a1b65f796",
  "assets/images/icons/plotter.svg": "073ab33e6642a8c25df318ac617d5b6b286d0183307ceace882c7cc8f82bb6a7",
  "assets/images/icons/regex.svg": "5f5d00d6d95a27d778da5b4c1f9b7465cedf327be34bbde31b7870b3e37eb37e",
  "assets/images/icons/scanner.svg": "32694535af149c0f73d92a354bd3d98c609659f6d4a2b4330716b5e4d3fa1d93",
  "assets/images/icons/sorting.svg": "5b215b4cb62e6c1d24c89d0687d143dffb2dfb1b5535fa0c6c4bdab4c47d89ab",
  "assets/images/icons/structures.svg": "cc08505e1bf7f064d22519c4dfa572a21394ae44c4893eb0d901415753a61e9a",
  "assets/images/journal.svg": "527052d6dbe74e97bc6b046113f23891438be1d192951ab0f0f4c88e13b06049",
  "assets/images/latex.svg": "bf727a9a27b79a614b38b1c271c97a1dc547a5c338cba33b5889d4e3b0fcd5ab",
  "assets/images/math-lab.svg": "68b57b74be968ada3110c3d520bbd1d3534b2e5f960b8533073a3380b60adbf6",
  "assets/images/matrix.svg": "9214686d518d1091c5afba936b7c24962a158d2e912197a546c029a32ac5979c",
  "assets/images/me/calculator.svg": "f4cc3d713f8579ae32fa95effbdb58ea97e4363dc6b14d495ef6a7bd79d07bd1",
  "assets/images/me/headphones.svg": "ee3fb2753708f58acaab30c8aa9a4c10bf53593e8989eabc13f6bfc9dd440248",
  "assets/images/me/me.webp": "0f39a1183349d028ba91e8c2d54654a44ff3ba37451043880fd3354318180350",
  "assets/images/me/notebook.svg": "9d9a19649825044ede197a096e718052aaea95200531364034b0d234afc974ee",
  "assets/images/me/phone.svg": "5491080a115798ceff47d14c17cebd12142848806cb05fca88ecfa2a04e92285",
  "assets/images/me/polaroid.svg": "a066739ec0f0b75bc20d0a09472fa6f8ae706cba8e3ff7b79d05f7d2d85cbb34",
  "assets/images/plotter.svg": "8bbd8546d131e02784f4939d8c974367ec813ce7f683eb49aae4e587a9c05b00",
  "assets/images/real-analysis-bg.webp": "afbce7a8506565a114fdc2bf0f295416cb26c5f769c6d4dd71e8ae4ac79be011",
  "assets/images/regex.svg": "4946c6fcc4a3a322c78f98f55e2d31e76ed7c34e0b430362f52d1510e20d0a4d",
  "assets/images/scanner.svg": "23f1153675f194bd72a176e692950c54401ba764c93bcbbb536a330beb29645b",
  "assets/images/sorting.svg": "c0544d740e83e15bfcba40912985305d9ec736abcc5f10e4e39a7a474cf45dd5",
  "assets/images/stickers/cd.svg": "4ffaf6cf3bba381e054493cceb498f2c79454045fbe6649d5a834d044eafbb2e",
  "assets/images/stickers/floppy.svg": "4a7c4abd87c5af56cf3fabc4c2f1585450ca12b4c7084e6cad5b4ed0b3b7f75d",
  "assets/images/stickers/sparkle.svg": "a9c1eea68697fc059d100c9367179eaaa810fd6c6da74d4e1316f3ce1a645deb",
  "assets/images/structures.svg": "17f59d732d40b837e301e7d90d2919919a901e17373b50e062d8d1bc7c14760a",
  "assistant.html": "0085fac11042b51d4e1580d0f86c86aa885f99d8d7ee37bfa1f742e2e71456b7",
  "bundles/chunks/arcade-adventure-view.js": "03fbe728e62f0518c244aa8afef98da4b1e225641ad9b29dc64533f6f84ad8ba",
  "bundles/chunks/arcade-draw-view.js": "67623da28b39a82db738b3c660135001f501da859bf143f19ea96a602c1c6dec",
  "bundles/chunks/arcade-puzzle-view.js": "c813983fdeb772558bc37fb723dab959c9071e8ebc3b963423d11d70bebc6be0",
  "bundles/chunks/arcade-simulation-view.js": "cf4338ba23dd8dd10cc0981a72257f2b9e1106f421ead970c17a5a278719e062",
  "bundles/chunks/assistant-actions.js": "55321ddfda75db80747323255f26ada9b0307ed0fab3b4bd27c2788a6c3542a4",
  "bundles/chunks/cs-documents.js": "f9a21990472f28fbc4e7033b6733a985f4357fea6c166b36d377849b49de6d17",
  "bundles/chunks/desktop-command-palette.js": "b100f9f25784c445c797fc9ffb20ea712bb2457dbd0d2cdabc8ec3d9a3a9faee",
  "bundles/chunks/desktop-named-layouts.js": "56c4a7c710c19dbe0ce5b2088e5b707ab1114e784f971fb73e8f5aff46eb8a1f",
  "bundles/chunks/desktop-widgets.js": "71ef9d5aa195597a49f4602538afe6cdf8e4d178d8d4e08186f5f9fc20bf6891",
  "bundles/chunks/drive-preview.js": "80147d671701d50971fdf4f0968e3c238b4e3d6048eafe266066f50e738dcd4e",
  "bundles/chunks/drive-store.js": "2722c77108af979184bfb0484675ec283287183a4b1379a0a3700e20f7cb2192",
  "bundles/chunks/drive-sync.js": "14f1e27c5d58f08ebc1a95c4f99e11b26f89b8459c4921479e5eea4c322a8269",
  "bundles/chunks/drive-ui.js": "095bca4e148d81b42e21bf9a51b221b48981b9b8585d5264a797f4fdff32fbf1",
  "bundles/chunks/experiments.js": "d7b866372169b236b374156c37f68d7d0049a5807b2e78a6dab29f552450e245",
  "bundles/chunks/labs-cs-catalog.js": "5a075c176ac85196d087446a1d97d00fbe5eb11ac96790d3ebb622a50424c1c4",
  "bundles/chunks/labs-math-catalog.js": "8a8213b53899749e004e6c714570b94b4f9150691b8247d91899c14b748a1e0a",
  "bundles/chunks/math-documents.js": "6eba69ecd781cd198c78c9c3220464218d10902c3d7f4122bbdd41ac72d8ed1b",
  "bundles/chunks/media-gallery.js": "58092960f1e66ba556fb601a11931c63a7698f6b2fae908a1518206e30aec7c7",
  "bundles/chunks/media-music.js": "aa1d7415aa4fd73cff5868abfc5e083b2e432c85169a6690623f52acb7dffefa",
  "bundles/chunks/media-tv.js": "acc5fb9a5d2a17ea768daa9af8a48102a7afa003377bb8efb2b8e0ac0ab249f4",
  "bundles/chunks/offline.js": "b0c7a298cc321c13f9f5a7c6ae22a0395b61aedcefc90e6cede11b24c366ae8f",
  "bundles/chunks/online-sharing.js": "f66c2ef0fb70506a7b8593b05fd855277ce329e0283dcdc13013f396e5cba4e8",
  "bundles/chunks/records.js": "240d59b8f417844950200f268eebe6050e4f4c035e497f397dfaa3eb0553ef01",
  "bundles/chunks/services.js": "5481002ab036125d1dea30e63218d0a43101ba2b65ba17e99206fb37dcaa53f3",
  "bundles/chunks/stickers.js": "e98d9d0122702a1aa24115c070a421199dd9bb38b9839b393a15a76eb3a775d2",
  "bundles/chunks/study-coach.js": "754cbc3b5c6accaf4ea5b8f82b5a9202156d0e06043ea34da33ff6e9394ed5cc",
  "bundles/chunks/study-plan.js": "d6d18e79cb1ab0882142f6d544b7198afe3d2e32bd94e39629c63623b8d94573",
  "bundles/chunks/universe-expedition.js": "8423c53a603c38be62fde4a0fec0a9561e6aa8fdc4c58a0b0ac1940937b372a9",
  "bundles/chunks/universe-scene.js": "4f4e3e1eb3fb87383cb573a48172869d1832a1d1880e12ec7458607b789893a7",
  "bundles/chunks/universe.js": "5de462df524ce0cdbcbc8bd0f23afcdb9925de332fa80f8717267534074aa2dc",
  "bundles/pages/arcade.js": "23a50323f63cb67e674f62ce4931c0268b027be9251ce33ff10f1da8697b3ec8",
  "bundles/pages/assistant.js": "4a9e89956a5d6424a96f7237abd69e30da6a0c88ec569294a0ed0eb4dc9daccf",
  "bundles/pages/cs-big-o.js": "92b02d6745b31b098b1f74a48fcbe8a47bb669a2e61ef8987b80ac8f1b3aab85",
  "bundles/pages/cs-data-structures.js": "146821b17a56e57e9abe6df11fe0e9a369ce231cee4ce3de7574b598c17bd6f8",
  "bundles/pages/cs-graphs.js": "0c438663e4dd97a35eb50487dd535f532d8b417a73c34522334f88e7d4befb9b",
  "bundles/pages/cs-lab.js": "57acadbc2b0ad080eabdb967a9d1880e7926a646febd04deedc63351dd40437c",
  "bundles/pages/cs-regex.js": "e462c1983cf976348bea86fd9f42645e24687b534af98afa4a18ec3b10fca266",
  "bundles/pages/cs-sorting.js": "07fcd0ece4a81dca541862545cf38b6f92eff981ca2b1bd44daf51dbb0a0bdfc",
  "bundles/pages/math-lab.js": "bb5ab75beaaf4187810c8d06a97e2e534731af76e14ecfafcb988bb01a1949b5",
  "bundles/pages/math-latex.js": "7cb8e269f6a44b1da9ad7f372febc8b3ffdbd6050ef2e169c1d11f28633f2915",
  "bundles/pages/math-matrix.js": "e246b5fad0a55beeec2d95ac82580b7cc0b1a716474ff6a78286bb46e164cceb",
  "bundles/pages/math-plotter.js": "d60db0752dfe8c14975dd0458039cd295e50f19b6ecd36849aa901a4cebacc6d",
  "bundles/pages/math-scanner.js": "7b8cf92c47569b00f400c50313cb114f58da302da62fb2f31358d5d657d6ccc3",
  "bundles/pages/media.js": "a357ecfa705fed79d8d390dcf4827abae3357de30c43de4a2e3868ce9159db6b",
  "bundles/pages/shell.js": "437a24f732151c2883a5720683c483e4b9cf3796c8b45c2ad9d1a6584430a3da",
  "bundles/pages/social-events.js": "daecee3fbeb95ce2b3d7e25b5b4e442819461efbed3777e3222d836e9f1f75a6",
  "bundles/pages/social-forum.js": "c873355c4c9a20546e9446857c89bf3eb3e7daf5dd1e142808b292b1f70824dc",
  "bundles/pages/social-friends.js": "ef6eb49356480c66f78588adab011e7cfdb9d0c8f97da83412a5ab4cd22bd51f",
  "bundles/pages/social-journal.js": "dbabdd3f1f7c67d5768b83582fd6ad7e165dd9f841f2948fb274092db74049d9",
  "bundles/pages/social-online.js": "aed58d9394e1929adc241e7c51767827ef29c202797c08ad672c0bd94b617fa4",
  "bundles/pages/tools.js": "2767f1efedc637c5dda406133189ca01133e17623dbae1c00f543d92172b2ae4",
  "bundles/styles/arcade.css": "ac808eae8405ded08dabbe11cfa7443e754e8cd2b11944b5e0ad19213002deee",
  "bundles/styles/assistant.css": "fec7d2f6aa385ac2fdf868f657e0cabfdb2256310f4d868d95ac1a45b1e65e5d",
  "bundles/styles/base.css": "8e24c1f598f24e1101b5fb2a3944df7045830b2cbb27c1d3208a5ad70627790f",
  "bundles/styles/cs-tools.css": "ad296b0527b00ed3b02cc7dcb9d0b3e5baf9203fee5bf6859bdf084fa39be162",
  "bundles/styles/embedded.css": "db08f2bafa1b20c3d0146f1552b5ac59cd1a56d907c2be38da0aeecc6de90aea",
  "bundles/styles/home.css": "1d411589052d663433e1f9e94625051b14e4152194841a11de2d605c9ff306e0",
  "bundles/styles/labs.css": "492543c439eb8b3e6fa5de92a80b723cc39ff9acb95a63a74127e8a4b65204b4",
  "bundles/styles/math-latex.css": "d3bf5465c23fbba371e83e32a85340a27d149ae5545d445364613d9eb432328a",
  "bundles/styles/me.css": "2ba19af31bc56d21c23ed70f20088d61c65abe0aadc113d145f0007b7a50aee3",
  "bundles/styles/media.css": "7861bd28acec03e843d48c9caf5ce333feb9c551bedc4bce338328cb673f867f",
  "bundles/styles/social-journal.css": "c40a6a70aa3139bd048fc276c51117c549d312a056a8041e3f170b8b86d102fd",
  "bundles/styles/social-online.css": "20a2e61a91daf1626e7449f4df8123aebc3c2d27dcfabe3f578c24ce15e65a53",
  "bundles/styles/social.css": "bd7b3d323c96efc904b51566dcf0c26e271decc92f9159b43252cd9cb1aa4cbf",
  "bundles/styles/tools.css": "39224166d44c7819db14899173740605355b16ca5d6a869d5d1c3f7561a3218e",
  "cs/big-o.html": "4fc1f89e964dde17fa93a8093f1ed5bb51dc60566866065e89183b2f20df3ecd",
  "cs/data-structures.html": "6c20bc2ad420ad08a67843051679587434930f638836b30f9b2057baafe70330",
  "cs/graphs.html": "ac66b620911c6e24799c65e0b986a867bdcb54ad933eae65aa1389676d68fa2d",
  "cs/lab.html": "5b5104d7196fa10b0eca838fb59f134725a20b13bbb5ba94c91265d9ecac67eb",
  "cs/regex.html": "56233ec1d8df58f50e1c89defc827b40a278edbb6c9e9b3526b8fc329f04a651",
  "cs/sorting.html": "15ce1954999e0afbad1c388d1730d364e051628ce917a0a1cd912ffa054e01df",
  "home.html": "e92a00ada659360db1bb964d8e4832b15b2178d2a7d4b8ab9d93a2a13c6252e0",
  "images/badges/any-browser.svg": "5d4493def2175b3d807fa0f1281b33811eeced8e7946a45e7c23e1b57f0ec71d",
  "images/badges/christopia.svg": "f8c8a05244292e3e19e45d245e551c2d45ab4269853e64034bece1acebeacc00",
  "images/badges/made-with-claude.svg": "c39660267344d6edacfd9b3182dfc8c101bf6e40a9aca50654543e3d7804a37b",
  "images/badges/math-inside.svg": "601421c924a368676f51eb8bab20511bb3e1ca7b2502c9c4a51cc71fb133620f",
  "index.html": "9b83e6850f99c3d984d4a7fa93cfcf42a3be9999b637e99c96fe8814d923921b",
  "math/lab.html": "ff8886cd2025af980e6c19841df4e70799e49e3698861434834366e6d8e28259",
  "math/latex.html": "1a29c3d540c76cc5056c9bf22aca9df92ac84ff59bafb9d7d453a2bc09fb2983",
  "math/matrix.html": "9af83ecad0d321e5fa441fae1748e622ff4b09f96ab9c07e5dd4cfa979049e9d",
  "math/plotter.html": "36073081db2495597ff669ef0dd9710db2cf21ec9be4f42c88bbd0efc918dabd",
  "math/scanner.html": "fd655169587e7bbdff0b0ebf79ee792463f4d644d262338c07ae23720b080b15",
  "me.html": "38eec3c20492ebed5319512efe6f65756627dfc898ce7d91bbed87e1863292b3",
  "media.html": "90194318d2fa9041b3729e0b46f2db3758af4bc57307d8a58d747c0309645679",
  "social/events.html": "eb524b2014706c4f9fc268e55d8e3eceac2c1836d7c075548ff4cdd1aab13ca8",
  "social/forum.html": "ff468973331b50e28141a94ecd2e7fc14f2e8a19fd716f8b62b791250fd82f34",
  "social/friends.html": "3ff140560802c82ece3fd2d5772f549a3d664563abbe010e457cd3276a3a1539",
  "social/index.html": "5f2eb583728e798c53d02826c8576eaef617f17d75358f8b0a7f2c697e8af577",
  "social/journal.html": "179f8b315997d2596bff4d1de21d4aa4698eff4ad4569ed826b717c5b8d8bd78",
  "social/online.html": "c14ae3f093aa18fe689411a3856aaf766b82c90dd23a2e2f49124bb187c16773",
  "tools.html": "4b635cd56a85920bbc422b755a1ba46005010ddaf683627a794582ed9532e571",
  "vendor/98.css/ms_sans_serif.woff2": "11b5a68acb6b967d1faa5a3f58432028e9c9cada37c8778d9dcc7415dca73a32",
  "vendor/98.css/ms_sans_serif_bold.woff2": "5f3fbc5790b315fc158b749078e7fd1d74e1f9b463f6b7266c1908cb82a450ae",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-greek.woff2": "3f47dd2e36959a68ec9267d41595f3206f13353ff7d74a8b3f587f5e0a05e5bd",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin-ext.woff2": "a434c3f56ed9d818b5f2c537f56b3e74404c3129f72758c321e38531647e8802",
  "vendor/fonts/m-plus-rounded-1c/mplus-400-latin.woff2": "2071edce3675ed9c2e79563a08c3f399a290c4c439a4f2ae6f330283e0bf9fba",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-greek.woff2": "acb58f85c9a06413a794566eaabd27a8946c4b4e3c642898d26e50f873a5d543",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin-ext.woff2": "5860a2baf383367298534e2444b21a27f30c7ac31fbc01ed4689d81e711e3ba4",
  "vendor/fonts/m-plus-rounded-1c/mplus-700-latin.woff2": "5bc9f941391ac451c8857ea5ec138b29d64ab144c24c7504f92285f2581fc6a3",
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
const PRECACHE_ASSETS = Object.keys(PRECACHE_HASHES);
// END GENERATED MANIFEST

const CDN_ALIASES = {
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif.woff2": {
    vendorPath: "vendor/98.css/ms_sans_serif.woff2",
    contentType: "font/woff2",
  },
  "https://unpkg.com/98.css@0.1.21/dist/ms_sans_serif_bold.woff2": {
    vendorPath: "vendor/98.css/ms_sans_serif_bold.woff2",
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
