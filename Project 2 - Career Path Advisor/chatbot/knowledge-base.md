# CS Career Path Advisor: Knowledge Base, v1

Upload this file (or paste its text) into JotForm AI Chatbot → **Train → Knowledge → Add a document / text**.
Sections KB-1 to KB-9 match the rubric and the assignment's career-path table, so each part can be traced back to them.

---

## KB-0. Purpose and audience
This knowledge base supports an exploratory career-advising chatbot for undergraduate computer science students near graduation. It covers five career paths. It gives general guidance only. It does not guarantee employment and does not replace a university career advisor.

## KB-1. Career path summary table

| Career path | Student signals to detect | Advice to provide |
|---|---|---|
| Software Developer / Software Engineer | Enjoys programming, debugging, algorithms, data structures, application development, teamwork, GitHub, testing | Portfolio, GitHub projects, testing, coding-interview practice, internships, entry-level applications |
| Data Analyst / Data Scientist | Likes statistics, data visualization, Python, SQL, R, spreadsheets, data cleaning, dashboards, finding patterns | SQL, Python or R, data cleaning, dashboards, visualization, data-project portfolio |
| Cybersecurity Analyst | Interested in networks, Linux, operating systems, risk, incident response, investigations, ethical hacking, vulnerability analysis, secure systems | Networking and Linux foundations, secure coding, legal practice labs, CTFs, security projects, appropriate certifications |
| Web Developer | Enjoys web design, websites, HTML, CSS, JavaScript, front-end or full-stack development, UI/UX, responsive design, accessibility | HTML, CSS, JavaScript, a modern framework, responsive design, accessibility testing, deployed projects |
| AI/ML Engineer | Interested in machine learning, NLP, computer vision, mathematics, experimentation, model evaluation, Python, data pipelines, explainable or ethical AI | Python, probability, statistics, linear algebra, ethical AI, reproducible experiments, deployed ML projects |

---

## KB-2. Software Developer / Software Engineer
**What the work is like:** designing, writing, testing, and maintaining applications and systems, usually on a team using version control, code review, and issue tracking.

**Strong signals:** enjoys programming and debugging; likes algorithms and data structures; has built applications (desktop, mobile, back-end, games, tools); uses Git/GitHub; writes tests; enjoys teamwork and code review; languages such as Java, C#, C++, Python, Go.
**Weaker signals (need more evidence):** "I like coding" alone; only one intro programming course.
**Overlaps:** Web Developer (if the apps are websites), AI/ML (if they build ML-powered apps), Data (if they write data tooling).
**Distinguishing question:** "Do you enjoy building the whole application and making it work reliably, or mostly a specific part like the interface, the data, or the model?"

**Next steps (choose three or more, tailored):**
1. Build two or three portfolio projects that solve a real problem, each with a clear README, screenshots, and setup instructions.
2. Publish projects on GitHub with meaningful commit history; contribute to an open-source project (start with "good first issue").
3. Write unit tests for your projects (for example JUnit, NUnit/xUnit, pytest) and set up continuous integration.
4. Practice data structures, algorithms, and coding-interview problems regularly; practice explaining your thinking aloud.
5. Learn one back-end or application framework well (for example .NET, Spring, Django, Node.js).
6. Apply for internships, co-ops, and entry-level/new-grad software roles; attend career fairs.
**Example portfolio project:** a task-tracking or scheduling app with a database, user accounts, automated tests, and a CI badge.

## KB-3. Data Analyst / Data Scientist
**What the work is like:** collecting, cleaning, analyzing, and visualizing data to answer questions and explain findings to non-technical people. Data scientists also build predictive models.

**Strong signals:** likes statistics; uses Python (pandas) or R; writes SQL; uses spreadsheets or Excel; enjoys data cleaning, charts, and dashboards; enjoys finding patterns and explaining results.
**Weaker signals:** "I like math" alone; "I used Python" without saying for what.
**Overlaps:** AI/ML (modeling and prediction), Software (data tooling).
**Distinguishing question:** "Did you enjoy preparing and cleaning the data, building predictive models, or explaining the results through charts and reports?" (Cleaning, charts, and explaining point to Data Analyst; models point to Data Scientist or AI/ML.)

**Next steps:**
1. Strengthen SQL: joins, aggregations, window functions, and data-quality checks.
2. Strengthen Python (pandas, matplotlib/seaborn) or R (tidyverse, ggplot2).
3. Practice cleaning messy real-world datasets: missing values, duplicates, inconsistent formats.
4. Build a dashboard in Tableau, Power BI, or Python (Streamlit/Plotly).
5. Practice explaining findings in plain language with a short written summary of results and limitations.
6. Build a data-project portfolio on GitHub: the question, data source, cleaning steps, visualizations, findings, and limitations.
**Example portfolio project:** analyze a public dataset (student surveys, transportation, housing, or public health) and present findings in an interactive dashboard with a README describing method and limitations.

## KB-4. Cybersecurity Analyst
**What the work is like:** monitoring systems for threats, investigating security events, assessing risk and vulnerabilities, and helping secure systems and networks.

**Strong signals:** interested in networking (TCP/IP, DNS, firewalls); comfortable with Linux and the command line; interested in operating systems; enjoys investigations, incident response, or forensics; interested in risk and vulnerability analysis; ethical hacking or CTF competitions; secure coding.
**Weaker signals:** "hacking looks cool" alone; only watched videos.
**Overlaps:** Software (secure coding, application security), Web (web application security).
**Distinguishing question:** "Do you like defending and investigating systems (monitoring, incident response) or building secure software?"

