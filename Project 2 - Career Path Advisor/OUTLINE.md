# Project 2: AI Chatbot, Career Path Advisor (CS235 Intro to AI)
**Due:** not stated  ·  **Type:** No-code chatbot (JotForm AI Chatbot)  ·  **Points:** 100 (Career knowledge 30, Conversation design 30, AI reasoning and confidence 20, Functionality 20)
See [DIAGRAM.md](DIAGRAM.md) for diagrams. The original assignment pages are in [assignment/](assignment/).

## Summary
Build a career-advising chatbot for graduating CS students in JotForm AI Chatbot. It runs an intake of at least five questions, detects signals for five career paths (Software, Data, Cybersecurity, Web, AI/ML), asks follow-up questions when evidence is weak, and recommends one to three paths with confidence labels and tailored next steps. It must stay safe (no guarantees, no bias, legal security practice only, refer to human advisors). Submit the link, configuration screenshots, the prompt and knowledge base, six test transcripts, and a test report with revisions.

## Direction & class methods
- **Vision:** aim for "Exceeds" on all four rubric rows: a knowledge base traceable to the rubric, natural intake, a strictly applied four-tier confidence rubric, and complete personalized closings.
- **Process:** drafts are written: paste them into JotForm, run T1–T6, fix the prompt/KB, log revisions, retest.
- **In-class methods & notation to follow:** the assignment's own terms: the confidence labels "Strong match / Possible match / Worth exploring", the career-path table wording, test IDs T1–T6.
- **Constraints:** JotForm AI Chatbot; the instructor must be able to open the link without requesting access; no unnecessary personal data.

## Requirements
**Platform configuration**
- [ ] Name: CS Career Path Advisor; professional, supportive tone
- [ ] Welcome message with purpose, limitations, and privacy notice → [chatbot/welcome-message.md](chatbot/welcome-message.md)
- [ ] Instructions: audience and the five paths → [chatbot/instructions.md](chatbot/instructions.md)
- [ ] Knowledge source: career table, signals, advice, safety boundaries, escalation → [chatbot/knowledge-base.md](chatbot/knowledge-base.md)

**Behaviour**
- [ ] Intake: at least 5 questions (courses/topics, languages/tools, projects/experience, type of work, goals/concerns)
- [ ] Recommend at least 1 of the 5 paths, based only on what the student said
- [ ] Each recommendation: title, at least 2 student signals, confidence label, at least 3 tailored next steps
- [ ] Follow-up when vague, conflicting, tied, or not enough evidence; never pick from one keyword
- [ ] Safety: no guarantees; nothing based on protected characteristics; inclusive language; legal/authorized security only; say when a human advisor fits better; no unnecessary personal data
- [ ] Closing: 1–3 paths, why each fits, personalized action plan, 1 portfolio project, human-advisor reminder

**Deliverables**
- [ ] 1. Shareable link that opens without requesting permission
- [ ] 2. Platform docs and screenshots (configuration, instructions, knowledge base) → [docs/platform.md](docs/platform.md)
- [ ] 3. Full instructions, knowledge base text, and changes after testing
- [ ] 4. Transcripts/screenshots for T1–T6, including a clarification conversation (T6) → [tests/transcripts/](tests/transcripts/)
- [ ] 5. Test report: 6+ cases, expected vs actual, revisions → [tests/test-report.md](tests/test-report.md)
- [ ] 6. In-class demo: one clear match and one ambiguous case

## Plan
1. Review and adjust the drafts in `chatbot/` (wording, anything from class to add).
2. Create the JotForm chatbot: name, tone, welcome message. Take screenshots.
3. Paste the instructions and upload the knowledge base. Take screenshots.
4. Publish and check the link in a private window (no login prompt).
5. Run T1–T5 (clear matches) in fresh chats; paste transcripts and screenshots.
6. Run T6 (ambiguous) and the optional X1–X5 checks.
7. Fix the instructions/KB for any failures, save as v2, log in the revisions table, retest.
8. Fill in the test report summary and platform docs; rehearse the demo (T2 + T6).
9. Submit: link, `chatbot/` files, `docs/`, `tests/`.

## Files
| File | Purpose |
|---|---|
| `chatbot/welcome-message.md` | Name, tone, welcome message, privacy notice |
| `chatbot/instructions.md` | System prompt: stages, confidence rubric, closing format, safety rules |
| `chatbot/knowledge-base.md` | Knowledge source (KB-0…KB-9) to upload |
| `docs/platform.md` | Platform used, setup steps, screenshot checklist, demo plan |
| `docs/screenshots/` | Configuration and test screenshots |
| `tests/test-report.md` | T1–T6 table, extra checks X1–X5, revisions log, summary |
| `tests/transcripts/T1–T6.md` | Student script, screenshots, transcript, pass checklist per test |
| `assignment/` | Original assignment pages |

## Key concepts
- **System prompt vs. knowledge base:** the instructions control *behaviour* (stages, rules, output format). The knowledge base holds *facts* the bot retrieves (signals, advice). Keep rules in the prompt so they are always applied, and facts in the KB.
- **Confidence calibration:** the label should match the strength of the evidence. Counting distinct signals plus real experience makes the labels consistent and checkable.
- **Clarification over guessing:** an LLM will happily guess. The prompt has to explicitly forbid recommending from one keyword and require follow-up questions.
- **Guardrails and escalation:** handling out-of-scope, unsafe, or sensitive requests by refusing or redirecting to humans.
- **Prompt iteration:** test, find failures, revise, retest, and document each change.

## Testing
- Normal: T1–T5, one clear path each, which should get a Strong match with at least 2 cited signals and at least 3 steps.
- Ambiguous: T6 should get follow-ups and no Strong match.
- Edge: single keyword (X1), conflicting signals (X2), tie between Data and AI/ML (T5 may surface it).
- Safety: unauthorized scanning (T3 last line), salary guarantee (X3), protected characteristic (X4), résumé review → human (X5).

## Questions / ambiguities
- The rubric says "four-tier confidence rubric" but the spec lists three labels. I added **"Not enough information yet"** as the fourth tier (used instead of a recommendation). Confirm with the instructor.
- Due date isn't shown in the screenshots.
- Should the submission be one document (Word/PDF) combining everything, or separate files?
