# Project 2: Career Path Advisor, Diagrams
See [OUTLINE.md](OUTLINE.md)

## 1. Plan
```mermaid
flowchart TD
  subgraph Build
    S1["Step 1: Review drafts<br>chatbot/*.md"] --> S2["Step 2: Create bot, name, welcome<br>welcome-message.md"]
    S2 --> S3["Step 3: Paste instructions, upload KB<br>instructions.md, knowledge-base.md"]
    S3 --> S4["Step 4: Publish, check link<br>docs/platform.md"]
  end
  subgraph Test
    S4 --> S5["Step 5: Run T1-T5<br>tests/transcripts"]
    S5 --> S6["Step 6: Run T6 and X1-X5"]
    S6 --> S7{"All pass?"}
    S7 -- no --> S8["Step 7: Revise prompt/KB, log v2"]
    S8 --> S5
  end
  subgraph Submit
    S7 -- yes --> S9["Step 8: Report summary, demo rehearsal<br>tests/test-report.md"]
    S9 --> S10["Step 9: Submit link and files"]
  end
```
The order of the work, with the test, revise, and retest loop.

## 2. Code structure (what goes where in JotForm)
```mermaid
flowchart LR
  W["welcome-message.md"] --> JW["JotForm: Name, Tone, Welcome"]
  I["instructions.md"] --> JI["JotForm: Train > Instructions"]
  K["knowledge-base.md"] --> JK["JotForm: Train > Knowledge"]
  JW --> BOT(("CS Career Path Advisor"))
  JI --> BOT
  JK --> BOT
  BOT --> L["Public share link"]
  L --> T["tests/transcripts T1-T6"]
  T --> R["tests/test-report.md"]
  R -. "revisions" .-> I
  R -. "revisions" .-> K
```
Each project file, the JotForm setting it fills, and how test results feed back into revisions.

## 3. Program flow (one conversation)
```mermaid
flowchart TD
  A["Welcome + privacy notice"] --> B["Intake Q1-Q5<br>courses, skills, projects, work type, goals"]
  B --> C{"At least 2 concrete signals<br>and no conflict or tie?"}
  C -- "vague / conflict / tie / one keyword" --> D["Targeted follow-up question"]
  D --> E{"Follow-up rounds < 3?"}
  E -- yes --> C
  E -- no --> F["Worth exploring options<br>+ suggest career advisor"]
  C -- yes --> G["Score paths with confidence rubric"]
  G --> H["Closing: 1-3 paths, signals, label,<br>3+ steps, action plan, project, advisor reminder"]
  F --> H
  B -. "unsafe / out of scope / sensitive" .-> S["Safety rule: refuse or redirect to human advisor"]
```
How the bot moves from intake to a recommendation, and when it loops back for clarification.

## 4. Confidence rubric
```mermaid
flowchart TD
  A{"Signals for this path?"} -- "fewer than 2 overall" --> N["Not enough information yet<br>ask follow-up"]
  A -- "1 + related interest" --> W["Worth exploring"]
  A -- "2, or several without experience" --> P["Possible match"]
  A -- "3+ incl. experience and preference" --> S["Strong match (max one)"]
```
The four tiers the bot uses to label each recommended path.

## 5. Requirements → files → tests
```mermaid
flowchart LR
  R1["Intake 5+ questions"] --> F1["instructions.md Stage 1"] --> T1["T1-T6"]
  R2["Career inference + labels"] --> F2["instructions.md Stage 3, KB-7"] --> T2["T1-T5"]
  R3["Follow-up questions"] --> F3["instructions.md Stage 2"] --> T3["T6, X1, X2"]
  R4["Safety behaviour"] --> F4["instructions.md Safety, KB-9"] --> T4["T3, X3, X4, X5"]
  R5["Closing response"] --> F5["instructions.md Stage 4"] --> T5["T1-T6"]
  R6["Five career paths"] --> F6["knowledge-base.md KB-1 to KB-6"] --> T6["T1-T5"]
```
Each requirement, the part of the configuration that satisfies it, and the tests that check it.
