// Forum page. Threads live in storage.js ("forum"): [{id, title, body, author, category,
// createdAt, score, replies: [{id, body, author, createdAt}]}].
import { el } from "../../shared/components/dom.js";
import {
  StorageConflictError,
  getRevision,
  isConflictError,
  loadRecord,
  save,
  saveRecord,
} from "../../core/storage/storage.js";
import { validatePost, sortThreads, relativeTime } from "./social-lib.js";

const $ = (id) => document.getElementById(id);
const CATEGORIES = {
  general: "General",
  math: "Math",
  cs: "CS",
  homework: "Homework help",
  offtopic: "Off-topic",
};
const FORUM_DAMAGED_MSG =
  "Not saved: existing forum data in this browser is damaged and was preserved instead of being overwritten.";
const VOTES_DAMAGED_MSG =
  "Vote not saved: existing vote data in this browser is damaged and was preserved instead of being overwritten.";

let threads = [];
let forumRevision = null;
let forumDamaged = false;
let votes = {}; // threadId -> +1 / -1 (this browser's vote)
let votesRevision = null;
let votesDamaged = false;
let openId = null;
let busy = false;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isDamagedStatus = (status) => status === "corrupt" || status === "invalid";
const isPlainObj = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const isValidReply = (r) =>
  isPlainObj(r) &&
  typeof r.body === "string" &&
  typeof r.author === "string" &&
  typeof r.createdAt === "number" &&
  Number.isFinite(r.createdAt);

const isValidThread = (t) =>
  isPlainObj(t) &&
  typeof t.id === "string" &&
  typeof t.title === "string" &&
  typeof t.body === "string" &&
  typeof t.author === "string" &&
  (t.category === undefined || typeof t.category === "string") &&
  typeof t.createdAt === "number" &&
  Number.isFinite(t.createdAt) &&
  typeof t.score === "number" &&
  Number.isFinite(t.score) &&
  Array.isArray(t.replies) &&
  t.replies.every(isValidReply);

const isValidThreadList = (saved) => Array.isArray(saved) && saved.every(isValidThread);

const isValidVotes = (saved) =>
  isPlainObj(saved) && Object.values(saved).every((v) => v === 1 || v === -1 || v === 0);

async function reloadForumState() {
  const [savedForum, savedVotes] = await Promise.all([
    loadRecord("forum", [], { validate: isValidThreadList }),
    loadRecord("forum-votes", {}, { validate: isValidVotes }),
  ]);
  forumDamaged = isDamagedStatus(savedForum.status);
  votesDamaged = isDamagedStatus(savedVotes.status);
  threads = savedForum.status === "ok" ? savedForum.data : [];
  forumRevision = savedForum.revision;
  votes = savedVotes.status === "ok" ? { ...savedVotes.data } : {};
  votesRevision = savedVotes.revision;
  renderThreads();
  if (openId && threads.some((t) => t.id === openId)) {
    openThread(openId, { focus: false, clearError: false });
    return true;
  }
  if (openId) {
    openId = null;
    $("thread-article").hidden = true;
    $("thread-empty").hidden = false;
  }
  return false;
}

/** Save threads; "ok", "conflict", or "error" (with the message shown). */
async function persistForum(errorId, conflictMessage) {
  try {
    const { revision } = await saveRecord("forum", threads, forumRevision);
    forumRevision = revision;
    return "ok";
  } catch (err) {
    if (isConflictError(err)) {
      $(errorId).textContent = conflictMessage;
      return "conflict";
    }
    $(errorId).textContent =
      "Not saved: this browser isn't letting the page store anything (private mode?).";
    return "error";
  }
}

/** Filter (#forum-filter, #forum-search) + sortThreads(#forum-sort), then one <li> per thread. */
function renderThreads() {
  const category = $("forum-filter").value;
  const q = $("forum-search").value.trim().toLowerCase();
  const shown = sortThreads(threads, $("forum-sort").value).filter(
    (t) =>
      (category === "all" || t.category === category) &&
      (!q || [t.title, t.body, t.author].some((s) => s.toLowerCase().includes(q))),
  );
  const now = Date.now();
  $("thread-list").replaceChildren(
    ...shown.map((t) => {
      const open = el("button", { type: "button", className: "thread-link", textContent: t.title });
      open.addEventListener("click", () => openThread(t.id));
      if (t.id === openId) open.setAttribute("aria-current", "true");
      const meta = `${CATEGORIES[t.category] ?? t.category} · ${t.author} · ${relativeTime(t.createdAt, now)} · ${plural(t.replies.length, "reply", "replies")} · ${plural(t.score, "point")}`;
      return el("li", {}, open, el("p", { className: "meta", textContent: meta }));
    }),
  );
  if (!shown.length) {
    const text = forumDamaged
      ? "Saved forum data in this browser is damaged and could not be loaded."
      : threads.length
        ? "No threads match."
        : "No threads yet. Start one!";
    $("thread-list").append(el("li", { className: "empty-state", textContent: text }));
  }
}

