# Third-Party Notices (Offline Vendor Cache)

These pinned open-source dependencies are bundled under `vendor/` so the Service Worker (`sw.js`) can serve Christopia's pages, styles, fonts, math, and charting tools offline without modifying HTML `<link>` or `<script>` tags.

| Package | Version | License | Upstream CDN | Local License File |
| --- | --- | --- | --- | --- |
| 98.css | 0.1.21 | MIT | `https://unpkg.com/98.css@0.1.21/dist/98.css` | [vendor/98.css/LICENSE](98.css/LICENSE) |
| M PLUS Rounded 1c | Google Fonts v22 (weights 400, 700, 800; latin, latin-ext, greek, UI symbols) | SIL OFL 1.1 | `https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@400;700;800&display=swap` | [vendor/fonts/m-plus-rounded-1c/OFL.txt](fonts/m-plus-rounded-1c/OFL.txt) |
| mathjs | 13.2.0 | Apache-2.0 | `https://cdnjs.cloudflare.com/ajax/libs/mathjs/13.2.0/math.min.js` | [vendor/mathjs/LICENSE](mathjs/LICENSE) |
| Plotly.js | 2.35.2 | MIT | `https://cdn.plot.ly/plotly-2.35.2.min.js` | [vendor/plotly/LICENSE](plotly/LICENSE) |
| KaTeX | 0.16.11 | MIT | `https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/` | [vendor/katex/LICENSE](katex/LICENSE) |
| Tesseract.js (`tesseract.min.js`, `worker.min.js`) | 5.1.1 | Apache-2.0 | `https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/` | [vendor/tesseract/LICENSE.md](tesseract/LICENSE.md), [tesseract.min.js.LICENSE.txt](tesseract/tesseract.min.js.LICENSE.txt), [worker.min.js.LICENSE.txt](tesseract/worker.min.js.LICENSE.txt) |
| Tesseract.js Core (`tesseract-core-lstm.js`, `tesseract-core-lstm.wasm`) | 5.1.1 | Apache-2.0 | `https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/` | [vendor/tesseract/tesseract-core-LICENSE](tesseract/tesseract-core-LICENSE) |
| Tesseract English Data (`4.0.0_best_int/eng.traineddata.gz`) | @tesseract.js-data/eng 1.0.0 | MIT / Apache-2.0 | `https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz` | [vendor/tesseract/lang/LICENSE](tesseract/lang/LICENSE) |

## Notes & Limitations

- **Fonts**: Only `latin`, `latin-ext`, `greek`, and UI glyph subsets (`←`, `→`, `↔`, `▲`, `▼`, `★`, `☆`, `≈`, `⌘`) of `M PLUS Rounded 1c` are bundled as WOFF2; KaTeX bundles `.woff2` math fonts (`.woff`/`.ttf` legacy fallbacks are omitted).
- **Notes Scanner OCR**: English (`eng`) OCR runs fully offline using the bundled Tesseract.js 5.1.1 worker (`worker.min.js`), the CPU portable LSTM-only WASM core (`tesseract-core-lstm.js` + `tesseract-core-lstm.wasm`), and `4.0.0_best_int/eng.traineddata.gz`. SIMD/legacy core variants and non-English language packs are omitted to keep the offline package small.
