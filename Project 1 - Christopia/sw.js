// Christopia offline Service Worker (A10).
// Scoped to the project subpath (`./`); never intercepts sibling paths, external pages,
// personal data endpoints, or unbundled external OCR downloads.

const CACHE_PREFIX = "christopia-offline-";

// BEGIN GENERATED MANIFEST (run: node scripts/generate-offline-manifest.mjs)
const CACHE_VERSION = "christopia-offline-c3abb8c7dd30";
const PRECACHE_HASHES = {
  "apps/arcade/arcade-adventure.css": "73f23e18cce33944104c626e2c392796f3a3bfd183ae6f9b10ba5c901eafa874",
  "apps/arcade/arcade-draw.css": "4206b3a73d387e88ec03181197a8c68215770604ba2060dc6ef47ab9b47f7e27",
  "apps/arcade/arcade-puzzle.css": "491c7d8d3e130a54a5dc5c5de53be47939e279aa43e297e0fb58a3fa24ad5f08",
  "apps/arcade/arcade-simulation.css": "3c07967ec2ca4ef5b1a0bdc800834a247494d1a2b663be9a9b9341d3274d015c",
  "apps/assistant/assistant-actions.css": "6130e77b2c60e8f8484d0a71e795090c84c4ef3c6c4edcaf3b84e59706191616",
  "apps/assistant/study-plan.css": "322479522b4734972b732a316b6ef98f83970ff81474a74a0ea378690d40bc67",
  "apps/computer-science/cs-lib.js": "1b5defcda04cd792da6ba7a3cbea147738ace8e121a06b889fb0390897c07859",
  "apps/computer-science/regex-worker.js": "ab1674931b38135643268bac55fde5a41f85973ad23344abc0fcfdee5da5a1e0",
  "apps/desktop/controls.css": "1c422cae26cf3f88f8c6504b8d780ce921ae1a50b1a21d0e4e7bb5bb0aa46f11",
  "apps/desktop/files.css": "1bab5defc5703b2f32cf34ae21cb70968ae1978459a97fc9809421c4c5b477a4",
  "apps/drive/drive-preview.css": "a8bb140fa284f405c01d038dafabd37534e6d06412b47de1501dbb4959ce3863",
  "apps/drive/drive.css": "8fb2a930d653db3c121580e7cd852467aef180034c3df505c53b4af4df4978a8",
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
  "arcade.html": "56ad1c3b8c2b45fb3bcfa916335347fab070cbbe14cda257368ed62b5d9cde20",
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
  "assistant.html": "48bf6ffff4214acadda32165ac56812c5803fad5fb684697367ec0b2f4c68e9d",
  "bundles/chunks/arcade-adventure-view.js": "03fbe728e62f0518c244aa8afef98da4b1e225641ad9b29dc64533f6f84ad8ba",
  "bundles/chunks/arcade-draw-view.js": "2faa3b371fd64524ab9ce86873985bcf6a9bd2135d7ab9b14e563e02f6c1062e",
  "bundles/chunks/arcade-puzzle-view.js": "b8706ec2a9098dc3a07b75a0ce1bd799f06139b4f2b8dfb20b3315e1d01ae5c3",
  "bundles/chunks/arcade-simulation-view.js": "cf4338ba23dd8dd10cc0981a72257f2b9e1106f421ead970c17a5a278719e062",
  "bundles/chunks/assistant-actions.js": "491d8ccf6b01c4aa00c1541309284a43cb5ab066d1b91a48a30d19426b4d94db",
  "bundles/chunks/cs-documents.js": "5d52842a09e12f08535287bc610c9477e1eb2367fe6f8b9be44d160353d86f42",
  "bundles/chunks/desktop-command-palette.js": "24f6aab89f9165432ae5746d044abf783da4444fd51d3b0fc61ef3d30bf8fcbe",
  "bundles/chunks/desktop-named-layouts.js": "be1b4d81fc3362951fadcb8055580d99407270774ac1027bba3b19c186ccf0d7",
  "bundles/chunks/desktop-widgets.js": "0f0912ee7bda658c137b39c099fd4aea5e438d8e0c6fc99a1da34d4cac08322c",
  "bundles/chunks/drive-preview.js": "fbda0c107c210ba57108ca7e17999d869602ee57175c244181beb50b40f29bf1",
  "bundles/chunks/drive-store.js": "6f547ba56988e05b4a794eb1d8554bf9bc1c7b936b575e531910a1435c7b3cc4",
  "bundles/chunks/drive-sync.js": "0f18eff5052d610e89b5a407906b1a9dbfde7630a7dd90519dc77c4d19aef247",
  "bundles/chunks/drive-ui.js": "6bf8e0f68d43550d40844b224b82792f454a6c5eeb086da78931c21767c77f2c",
  "bundles/chunks/experiments.js": "65b991b809b59a4b85d322118638685f0b22c4819b1df0a09e898a30ac258837",
  "bundles/chunks/labs-cs-catalog.js": "5a075c176ac85196d087446a1d97d00fbe5eb11ac96790d3ebb622a50424c1c4",
  "bundles/chunks/labs-math-catalog.js": "8a8213b53899749e004e6c714570b94b4f9150691b8247d91899c14b748a1e0a",
  "bundles/chunks/math-documents.js": "591cc5169aa8983c142dbcb18dfe881c6770a57a98e6d3c0c148751f0b389954",
  "bundles/chunks/media-gallery.js": "7cdeb312c93b533591104582eefb12fc2fe6d68828f6b13c00a2c48e371c2193",
  "bundles/chunks/media-music.js": "aa1d7415aa4fd73cff5868abfc5e083b2e432c85169a6690623f52acb7dffefa",
  "bundles/chunks/media-tv.js": "fdb4cab228bdfd1e8d69f851e993942c19d64338cf7b77b0ceb1609c1bb15415",
  "bundles/chunks/offline.js": "43abb11559a090ce935b0216696599b8c6d44f7781e2da6011f2dad06860eac5",
  "bundles/chunks/online-sharing.js": "44fb567281166689d58085e62b37cac4ddfd4b5d04aab93e7c2f0c3609445295",
  "bundles/chunks/records.js": "2f6ec14a7422231624a6e6de157fa9597ba3dbf0dacf1720a9da7f15dd19da5f",
  "bundles/chunks/services.js": "ca288a9b8d033b073c5bba013e08463dde18330aeb84cb9434f09ae4624fb00f",
  "bundles/chunks/stickers.js": "e98d9d0122702a1aa24115c070a421199dd9bb38b9839b393a15a76eb3a775d2",
  "bundles/chunks/study-coach.js": "4557db9962f4a076d0619ee10a5ea3c01234ac64d36a823d16a70caabd2ec02d",
  "bundles/chunks/study-plan.js": "d6d18e79cb1ab0882142f6d544b7198afe3d2e32bd94e39629c63623b8d94573",
  "bundles/chunks/universe-expedition.js": "8423c53a603c38be62fde4a0fec0a9561e6aa8fdc4c58a0b0ac1940937b372a9",
  "bundles/chunks/universe-scene.js": "4f4e3e1eb3fb87383cb573a48172869d1832a1d1880e12ec7458607b789893a7",
  "bundles/chunks/universe.js": "62dfe9929d82c2520b0f77732f2943dc0e311b559105ec4222fadd9a56c6d193",
  "bundles/pages/arcade.js": "9689f755df550b39d911013cbf192d44977e91e57bb2a123d4ce7f172c6d7b59",
  "bundles/pages/assistant.js": "277669a9e982338685b9e239a7311bad2655dfc413fc26cb5817c41edd990282",
  "bundles/pages/cs-big-o.js": "6d4a50e2e60d352a4d07f1052da1198e4d353995c1ef195db72f8ae2e0414586",
  "bundles/pages/cs-data-structures.js": "17696ce7ca6c843e8afad03ac2b35852beb91745f48b7199842d6765c5a62ce1",
  "bundles/pages/cs-graphs.js": "77cb2fa8cb49d73eef853b07a0d5c66cbc6a4f523e500242e5b7c0d0c3a54b0f",
  "bundles/pages/cs-lab.js": "a70feaeac00d37602f5905236f6c7c17770f0a61be2b63ebca69cdce4fa73523",
  "bundles/pages/cs-regex.js": "4f193e01e6ab0def2fab0562a57b4127994372a31bc4c0c56ae6d9407b5c2e8d",
  "bundles/pages/cs-sorting.js": "babfc60d7bb75a4e2a96b08ea3c412d4d720fdef76ad737f9137bf9a542271a6",
  "bundles/pages/math-lab.js": "3e9a492ce14d8c3b7aff8620b499a5129d9a5f978dbebce99cfd085dad3081c8",
  "bundles/pages/math-latex.js": "0c2e41ecd14616518f8e3952ed9fee88ddbeabf3ec45a703fb7e4f3a50772e6f",
  "bundles/pages/math-matrix.js": "07e339a1497cb86294db2f7441ca51fc040da8f3ce9368fb10b6b5a9c3655c4a",
  "bundles/pages/math-plotter.js": "165a2fc33f27b73ec162817c9f49bb9314ecc1c1d7087d90898e1d482b9c9773",
  "bundles/pages/math-scanner.js": "cb12ad275e698d42a8871f8ac2e7b904574a8c2bad96fd9991354997d7e8964f",
  "bundles/pages/media.js": "008c4f0984bb4c29a3d439d1cae17f4d926820171986e3d9efc770b43f5bf7f6",
  "bundles/pages/shell.js": "b24496d42716880247de026e01999a851b415397119fa12e4738825188f56197",
  "bundles/pages/social-events.js": "d50e81e9de48055b3701f2b702cfb625ffe7fc0a673cf2864612e93cfd12712c",
  "bundles/pages/social-forum.js": "dab0ab0404dc27fc09c057d71a42d82a7c56bd26c6a8101f35f8db5bebde9ab0",
  "bundles/pages/social-friends.js": "24a8c532f5998aa091002c35cdfccdf7681ba66bf9220f9ba35c55c07046acde",
  "bundles/pages/social-journal.js": "8c54c3393798569e09c968d6bc76f7a64e7b887e3c0f97a31a4241c1cc0a0bde",
  "bundles/pages/social-online.js": "8fea6f8af8e06528a69332a7f09784bab3a3f8eaa14bc96c680d4c0bcc3dbb4f",
  "bundles/pages/tools.js": "9264b7abf64f3d755934ea932cd2e5c71e6f3797eabd328abbb75a1a081662a0",
  "bundles/styles/arcade.css": "f4952629a6cd1ec22d1fd77b9f449d5d778fab3bcb5f94adf8cabe8015d2bcfd",
  "bundles/styles/assistant.css": "3f6d0d796a3d8450eb011e1af4e90f53c55cd6d62eb28a694458b459a44726ea",
  "bundles/styles/base.css": "42127948b0a80f9e5e296ba6aff95865ffbec25b8094ff30b2e5cb69fe77815a",
  "bundles/styles/cs-tools.css": "c46c09db53213046b17b36dbefa53208e9eca2f5ed7406f7d2d3a7861754f921",
  "bundles/styles/embedded.css": "e2628f7b968e35b0764a99fca53c5b9557b0ad247aa587c9bb73a3f156b09ad7",
  "bundles/styles/home.css": "191a63de0ff16930b12925df38f2eadcfd16beae453ef127969cb63e31279747",
  "bundles/styles/labs.css": "2e27ab9a19d0179b748e6db3e665894ce189fd9a32a556a812625b183a5dffe1",
  "bundles/styles/math-latex.css": "71945d7877eefdb3a7797479f06f34ce835c229fa4a6e7d90c965ccfb05643a0",
  "bundles/styles/me.css": "f4c701063156de72d3cb23c9e15898d5196df221db2ec196db9a749bc92ecc68",
  "bundles/styles/media.css": "898c2f95424a15651f5a2a1035447635012eceefd6ea3082173f6770164bb714",
  "bundles/styles/social-journal.css": "afb611311367a5ce7d78b78ef6cc0bef074ce062224f6be3921b928ae6aa322d",
  "bundles/styles/social-online.css": "262bde78d64c68a0c8596132c9efec23a1f662823b12cc903acef03534271980",
  "bundles/styles/social.css": "a096963235bbef19aa04918975a78f38bdd9607f1550eec8f5e727220366a8fe",
  "bundles/styles/tools.css": "2164a3b2776d38e44564af5f01c7aeba015c05af237441d2d42109e327ade0c1",
  "cs/big-o.html": "f599586a92dfba72ae04991ce537d364c055eabb2942a776f7052d9cbbcb414c",
  "cs/data-structures.html": "7a1a82451b76fb58efaedc884f92cf3576736add8f0933746ad2dcf7f8bd344e",
  "cs/graphs.html": "1151f20769433f37bc3ef4dcf1f8a1fef7b1fa39cc89c0ad8a960e56f3238967",
  "cs/lab.html": "69c5abad91f5f986d180d9b19c03da8b539b38671f92e8245526df5d460a5695",
  "cs/regex.html": "69815c4b28f15704471cb98e2d58346357bb36f4a343711db9a39a1fa056bd79",
  "cs/sorting.html": "bb265f047ada237fa2607055c1af2020de31496dccd6dc4848041b84312126b7",
  "home.html": "a8458738a8c2e869b7a5e7f1066ad8d1477400d06c3bb0a5da5fcb4db7e38355",
  "images/badges/any-browser.svg": "5d4493def2175b3d807fa0f1281b33811eeced8e7946a45e7c23e1b57f0ec71d",
  "images/badges/christopia.svg": "f8c8a05244292e3e19e45d245e551c2d45ab4269853e64034bece1acebeacc00",
  "images/badges/made-with-claude.svg": "c39660267344d6edacfd9b3182dfc8c101bf6e40a9aca50654543e3d7804a37b",
  "images/badges/math-inside.svg": "601421c924a368676f51eb8bab20511bb3e1ca7b2502c9c4a51cc71fb133620f",
  "index.html": "6fd708715e193d76d2c73f1d17d206acb3396fbba7315feb7f49f91ab6d27de0",
  "math/lab.html": "5da1cf8b89047614ddbfd0ca46d61192e6bc1de64ac0fab06f34a402a464824b",
  "math/latex.html": "196d2e0ad00d18a5050750fbba9faa288c34cdb2ed3095a9378d2a1fe0145828",
  "math/matrix.html": "6d35185f58f084edfbcee7b4432bbf302eaa91a08e030cbf151503aa937df84e",
  "math/plotter.html": "a3e2975aa86f1c54f0f7f0e0d1ee4db852951d39958b329a4c05a98d2a798c95",
  "math/scanner.html": "75211470ad2f954c979331f878ae0d9db210742b3cf6605e53be600f12d6df6a",
  "me.html": "1aac69abeab1688d0e94d4e52e47bfbc79a0a8353012a51368bd17fc29e77ed7",
  "media.html": "40d72f37dac91814f684d9ce464ad21899c449b87479f89cefa3a657506d96ac",
  "social/events.html": "504bd337e501a7a502f311a72293b6f961b89f12d7659678848b49679ace4456",
  "social/forum.html": "88cb3af91c710632f9de31095ee54ba8f7a1f22647f561dc8c79d8ff7931c38d",
  "social/friends.html": "acf39e57505bd39e1b1bb036aab7e613150446de7f4cc7c3b7a23073c4e8f98b",
  "social/index.html": "9f0f98ca18ecbaad336cf9eb88433d25d88507fdb24a56e526c947d98dd7739b",
  "social/journal.html": "f6c608fbeffd9bd25228108f7f4bb258ad8f824e408bb24f11316667c481cd14",
  "social/online.html": "9a1f317ae9c98fbd7464328424a335dfa1c2c0e8dbd9defeb94f02eb10704a6e",
  "tools.html": "ce2b588210dcc05ff97034b15889f98a23526f31c4cfdc5b6373b7e7c506ad0f",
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

function buildCleanAssetResponse(res, bodyBuffer) {
  const headers = new Headers(res.headers);
  headers.delete("content-encoding");
  headers.delete("content-length");
  return new Response(bodyBuffer, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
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

      return buildCleanAssetResponse(cached, bodyBuffer);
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
        const res = await fetch(new Request(url, { cache: "reload", redirect: "error" }));
        if (!res.ok || res.status !== 200 || res.redirected || res.type !== "basic") {
          throw new Error(`Precache failed (${res.status}) for ${url}`);
        }
        if (expectedHash && globalThis.crypto?.subtle?.digest) {
          const bodyBuffer = await res.arrayBuffer();
          const digest = await crypto.subtle.digest("SHA-256", bodyBuffer);
          if (bufferToHex(digest) !== expectedHash) {
            throw new Error(`Precache hash mismatch for ${url}`);
          }
          await cache.put(url, buildCleanAssetResponse(res, bodyBuffer));
          return;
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
  if (
    response.ok &&
    response.status === 200 &&
    !response.redirected &&
    response.type === "basic" &&
    !reqUrl.search
  ) {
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
      const vendorRes = await fetch(new Request(vendorUrl, { cache: "reload", redirect: "error" }));
      if (
        vendorRes.ok &&
        vendorRes.status === 200 &&
        !vendorRes.redirected &&
        vendorRes.type === "basic"
      ) {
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
  if (!event.source?.url) return;
  try {
    const srcUrl = new URL(event.source.url);
    if (srcUrl.origin !== SCOPE_URL.origin || !srcUrl.pathname.startsWith(SCOPE_URL.pathname)) {
      return;
    }
  } catch {
    return;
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