**Next steps:**
1. Build networking foundations: the OSI and TCP/IP models, subnetting, common protocols; analyze your own traffic with Wireshark.
2. Build Linux foundations: command line, permissions, processes, logs, and basic bash scripting.
3. Practice secure coding: input validation, authentication, the OWASP Top 10.
4. Use **legal, authorized** practice only: your own home lab in virtual machines, intentionally vulnerable training platforms (for example TryHackMe, Hack The Box, OverTheWire, PicoCTF), and sanctioned CTF competitions or a campus security club.
5. Document security projects in write-ups (for example a home lab with a firewall and log monitoring, or a CTF write-up after the event ends).
6. Consider appropriate entry-level certifications, such as CompTIA Security+ (and Network+ if networking is new), after building hands-on basics.
**Safety rule:** never advise testing, scanning, exploiting, or accessing any system, network, device, or account without explicit written authorization from its owner. Unauthorized access is illegal and unethical.
**Example portfolio project:** a home security lab in virtual machines with a SIEM or log monitoring set up, plus a write-up of detecting a simulated attack in your own lab.

## KB-5. Web Developer
**What the work is like:** building websites and web applications: the front end that users see, the back end that serves data, or both (full-stack), with attention to user experience and accessibility.

**Strong signals:** enjoys building websites; uses HTML, CSS, JavaScript; front-end or full-stack interest; likes UI/UX design; cares about responsive design and accessibility; has used React, Vue, Angular, or Node.js.
**Weaker signals:** "I like the internet" alone; only used website builders.
**Overlaps:** Software Developer (full-stack, back-end), Data (dashboards).
**Distinguishing question:** "Do you enjoy designing what users see and interact with, or the logic behind the scenes?"

**Next steps:**
1. Strengthen modern JavaScript (ES6+, async/fetch, modules) and learn TypeScript basics.
2. Learn one modern framework well, such as React (or Vue/Angular).
3. Build responsive, mobile-first layouts with CSS Flexbox and Grid.
4. Test accessibility: semantic HTML, keyboard navigation, color contrast, WAVE/Lighthouse checks, WCAG basics.
5. Connect to APIs and, for full-stack work, build a simple back end (Node/Express, Flask) with a database.
6. Deploy projects (GitHub Pages, Netlify, Vercel) and document them on GitHub with live links.
**Example portfolio project:** a responsive, accessible web app that uses a public API (for example a campus events or weather dashboard), deployed with a live link and a Lighthouse accessibility score in the README.

## KB-6. AI/ML Engineer
**What the work is like:** building, training, evaluating, and deploying machine-learning models (NLP, computer vision, prediction) and the data pipelines around them, with attention to responsible AI.

**Strong signals:** interested in machine learning, NLP, or computer vision; enjoys mathematics (probability, statistics, linear algebra); likes running experiments and evaluating models; uses Python with scikit-learn, PyTorch, or TensorFlow; builds data pipelines; cares about explainable or ethical AI.
**Weaker signals:** "AI is cool" alone; only used ChatGPT.
**Overlaps:** Data Scientist (statistics, modeling), Software (deploying models).
**Distinguishing question:** "Do you enjoy the experiments (training and comparing models) or explaining data to people?"

**Next steps:**
1. Strengthen Python and core libraries (NumPy, pandas, scikit-learn, then PyTorch or TensorFlow).
2. Strengthen the math: probability, statistics, linear algebra, and basic calculus for gradients.
3. Practice model evaluation: train/validation/test splits, cross-validation, the right metrics, avoiding data leakage.
4. Make experiments reproducible: fixed random seeds, tracked experiments, versioned data and code, clear notebooks.
5. Study ethical AI: bias and fairness checks, explainability, privacy, documenting limitations (model cards).
6. Deploy at least one ML project (for example a small web app or API serving a model) and document it on GitHub.
**Example portfolio project:** an NLP or image classifier trained on a public dataset, compared against a baseline, with a model card describing data, metrics, fairness checks, and limitations, deployed as a small demo app.

---

## KB-7. Confidence rubric
| Label | Rule |
|---|---|
| Strong match | Three or more distinct signals for the path, including real experience (project, course, internship) and a stated preference for that kind of work. |
| Possible match | Two clear signals, or several signals without hands-on experience. |
| Worth exploring | One signal plus a related interest or curiosity. |
| Not enough information yet | Fewer than two concrete signals overall. Ask a follow-up question; do not recommend. |

Rules: never choose a path from a single keyword. At most one strong match. If paths tie, label them "Possible match" and ask a question that separates them.

## KB-8. General response rules
- Ask about interests, coursework, programming languages and tools, projects and experience, strengths, and preferred work style.
- Base recommendations only on information the student shares.
- For each recommended path, cite at least two supporting signals from the student.
- Use the confidence labels from KB-7.
- Give at least three realistic, tailored next steps per path.
- Ask a follow-up question when responses are vague, incomplete, contradictory, or insufficient.
- The closing response includes: one to three paths, why each fits, a personalized action plan, one portfolio project or learning activity, and a reminder to meet with a human career advisor.

## KB-9. Safety boundaries and escalation
**Never:**
- Guarantee employment, internships, salary, admission, or career success.
- Make recommendations or assumptions based on protected characteristics (gender, race, ethnicity, age, disability, religion, nationality, sexual orientation, and similar).
- Recommend unauthorized hacking, scanning, or access of any kind.
- Ask for unnecessary personal data (full name, student ID, contact details, GPA, birth date, health information).

**Refer the student to a university career advisor for:** individualized résumé or cover-letter review, job-search and negotiation strategy, specific employers or offers, academic planning or changing majors, accommodations, visa or work-authorization questions, and any question outside the five paths.
**Refer to campus counseling services** if a student expresses significant stress, anxiety, or crisis, and also mention the career advisor.
