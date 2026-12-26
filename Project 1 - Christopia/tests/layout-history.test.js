import test from "node:test";
import assert from "node:assert/strict";
import {cleanLayout, applyLayout} from "../apps/desktop/named-layouts.js";
import {cleanHistory, summarizeHistory} from "../apps/assistant/study-history.js";

const win = {appId:"matrix", workspace:2, mode:"top-left", minimized:false};
const preset = {name:"Algebra", workspace:2, windows:[win, win], active:1};

test("layout allowlist removes document state and rejects invalid windows before launch", async () => {
  const raw = {...preset, token:"private", windows:[win, {...win, fileId:"private", text:"secret"}]};
  assert.deepEqual(cleanLayout(raw), preset);
  for (const bad of [{workspace:5}, {mode:"unknown"}, {appId:"private"}, {rect:{width:-1}}]) {
    await assert.rejects(applyLayout({}, {...preset, windows:[win, {...win,...bad}]}), /Invalid/);
  }
  const journal = {...win, appId:"journal"};
  assert.throws(() => cleanLayout({...preset, windows:[journal,journal]}));
});

test("matching consumes each existing instance once and leaves unrelated tools alone", async () => {
  const existing = {dataset:win};
  const created = {dataset:win};
  const placed = [];
  const shell = {
    apps: () => [existing, {dataset:{appId:"latex"}}],
    open: () => created,
    placeWindow: w => placed.push(w),
    switchWorkspace: n => assert.equal(n,2),
    focus: w => assert.equal(w,created),
  };
  assert.equal(await applyLayout(shell,preset),0);
  assert.deepEqual(placed,[existing,created]);
});

test("review log bounds retained events, strips answers and rejects unknown data", () => {
  const item = {id:"x", date:"2026-02-28", outcome:"hint"};
  const ids = new Set(["x"]);
  assert.deepEqual(cleanHistory([{...item,answer:"private"}, {...item,date:"2026-02-30"},
    {...item,id:"other"}, {...item,outcome:"secret"}],ids),[item]);
  assert.equal(cleanHistory(Array(130).fill(item),ids).length,100);
});

test("a topic counts distinct solves and includes only due or overdue reviews", () => {
  const bank = ["a","b","c"].map(id => ({id,topic:"math"}));
  const state = {todayDate:"2026-12-25", problems:{
    a:{solved:true,attempts:5,nextReviewDate:"2026-12-24"},
    b:{solved:false,nextReviewDate:"2026-12-25"},
    c:{solved:true,nextReviewDate:"2026-12-26"},
  }};
  const [topic] = summarizeHistory(state,bank,[{id:"math"}]);
  assert.equal(topic.solved,2);
  assert.deepEqual(topic.due,bank.slice(0,2));
});