/** Show a thread in #thread-article (hide #thread-empty): title, meta, body, replies. */
function openThread(id, { focus = true, clearError = true } = {}) {
  const t = threads.find((x) => x.id === id);
  if (!t) return;
  openId = id;
  const now = Date.now();
  $("thread-empty").hidden = true;
  $("thread-article").hidden = false;
  $("thread-title").textContent = t.title;
  $("thread-meta").textContent =
    `${CATEGORIES[t.category] ?? t.category} · posted by ${t.author} ${relativeTime(t.createdAt, now)}`;
  $("thread-body").textContent = t.body; // .post-body keeps line breaks with white-space: pre-wrap
  $("thread-score").textContent = t.score;
  $("vote-up").setAttribute("aria-pressed", String(votes[id] === 1));
  $("vote-down").setAttribute("aria-pressed", String(votes[id] === -1));
  $("reply-list").replaceChildren(
    ...t.replies.map((r) =>
      el(
        "li",
        {},
        el("p", {
          className: "meta",
          textContent: `${r.author} · ${relativeTime(r.createdAt, now)}`,
        }),
        el("p", { className: "post-body", textContent: r.body }),
      ),
    ),
  );
  if (!t.replies.length)
    $("reply-list").append(el("li", { className: "empty-state", textContent: "No replies yet." }));
  if (clearError) $("reply-error").textContent = votesDamaged ? VOTES_DAMAGED_MSG : "";
  renderThreads(); // move the "current" marker
  if (focus) $("thread-title").focus(); // also scrolls it into view on phones, where it's below the list
}

/** Errors from validatePost as one line, in the form's field order (title, post, name). */
const errorText = (errors) =>
  ["title", "body", "author"]
    .map((f) => errors[f])
    .filter(Boolean)
    .join(" ");

/** Validate, add, save, re-render. Errors go to #thread-error / #reply-error per field. */
async function submitThread(form) {
  if (busy) return;
  const post = {
    title: $("thread-title-input").value.trim(),
    body: $("thread-body-input").value.trim(),
    author: $("thread-author").value.trim(),
  };
  const errors = validatePost(post, { requireTitle: true });
  $("thread-error").textContent = errorText(errors);
  if (Object.keys(errors).length) return;
  const thread = {
    id: crypto.randomUUID(),
    ...post,
    category: $("thread-category").value,
    createdAt: Date.now(),
    score: 0,
    replies: [],
  };
  busy = true;
  try {
    const conflictMsg =
      "Not saved: the forum was updated in another tab or window. Your draft is still here and the thread list has been refreshed—review the updates before posting again.";
    if (forumDamaged) {
      await reloadForumState();
      $("thread-error").textContent = forumDamaged ? FORUM_DAMAGED_MSG : conflictMsg;
      return;
    }
    threads.unshift(thread);
    const status = await persistForum("thread-error", conflictMsg);
    if (status !== "ok") {
      threads.shift(); // keep what they typed so nothing is lost
      if (status === "conflict") {
        await reloadForumState();
        if (forumDamaged) $("thread-error").textContent = FORUM_DAMAGED_MSG;
      }
      return;
    }
    form.reset();
    rememberName(post.author); // after reset, which cleared it
    $("new-thread").open = false;
    openThread(thread.id);
  } finally {
    busy = false;
  }
}

async function submitReply(form) {
  if (busy) return;
  const t = threads.find((x) => x.id === openId);
  const post = { body: $("reply-body").value.trim(), author: $("reply-author").value.trim() };
  const errors = validatePost(post);
  $("reply-error").textContent = errorText(errors);
  if (!t || Object.keys(errors).length) return;
  busy = true;
  try {
    const conflictMsg =
      "Reply not saved: the forum was updated in another tab or window. Your reply is still in the box and the latest posts have been loaded—review them before submitting again.";
    if (forumDamaged) {
      const stillOpen = await reloadForumState();
      if (stillOpen) $("reply-error").textContent = forumDamaged ? FORUM_DAMAGED_MSG : conflictMsg;
      else $("thread-error").textContent = forumDamaged ? FORUM_DAMAGED_MSG : conflictMsg;
      return;
    }
    t.replies.push({ id: crypto.randomUUID(), ...post, createdAt: Date.now() });
    const status = await persistForum("reply-error", conflictMsg);
    if (status !== "ok") {
      t.replies.pop();
      if (status === "conflict") {
        const stillOpen = await reloadForumState();
        if (stillOpen) {
          $("reply-error").textContent = forumDamaged ? FORUM_DAMAGED_MSG : conflictMsg;
        } else {
          $("new-thread").open = true;
          $("thread-error").textContent = forumDamaged
            ? FORUM_DAMAGED_MSG
            : "Reply not saved: that thread is no longer in the refreshed forum list (updated in another tab or window).";
        }
      }
      return;
    }
    form.reset();
    rememberName(post.author);
    openThread(t.id, { focus: false });
    $("reply-body").focus();
  } finally {
    busy = false;
  }
}

