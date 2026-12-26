import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const moduleUrl = pathToFileURL(
  resolve(import.meta.dirname, "../apps/social/online-sharing.js"),
).href;

function runInTimezone(tz, scriptBody) {
  const script = `
    import(${JSON.stringify(moduleUrl)}).then(async (mod) => {
      ${scriptBody}
    }).catch((err) => {
      console.error(err);
      process.exit(1);
    });
  `;
  const out = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", script],
    {
      env: { ...process.env, TZ: tz, LC_ALL: "en_US.UTF-8" },
      encoding: "utf8",
    },
  );
  return JSON.parse(out.trim());
}

test("date-only values retain exact calendar day with no time across negative and positive UTC offsets", () => {
  for (const tz of ["America/Chicago", "UTC", "Asia/Tokyo", "Pacific/Auckland"]) {
    const res = runInTimezone(
      tz,
      `
      const dayKey = mod.toLocalDayKey("2026-12-18");
      const trimmedDayKey = mod.toLocalDayKey("  2026-12-18  ");
      const formatted = mod.formatEventDate("2026-12-18");
      console.log(JSON.stringify({ dayKey, trimmedDayKey, formatted }));
      `,
    );

    assert.equal(res.dayKey, "2026-12-18", `${tz}: toLocalDayKey("2026-12-18")`);
    assert.equal(res.trimmedDayKey, "2026-12-18", `${tz}: trimmed date-only`);
    assert.equal(res.formatted, "Dec 18, 2026", `${tz}: formatEventDate("2026-12-18")`);
    assert.ok(!/\d:\d/.test(res.formatted), `${tz}: date-only must not include a time`);
  }
});

test("datetime values convert to local time across negative and positive UTC offsets", () => {
  // 2026-12-18T00:30:00Z is Dec 17 6:30 PM in America/Chicago (UTC-6)
  const chicago = runInTimezone(
    "America/Chicago",
    `
    console.log(JSON.stringify({
      dayKeyEarly: mod.toLocalDayKey("2026-12-18T00:30:00Z"),
      fmtEarly: mod.formatEventDate("2026-12-18T00:30:00Z"),
      dayKeyLate: mod.toLocalDayKey("2026-12-18T23:30:00Z"),
      dayKeyLocal: mod.toLocalDayKey("2026-12-18T12:00"),
      fmtLocal: mod.formatEventDate("2026-12-18T12:00"),
    }));
    `,
  );
  assert.equal(chicago.dayKeyEarly, "2026-12-17");
  assert.match(chicago.fmtEarly, /Dec 17, 2026/);
  assert.match(chicago.fmtEarly, /6:30\s*PM/);
  assert.equal(chicago.dayKeyLate, "2026-12-18");
  assert.equal(chicago.dayKeyLocal, "2026-12-18");
  assert.match(chicago.fmtLocal, /Dec 18, 2026/);
  assert.match(chicago.fmtLocal, /12:00\s*PM/);

  // 2026-12-18T23:30:00Z is Dec 19 8:30 AM in Asia/Tokyo (UTC+9)
  const tokyo = runInTimezone(
    "Asia/Tokyo",
    `
    console.log(JSON.stringify({
      dayKeyEarly: mod.toLocalDayKey("2026-12-18T00:30:00Z"),
      dayKeyLate: mod.toLocalDayKey("2026-12-18T23:30:00Z"),
      fmtLate: mod.formatEventDate("2026-12-18T23:30:00Z"),
      dayKeyLocal: mod.toLocalDayKey("2026-12-18T12:00"),
      fmtLocal: mod.formatEventDate("2026-12-18T12:00"),
    }));
    `,
  );
  assert.equal(tokyo.dayKeyEarly, "2026-12-18");
  assert.equal(tokyo.dayKeyLate, "2026-12-19");
  assert.match(tokyo.fmtLate, /Dec 19, 2026/);
  assert.match(tokyo.fmtLate, /8:30\s*AM/);
  assert.equal(tokyo.dayKeyLocal, "2026-12-18");
  assert.match(tokyo.fmtLocal, /Dec 18, 2026/);
  assert.match(tokyo.fmtLocal, /12:00\s*PM/);
});

