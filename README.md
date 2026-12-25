# CS-235 Intro to AI

Projects and assignments from CS 235 (Introduction to Artificial Intelligence) at UW-Stout, one folder each. Projects keep their original commit history.

| Folder | Project / Item | Status | How to run / view |
|---|---|---|---|
| [Project 1 - Christopia](Project%201%20-%20Christopia) | Personal website styled as a Windows 98 desktop | Mostly complete (prompt-log reflection pending review) | Open `index.html`, or the [live site](https://chrismedkit.github.io/CS-235-IntroToAI/Project%201%20-%20Christopia/). Tests: `npm test` |
| [christopia-server](christopia-server) | Optional loopback-only Node.js server for Christopia Release C | In progress | Node.js >= 20, no `npm install`. See [its README](christopia-server/README.md) for env vars (`CHRISTOPIA_TOKEN`, `CHRISTOPIA_CORS_ORIGINS`) |
| [Project 2 - Career Path Advisor](Project%202%20-%20Career%20Path%20Advisor) | CS Career Path Advisor, a JotForm AI chatbot that suggests computing career paths to graduating CS students | Complete | JotForm AI chatbot; prompt and knowledge base in `chatbot/`, test transcripts in `tests/` |
| [Assignment 5](Assignment%205) | Phone usage checker: a Teachable Machine pose model that detects using a phone, working, reading or nothing | Complete | Model files `model.json`, `metadata.json`, `weights.bin`; report as `.docx` / `.pdf` |
| [AI Presentation](AI%20Presentation) | Synthetic Glucose presentation and note card script | Complete | Open `Synthetic_Glucose_Presentation_Simple.pptx`; script in `Note_Card_Script.md` |
| [exercises](exercises) | In-class worksheets: `Agent_Exercise.docx`, `DT Worksheet.docx`, `Decision tree practice.pdf` | Complete | Open the files |
| [Project 1 - 8-Bit Casino Website (Archive)](Project%201%20-%208-Bit%20Casino%20Website%20%28Archive%29) | Longshot, a play-money sportsbook and casino website | Archived | Open `index.html` in a browser |
| [Tennis website (Archived)](Tennis%20website%20%28Archived%29) | Tennis win chances and play-money odds site | Archived | Open `index.html` in a browser |

## How to Run

**Project 1 - Christopia** (Node.js for tests only; the site itself is static):

```bash
cd "Project 1 - Christopia"
npm test                
npm run manifest:check   # verify the offline manifest
```

**christopia-server** (Node.js >= 20, no dependencies):

```bash
cd christopia-server
CHRISTOPIA_TOKEN="replace-with-random-token" \
CHRISTOPIA_CORS_ORIGINS="http://127.0.0.1:4173" \
npm start
```

**Static HTML sites** (Christopia, casino, tennis): open the folder's `index.html` in a browser, or serve it:

```bash
cd "Tennis website (Archived)"
python3 -m http.server 8000   # then visit http://localhost:8000
```

## License

[MIT](LICENSE)
