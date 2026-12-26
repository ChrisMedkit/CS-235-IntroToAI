import { el } from "../../shared/components/dom.js";

export const HISTORY_LIMIT = 100;
const outcomes = ["hint", "mistake", "correct"];

export function cleanHistory(entries, ids) {
  if (!Array.isArray(entries)) return [];
  return entries.slice(-HISTORY_LIMIT).flatMap(item => {
    if (!ids.has(item?.id) || !outcomes.includes(item.outcome) ||
        typeof item.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item.date)) return [];
    const time = Date.parse(item.date);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== item.date) return [];
    return [{ id: item.id, date: item.date, outcome: item.outcome }];
  });
}

export function summarizeHistory(state, bank, topics) {
  return topics.map(topic => {
    const questions = bank.filter(p => p.topic === topic.id);
    const solved = questions.filter(p => state.problems[p.id]?.solved).length;
    const due = questions.filter(p => {
      const date = state.problems[p.id]?.nextReviewDate;
      return date && date <= state.todayDate;
    });
    return { ...topic, solved, total: questions.length, due };
  });
}

export function renderHistory(root, state, bank, topics, practice) {
  const byId = new Map(bank.map(p => [p.id, p]));
  const progress = el("div", {className:"study-topic-progress"});
  const due = [];
  for (const item of summarizeHistory(state, bank, topics)) {
    due.push(...item.due);
    const meter = el("progress", {max:item.total, value:item.solved});
    meter.setAttribute("aria-label", item.label);
    progress.append(el("div", {}, el("span", { textContent:item.label }), meter,
      el("strong", {textContent:item.solved + " / " + item.total})));
  }
  function review(problem) {
    const button = el("button", {type:"button", textContent:"Practice"});
    button.setAttribute("aria-label", "Practice " + problem.title);
    button.onclick = () => practice(problem);
    return button;
  }
  const queue = el("div", {id:"study-due"});
  for (const p of due) queue.append(el("div", {}, el("span", {textContent:p.title}), review(p)));
  const rows = state.history.slice().reverse().map(event => {
    const problem = byId.get(event.id);
    const result = {hint:"Hint", mistake:"Incorrect", correct:"Correct"}[event.outcome];
    return el("li", {}, el("span", {}, el("strong", {textContent:problem.title}),
      el("small", {textContent:event.date + " · " + result})), review(problem));
  });
  root.replaceChildren(el("h4", {textContent:"Problems solved by topic"}), progress,
    el("h4", {textContent:due.length ? "Due for review today or earlier" : "No reviews due today"}), queue,
    el("h4", {textContent:"Recent practice"}),
    el("p", {textContent:rows.length ? "Latest 100 answers and hints, newest first. Only dates, problem IDs and outcomes are recorded." : "Answer a question or use a hint to begin your history."}),
    el("ol", {id:"study-log"}, ...rows));
}