test("invalid and empty date inputs are handled safely", () => {
  const res = runInTimezone(
    "America/Chicago",
    `
    console.log(JSON.stringify({
      emptyKey: mod.toLocalDayKey(""),
      blankKey: mod.toLocalDayKey("   "),
      invalidCalKey: mod.toLocalDayKey("2026-02-30"),
      badStrKey: mod.toLocalDayKey("not-a-date"),
      emptyFmt: mod.formatEventDate(""),
      invalidCalFmt: mod.formatEventDate("2026-02-30"),
      badStrFmt: mod.formatEventDate("not-a-date"),
    }));
    `,
  );
  assert.equal(res.emptyKey, "");
  assert.equal(res.blankKey, "");
  assert.equal(res.invalidCalKey, "");
  assert.equal(res.badStrKey, "");
  assert.equal(res.emptyFmt, "");
  assert.equal(res.invalidCalFmt, "2026-02-30");
  assert.equal(res.badStrFmt, "not-a-date");
});

test("event submission preserves date-only strings instead of converting to UTC ISO midnight", () => {
  for (const tz of ["America/Chicago", "Asia/Tokyo"]) {
    const res = runInTimezone(
      tz,
      `
      const store = new Map();
      globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
      };
      function makeEl(tagName) {
        const listeners = new Map();
        const attrs = new Map();
        const children = [];
        const classes = new Set();
        let textVal = "";
        let val = "";
        const el = {
          tagName: tagName.toUpperCase(),
          nodeType: 1,
          id: "", type: "", name: "", placeholder: "",
          disabled: false, checked: false, selected: false,
          rows: 2, maxLength: 0,
          dataset: {}, style: {}, children, parentNode: null,
          get className() { return [...classes].join(" "); },
          set className(v) {
            classes.clear();
            for (const c of String(v || "").split(/\\s+/).filter(Boolean)) classes.add(c);
          },
          get textContent() {
            return children.length === 0 ? textVal : textVal + children.map((c) => c.textContent || "").join("");
          },
          set textContent(v) { textVal = String(v ?? ""); children.length = 0; },
          get value() { return val; },
          set value(v) { val = String(v ?? ""); },
          setAttribute(k, v) { attrs.set(k, String(v)); },
          getAttribute(k) { return attrs.get(k) ?? null; },
          append(...nodes) {
            for (const n of nodes) {
              if (n === null || n === undefined || n === false) continue;
              const node = typeof n === "string" ? { nodeType: 3, textContent: n } : n;
              node.parentNode = el;
              children.push(node);
              if (el.tagName === "SELECT" && node.tagName === "OPTION" && node.selected) val = node.value;
            }
          },
          replaceChildren(...nodes) { children.length = 0; textVal = ""; el.append(...nodes); },
          contains(target) { return target === el || children.some((c) => typeof c.contains === "function" && c.contains(target)); },
          querySelectorAll(sel) {
            const out = [];
            const walk = (n) => {
              for (const c of n.children || []) {
                if (sel.startsWith("#") ? c.id === sel.slice(1) : c.tagName === sel.toUpperCase()) out.push(c);
                walk(c);
              }
            };
            walk(el);
            return out;
          },
          querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
          addEventListener(type, fn) {
            const arr = listeners.get(type) || [];
            arr.push(fn);
            listeners.set(type, arr);
          },
          dispatchEvent(ev) {
            const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...ev };
            for (const fn of [...(listeners.get(event.type) || [])]) fn(event);
            return !event.defaultPrevented;
          },
          click() { return el.dispatchEvent({ type: "click" }); },
          focus() { globalThis.document.activeElement = el; },
        };
        return el;
      }
      globalThis.document = {
        activeElement: null,
        createElement: (tag) => makeEl(tag),
        createTextNode: (t) => ({ nodeType: 3, textContent: String(t ?? "") }),
      };

      const calls = [];
      const messages = makeEl("div");
      const sharing = makeEl("div");
      const ctrl = mod.createSharing({
        client: { async request(action, body) { calls.push({ action, body }); return { ok: true }; } },
        messages,
        sharing,
        notify: () => {},
      });
      ctrl.render({
        user: { username: "alice", displayName: "Alice" },
        friends: [{ username: "bob", displayName: "Bob" }],
        incoming: {},
        outgoing: {},
        blocked: {},
        reports: [],
        content: { items: [] },
      });
      sharing.querySelector("#os-tab-events").click();
      const titleInput = sharing.querySelector("#os-event-title");
      titleInput.value = "Winter Party";
      titleInput.dispatchEvent({ type: "input" });
      const dateInput = sharing.querySelector("#os-event-date");
      dateInput.value = "2026-12-18";
      dateInput.dispatchEvent({ type: "input" });
      sharing.querySelectorAll("form")[0].dispatchEvent({ type: "submit" });
      await new Promise((r) => setTimeout(r, 10));
      ctrl.destroy();
      console.log(JSON.stringify({ sentDate: calls[0]?.body?.date ?? null }));
      `,
    );

    assert.equal(res.sentDate, "2026-12-18", `${tz}: date-only event submission`);
  }
});
