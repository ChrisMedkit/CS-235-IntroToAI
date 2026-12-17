# Third-Party Notices (Offline Vendor Cache)

These pinned open-source dependencies are bundled under `vendor/` so the Service Worker (`sw.js`) can serve Christopia's pages, styles, fonts, math, and charting tools offline without modifying HTML `<link>` or `<script>` tags.

| Package | Version | License | Upstream CDN | Local License File |
| --- | --- | --- | --- | --- |
| 98.css | 0.1.21 | MIT | `https://unpkg.com/98.css@0.1.21/dist/98.css` | [vendor/98.css/LICENSE](98.css/LICENSE) |
| M PLUS Rounded 1c | Google Fonts v22 (weights 400, 700, 800; latin, latin-ext, greek, UI symbols) | SIL OFL 1.1 | `https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@400;700;800&display=swap` | [vendor/fonts/m-plus-rounded-1c/OFL.txt](fonts/m-plus-rounded-1c/OFL.txt) |
| mathjs | 13.2.0 | Apache-2.0 | `https://cdnjs.cloudflare.com/ajax/libs/mathjs/13.2.0/math.min.js` | [vendor/mathjs/LICENSE](mathjs/LICENSE) |
| Plotly.js | 2.35.2 | MIT | `https://cdn.plot.ly/plotly-2.35.2.min.js` | [vendor/plotly/LICENSE](plotly/LICENSE) |
| KaTeX | 0.16.11 | MIT | `https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/` | [vendor/katex/LICENSE](katex/LICENSE) |
| Tesseract.js (main entry only) | 5.1.1 | Apache-2.0 | `https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js` | [vendor/tesseract/LICENSE.md](tesseract/LICENSE.md) |

## Notes & Limitations

- **Fonts**: Only `latin`, `latin-ext`, `greek`, and UI glyph subsets (`←`, `→`, `↔`, `▲`, `▼`, `★`, `☆`, `≈`, `⌘`) of `M PLUS Rounded 1c` are bundled as WOFF2; KaTeX bundles `.woff2` math fonts (`.woff`/`.ttf` legacy fallbacks are omitted).
- **Notes Scanner OCR**: Only `tesseract.min.js` is bundled so the Notes Scanner page loads cleanly offline and local text editing/copy/export/LaTeX handoff continue to work. Tesseract's dynamic worker (`worker.min.js`), WASM core (`tesseract-core*`), and trained language data (`@tesseract.js-data/*`) remain **network-only** and are never cached offline.
