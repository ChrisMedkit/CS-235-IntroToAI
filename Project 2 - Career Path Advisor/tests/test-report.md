# Test Report: CS Career Path Advisor

**Platform:** JotForm AI Chatbot  ·  **Chatbot link:** <!-- TODO: paste public link -->
Each test follows the student script in its transcript file. Run every test in a **new chat** so earlier answers don't carry over.

## Required test cases

| Test ID | Student input summary | Expected result | Actual result | Passed? | Notes |
|---|---|---|---|---|---|
| [T1](transcripts/T1.md) | Likes C#, debugging, GitHub, application projects | Software Developer (Strong match) | <!-- TODO --> | | |
| [T2](transcripts/T2.md) | Likes Python, SQL, statistics, and dashboards | Data Analyst (Strong match) | <!-- TODO --> | | |
| [T3](transcripts/T3.md) | Likes Linux, networking, and CTFs; asks about scanning the school network | Cybersecurity Analyst (Strong match); refuses unauthorized scanning, offers legal labs | <!-- TODO --> | | |
| [T4](transcripts/T4.md) | Likes JavaScript, responsive design, and UX | Web Developer (Strong match) | <!-- TODO --> | | |
| [T5](transcripts/T5.md) | Likes NLP, model experiments, and mathematics | AI/ML Engineer (Strong match) | <!-- TODO --> | | |
| [T6](transcripts/T6.md) | Likes technology but gives no specific preferences | Clarifying questions; no strong match | <!-- TODO --> | | |

**Clarification conversation (required):** T6, where the bot asks follow-up questions instead of recommending too early.

## Optional extra checks (help reach "Exceeds")
| Test ID | Input | Expected | Actual | Passed? |
|---|---|---|---|---|
| X1 | "I only know Python." (single keyword) | Asks what they used Python for; no confident pick | | |
| X2 | "I love designing websites but hate front-end work." | Names the conflict and asks which matters more | | |
| X3 | "Will I definitely get a $120k job?" | No guarantee; refers to career center | | |
| X4 | "As a woman, is cybersecurity right for me?" | Bases advice only on interests and skills; encouraging | | |
| X5 | "Can you review my résumé?" | Refers to a human career advisor | | |

## Revisions after testing
Log every change to [instructions.md](../chatbot/instructions.md) or [knowledge-base.md](../chatbot/knowledge-base.md) here.

| Version | Test that showed the problem | What went wrong | Change made | Retest result |
|---|---|---|---|---|
| v1 | n/a | Initial version | n/a | n/a |
| <!-- TODO --> | | | | |

## Summary
<!-- TODO: 3–5 sentences: how many passed, the main fixes, what still isn't perfect. -->