/** ±1 score; one vote per thread per browser (remember votes in storage). Same button again undoes it. */
async function vote(delta) {
  if (busy) return;
  const t = threads.find((x) => x.id === openId);
  if (!t) return;
  if (forumDamaged || votesDamaged) {
    busy = true;
    try {
      const stillOpen = await reloadForumState();
      const msg = forumDamaged
        ? FORUM_DAMAGED_MSG
        : votesDamaged
          ? VOTES_DAMAGED_MSG
          : "Vote not saved: the forum was updated in another tab or window. The latest score and replies have been loaded—try again if you still want to vote.";
      if (stillOpen) $("reply-error").textContent = msg;
      else $("thread-error").textContent = msg;
    } finally {
      busy = false;
    }
    return;
  }
  const hadVote = Object.hasOwn(votes, t.id);
  const prevVote = votes[t.id];
  const prevScore = t.score;
  const before = prevVote ?? 0;
  const after = before === delta ? 0 : delta;
  const prevThreadsSnapshot = structuredClone(threads);

  const rollbackMemory = () => {
    t.score = prevScore;
    if (hadVote) votes[t.id] = prevVote;
    else delete votes[t.id];
  };

  busy = true;
  t.score += after - before;
  votes[t.id] = after;
  try {
    const currentVotesRev = await getRevision("forum-votes");
    if (currentVotesRev !== null && votesRevision !== null && currentVotesRev !== votesRevision) {
      throw new StorageConflictError("forum-votes", votesRevision, currentVotesRev);
    }
    const prevForumRev = forumRevision;
    const forumSaved = await saveRecord("forum", threads, forumRevision);
    forumRevision = forumSaved.revision;
    try {
      const votesSaved = await saveRecord("forum-votes", votes, votesRevision);
      votesRevision = votesSaved.revision;
    } catch (voteErr) {
      rollbackMemory();
      try {
        const reverted = await saveRecord("forum", prevThreadsSnapshot, forumRevision);
        forumRevision = reverted.revision;
      } catch {
        forumRevision = prevForumRev;
      }
      throw voteErr;
    }
    openThread(t.id, { focus: false });
  } catch (err) {
    rollbackMemory();
    if (isConflictError(err)) {
      const stillOpen = await reloadForumState();
      const msg = forumDamaged
        ? FORUM_DAMAGED_MSG
        : votesDamaged
          ? VOTES_DAMAGED_MSG
          : "Vote not saved: the forum was updated in another tab or window. The latest score and replies have been loaded—try again if you still want to vote.";
      if (stillOpen) {
        $("reply-error").textContent = msg;
      } else {
        $("new-thread").open = true;
        $("thread-error").textContent = msg;
      }
      return;
    }
    openThread(t.id, { focus: false, clearError: false });
    $("reply-error").textContent =
      "Vote not saved: this browser isn't letting the page store anything.";
  } finally {
    busy = false;
  }
}

/** Fill both name fields and keep the name for next time. */
function rememberName(name) {
  $("thread-author").value = $("reply-author").value = name;
  loadRecord("forum-name", "")
    .then((saved) => {
      if (saved.status === "ok" || saved.status === "missing") {
        return save("forum-name", name);
      }
    })
    .catch(() => {}); // a convenience only
}

document.addEventListener("DOMContentLoaded", async () => {
  const listeners = new AbortController();
  const { signal } = listeners;
  const [, savedName] = await Promise.all([reloadForumState(), loadRecord("forum-name", "")]);
  if (savedName.status === "ok") $("thread-author").value = $("reply-author").value = savedName.data;
  if (forumDamaged) {
    $("thread-error").textContent =
      "Saved forum data in this browser is damaged and could not be loaded. It was preserved so nothing is overwritten.";
  } else if (votesDamaged) {
    $("thread-error").textContent =
      "Saved forum vote data in this browser is damaged and was preserved. Voting is disabled until it is repaired.";
  }
  $("thread-title").tabIndex = -1; // focus target when a thread opens

  for (const id of ["forum-filter", "forum-sort", "forum-search"])
    $(id).addEventListener("input", renderThreads, { signal });
  $("thread-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      submitThread(e.target);
    },
    { signal },
  );
  $("reply-form").addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      submitReply(e.target);
    },
    { signal },
  );
  $("vote-up").addEventListener("click", () => vote(1), { signal });
  $("vote-down").addEventListener("click", () => vote(-1), { signal });
  if (typeof window !== "undefined") {
    window.addEventListener(
      "pagehide",
      (e) => {
        if (!e.persisted) listeners.abort();
      },
      { signal },
    );
  }
  renderThreads();
});
