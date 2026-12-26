// Personal AI assistant core logic (Release E).
// Pure JS (no DOM, no localStorage, no secret persistence).
// Works in browsers and in Node tests with an indexedDB global.

import { list as listDriveItems, get as getDriveItem } from "../../core/storage/drive-store.js";
import { validateRecord, EXPERIMENT_APP_IDS, SOCIAL_APP_IDS } from "../../shared/contracts/records.js";

export const MAX_EXCERPT_CHARS = 800;
export const MAX_EXCERPTS = 6;

const ELIGIBLE_RECORD_TYPES = new Set(["note", "matrix", "table", "function", "experiment"]);
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "how",
  "i",
  "in",
  "is",
  "it",
  "me",
  "my",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "was",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "with",
]);

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key)) return false;
  }
  return true;
}

function isLoopbackHostname(hostname) {
  if (typeof hostname !== "string") return false;
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower === "::1" || lower === "[::1]") return true;
  const ipv4 = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (!ipv4) return false;
  return Number(ipv4[1]) <= 255 && Number(ipv4[2]) <= 255 && Number(ipv4[3]) <= 255;
}

function validateLoopbackBaseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error("AI baseUrl must be a non-empty URL.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("AI baseUrl is not a valid URL.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("AI baseUrl must not contain embedded credentials.");
  }
  if (parsed.search || parsed.hash) {
    throw new Error("AI baseUrl must not contain query parameters or fragments.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("AI baseUrl must use http:// or https://.");
  }
  if (!isLoopbackHostname(parsed.hostname)) {
    throw new Error(
      "AI baseUrl must use an exact loopback hostname (localhost, 127.x.y.z, or [::1]).",
    );
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${cleanPath}`;
}

function validateToken(rawToken) {
  if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
    throw new Error("Bearer token is required.");
  }
  return rawToken.trim();
}

function isDeniedOrRevoked(item) {
  if (!item || typeof item !== "object") return true;
  if (item.denied === true || item.revoked === true) return true;
  if (item.access === "denied" || item.access === "revoked") return true;
  if (item.permissions && typeof item.permissions === "object") {
    if (item.permissions.read === false || item.permissions.ai === false) return true;
  }
  return false;
}

function hasTrashedAncestor(item, byId) {
  const seen = new Set();
  let current = item;
  while (current) {
    if (current.trashed) return true;
    if (!current.parentId || seen.has(current.parentId)) break;
    seen.add(current.id);
    current = byId.get(current.parentId);
  }
  return false;
}

function resolveSourceType(record) {
  if (!isPlainObject(record)) {
    throw new Error("Record must be a plain object.");
  }
  if (record.type === "journal" || SOCIAL_APP_IDS.includes(record.type)) {
    throw new Error(`Source type "${record.type}" is excluded from AI access.`);
  }
  validateRecord(record);
  if (!ELIGIBLE_RECORD_TYPES.has(record.type)) {
    throw new Error(`Source type "${record.type}" is not eligible for AI search.`);
  }
  if (record.type === "experiment") {
    const appId = record.data.appId;
    if (SOCIAL_APP_IDS.includes(appId) || !EXPERIMENT_APP_IDS.includes(appId)) {
      throw new Error(`Experiment app "${String(appId)}" is not eligible for AI search.`);
    }
    return appId === "graphs" ? "graph" : "lab";
  }
  return record.type;
}

function extractSourceText(record) {
  switch (record.type) {
    case "note":
      return record.data.text;
    case "matrix":
      return `Operation: ${record.data.op}\n${record.data.text}`;
    case "table":
      return record.data.rows.map((row) => row.join(" | ")).join("\n");
    case "function": {
      const parts = [
        `Mode: ${record.data.mode}`,
        `Ranges: ${record.data.ranges.join(", ")}`,
        ...record.data.expressions,
      ];
      if (Array.isArray(record.data.points) && record.data.points.length > 0) {
        parts.push(
          `Points: ${record.data.points.map((pt) => `(${pt.join(", ")})`).join(" ")}`,
        );
      }
      return parts.join("\n");
    }
    case "experiment":
      return `App: ${record.data.appId}\n${JSON.stringify(record.data.state, null, 2)}`;
    default:
      throw new Error(`Unsupported record type "${String(record.type)}".`);
  }
}

function tokenizeQuery(question) {
  const normalized = question.toLowerCase();
  const rawTokens = normalized.match(/[a-z0-9_]+/g) ?? [];
  const keywords = [];
  const seen = new Set();
  for (const tok of rawTokens) {
    if (tok.length < 2 && !/^\d$/.test(tok)) continue;
    if (STOP_WORDS.has(tok) || seen.has(tok)) continue;
    seen.add(tok);
    keywords.push(tok);
  }
  return { normalized, keywords };
}

function chunkExactText(text, maxChars = MAX_EXCERPT_CHARS) {
  if (typeof text !== "string" || text.length === 0) return [];
  if (text.length <= maxChars) return [text];

  const chunks = [];
  let start = 0;
  while (start < text.length) {
    const hardEnd = Math.min(start + maxChars, text.length);
    if (hardEnd === text.length) {
      const slice = text.slice(start, hardEnd);
      if (slice.trim().length > 0) chunks.push(slice);
      break;
    }

    let splitAt = -1;
    const window = text.slice(start, hardEnd);
    const lastNewline = window.lastIndexOf("\n");
    if (lastNewline >= Math.floor(maxChars * 0.4)) {
      splitAt = start + lastNewline + 1;
    } else {
      const lastSpace = window.lastIndexOf(" ");
      if (lastSpace >= Math.floor(maxChars * 0.4)) {
        splitAt = start + lastSpace + 1;
      }
    }
    if (splitAt <= start) {
      splitAt = hardEnd;
    }
    const slice = text.slice(start, splitAt);
    if (slice.trim().length > 0) {
      chunks.push(slice);
    }
    start = splitAt;
  }
  return chunks;
}

function scoreChunk(chunk, name, keywords, normalizedQuestion) {
  const lowerChunk = chunk.toLowerCase();
  const lowerName = name.toLowerCase();
  let score = 0;

  if (normalizedQuestion.length >= 3 && lowerChunk.includes(normalizedQuestion)) {
    score += 10;
  }
  for (const kw of keywords) {
    if (lowerChunk.includes(kw)) {
      score += 3;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matches = lowerChunk.match(new RegExp(`\\b${escaped}\\b`, "g"));
      if (matches) score += Math.min(matches.length, 4);
    }
    if (lowerName.includes(kw)) {
      score += 1;
    }
  }
  return score;
}

/**
 * List eligible current local Drive sources:
 * notes, matrices, tables, functions, graphs, and labs only.
 * @returns {Promise<Array<{id: string, name: string, type: string}>>}
 */
export async function listSources() {
  const items = await listDriveItems();
  const byId = new Map(items.map((item) => [item.id, item]));
  const sources = [];

  for (const item of items) {
    if (!item || item.record === null) continue;
    if (isDeniedOrRevoked(item)) continue;
    if (hasTrashedAncestor(item, byId)) continue;
    try {
      const type = resolveSourceType(item.record);
      sources.push({
        id: item.id,
        name: item.name,
        type,
      });
    } catch {
      // Skip ineligible or invalid records when listing.
    }
  }
  return sources;
}

/**
 * Search selected Drive sources for up to 6 relevant, bounded (<=800 chars) exact excerpts.
 * Always re-fetches every selected ID from local Drive and rejects denied/trashed/invalid records.
 * @param {string} question
 * @param {string[]} selectedIds
 * @returns {Promise<Array<{id: string, name: string, text: string}>>}
 */
export async function searchSources(question, selectedIds) {
  if (typeof question !== "string" || question.trim().length === 0) {
    throw new Error("Question must be a non-empty string.");
  }
  if (!Array.isArray(selectedIds)) {
    throw new TypeError("selectedIds must be an array of source IDs.");
  }
  if (selectedIds.length === 0) {
    return [];
  }

  const uniqueIds = [];
  const seenIds = new Set();
  for (const rawId of selectedIds) {
    if (typeof rawId !== "string" || rawId.trim().length === 0) {
      throw new Error("Each selected source ID must be a non-empty string.");
    }
    if (!seenIds.has(rawId)) {
      seenIds.add(rawId);
      uniqueIds.push(rawId);
    }
  }

  // Re-fetch every selected ID directly from Drive on every call.
  const fetched = await Promise.all(uniqueIds.map((id) => getDriveItem(id)));

  // Also check parent chain if any item has a parentId.
  let allById = null;
  const candidates = [];

  for (let i = 0; i < uniqueIds.length; i++) {
    const id = uniqueIds[i];
    const item = fetched[i];
    if (!item) {
      throw new Error(`Source "${id}" was not found or access was revoked.`);
    }
    if (isDeniedOrRevoked(item)) {
      throw new Error(`Access to source "${id}" is denied or revoked.`);
    }
    if (item.trashed) {
      throw new Error(`Source "${id}" is trashed.`);
    }
    if (item.parentId) {
      if (!allById) {
        const allItems = await listDriveItems();
        allById = new Map(allItems.map((entry) => [entry.id, entry]));
      }
      if (hasTrashedAncestor(item, allById)) {
        throw new Error(`Source "${id}" is inside a trashed folder.`);
      }
    }
    if (item.record === null) {
      throw new Error(`Source "${id}" is a folder, not a document.`);
    }
    resolveSourceType(item.record);
    const fullText = extractSourceText(item.record);
    candidates.push({ id: item.id, name: item.name, fullText });
  }

  const { normalized, keywords } = tokenizeQuery(question);
  const bestPerDoc = [];

  for (let docIdx = 0; docIdx < candidates.length; docIdx++) {
    const doc = candidates[docIdx];
    const chunks = chunkExactText(doc.fullText, MAX_EXCERPT_CHARS);
    let bestChunk = null;
    for (let chunkIdx = 0; chunkIdx < chunks.length; chunkIdx++) {
      const text = chunks[chunkIdx];
      const score = scoreChunk(text, doc.name, keywords, normalized);
      if (score > 0 && (!bestChunk || score > bestChunk.score)) {
        bestChunk = {
          id: doc.id,
          name: doc.name,
          text,
          score,
          docIdx,
        };
      }
    }
    if (bestChunk) {
      bestPerDoc.push(bestChunk);
    }
  }

  bestPerDoc.sort((a, b) => b.score - a.score || a.docIdx - b.docIdx);

  return bestPerDoc.slice(0, MAX_EXCERPTS).map(({ id, name, text }) => ({
    id,
    name,
    text,
  }));
}

const TUTOR_TOPICS = [
  {
    name: "dijkstra-vs-astar",
    test: (q) => q.includes("dijkstra") && (q.includes("a*") || q.includes("a star")),
    answer:
      "Dijkstra's algorithm expands the lowest-cost node from the start (f(n) = g(n)) and guarantees shortest paths for non-negative edge weights. A* adds a heuristic estimate to the goal (f(n) = g(n) + h(n)); when h(n) is admissible (never overestimates), A* is guaranteed to find an optimal path (though tie-breaking can yield a different equal-cost path) and typically explores fewer nodes when the heuristic is informative (if h(n) = 0, it behaves like Dijkstra).",
  },
  {
    name: "dijkstra",
    test: (q) => q.includes("dijkstra"),
    answer:
      "Dijkstra's algorithm finds shortest paths from a source vertex in a graph with non-negative edge weights. Using a min-priority queue, it repeatedly settles the unvisited vertex with smallest tentative distance g(n) and relaxes outgoing edges in O((V + E) log V) time.",
  },
  {
    name: "astar",
    test: (q) => /\ba\s*\*/.test(q) || q.includes("a-star") || q.includes("a star") || q.includes("heuristic"),
    answer:
      "A* search guides shortest-path exploration using f(n) = g(n) + h(n), where g(n) is the exact cost from the start and h(n) is the heuristic estimate to the goal. If h(n) is admissible (never overestimates), A* is guaranteed to return an optimal path.",
  },
  {
    name: "bfs",
    test: (q) => /\bbfs\b/.test(q) || q.includes("breadth-first") || q.includes("breadth first"),
    answer:
      "Breadth-First Search (BFS) explores a graph level by level using a FIFO queue in O(V + E) time. It guarantees the shortest path in unweighted graphs (fewest edges), but ignores edge weights.",
  },
  {
    name: "dfs",
    test: (q) => /\bdfs\b/.test(q) || q.includes("depth-first") || q.includes("depth first"),
    answer:
      "Depth-First Search (DFS) explores as far along each branch as possible before backtracking, using recursion or an explicit stack in O(V + E) time. It is used for cycle detection, topological sorting, and connected components, though it does not guarantee shortest paths.",
  },
  {
    name: "sorting",
    test: (q) =>
      /\b(sort|sorting|quicksort|quick sort|mergesort|merge sort|heapsort|heap sort|bubblesort|bubble sort|insertion sort|selection sort)\b/.test(
        q,
      ),
    answer:
      "Comparison sorts trade off simplicity, stability, and worst-case guarantees: Merge Sort (O(n log n) worst-case, O(n) space, stable), Quick Sort (O(n log n) average, O(n^2) worst-case, in-place), Heap Sort (O(n log n) worst-case, O(1) space, unstable), and Insertion/Bubble/Selection Sort (O(n^2) worst-case; Insertion Sort is O(n) on nearly sorted data).",
  },
  {
    name: "bst",
    test: (q) => /\bbst\b/.test(q) || q.includes("binary search tree"),
    answer:
      "A Binary Search Tree (BST) maintains the invariant that left-subtree keys are smaller and right-subtree keys are larger than the node's key. Search, insert, and delete take O(h) time where h is height (O(log n) when balanced, O(n) in the worst-case skewed tree).",
  },
  {
    name: "heap",
    test: (q) => /\b(min-heap|max-heap|heap|priority queue)\b/.test(q),
    answer:
      "A binary min-heap is a complete binary tree stored in an array where every parent is <= its children. Peek takes O(1), while push and pop take O(log n) time by sifting elements up or down.",
  },
  {
    name: "hash",
    test: (q) => /\b(hash|hashing|hash table|hashmap)\b/.test(q),
    answer:
      "A hash table maps keys to bucket indices via a deterministic hash function. With a good hash function and bounded load factor, lookup, insertion, and deletion run in O(1) expected time, with collisions handled by chaining or open addressing.",
  },
  {
    name: "bigo",
    test: (q) => q.includes("big-o") || q.includes("big o") || q.includes("complexity") || q.includes("asymptotic"),
    answer:
      "Big-O notation describes an upper bound on how an algorithm's time or space grows with input size n, ignoring constant factors and lower-order terms. Common classes from fastest to slowest are O(1) < O(log n) < O(n) < O(n log n) < O(n^2) < O(2^n).",
  },
  {
    name: "regex",
    test: (q) => /\b(regex|regular expression)\b/.test(q),
    answer:
      "Regular expressions describe string patterns using literals, character classes ([a-z], \\d), anchors (^, $), groups ((...)), and quantifiers (*, +, ?, {m,n}). Greedy quantifiers match as much as possible, whereas lazy quantifiers (*?, +?) match as little as possible.",
  },
  {
    name: "matrix",
    test: (q) => /\b(rref|matrix|matrices|determinant|eigenvalue|eigenvector|inverse|gaussian)\b/.test(q),
    answer:
      "Reduced Row Echelon Form (RREF) uses elementary row operations (swap, scale, row-add) to solve linear systems [A|b], compute rank, and find matrix inverses. A square matrix is invertible iff its determinant is nonzero (equivalently, its RREF is the identity matrix I).",
  },
  {
    name: "calculus",
    test: (q) => /\b(derivative|integral|limit|calculus|asymptote|plotter)\b/.test(q),
    answer:
      "In single-variable calculus, the derivative f'(x) measures instantaneous rate of change (slope of the tangent line), while the definite integral accumulates signed area under f(x) over [a, b]. Vertical asymptotes occur where denominators approach zero while numerators remain nonzero.",
  },
];

/**
 * Deterministic offline tutor for Christopia math & CS topics.
 * Returns explicit uncertainty for unknown or unsupported questions.
 * @param {string} question
 * @returns {string}
 */
export function offlineTutor(question) {
  if (typeof question !== "string" || question.trim().length === 0) {
    return "I'm not sure what you'd like to study—please provide a math or algorithm question.";
  }
  const normalized = question.toLowerCase();
  for (const topic of TUTOR_TOPICS) {
    if (topic.test(normalized)) {
      return topic.answer;
    }
  }
  return "I'm running in offline tutor mode and I'm uncertain about that question because it falls outside my built-in math and algorithm topics (sorting, BSTs, heaps, hashing, BFS, DFS, Dijkstra, A*, Big-O, regex, matrices/RREF, and calculus). Connect to the local Home AI service for broader or document-grounded answers.";
}

const SERVER_SOURCE_BACKED_REFUSAL =
  "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.";

function extractInlineCitationIds(answer) {
  const ids = new Set();
  const citeRe = /\b(?:cite|source|src):([A-Za-z0-9_.-]{1,128})\b/gi;
  let match;
  while ((match = citeRe.exec(answer)) !== null) {
    ids.add(match[1]);
  }
  return ids;
}

/**
 * Query the local Home AI service (POST /ai) with bearer auth over exact loopback http/https only.
 * Enforces no redirects, no-store cache, no secret persistence, and strict citation integrity.
 * @param {{
 *   baseUrl: string,
 *   token: string,
 *   question: string,
 *   excerpts?: Array<{id: string, text: string}>,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch
 * }} params
 * @returns {Promise<{answer: string, citations: string[]}>}
 */
export async function askModel(params) {
  if (!isPlainObject(params)) {
    throw new TypeError("askModel requires an options object.");
  }
  const {
    baseUrl,
    token,
    question,
    excerpts = [],
    signal,
    fetchImpl = globalThis.fetch,
  } = params;

  const normalizedBaseUrl = validateLoopbackBaseUrl(baseUrl);
  const cleanToken = validateToken(token);
  if (typeof question !== "string" || question.trim().length === 0) {
    throw new Error("Question must be a non-empty string.");
  }
  const cleanQuestion = question.trim();

  if (!Array.isArray(excerpts)) {
    throw new TypeError("excerpts must be an array.");
  }
  if (excerpts.length > MAX_EXCERPTS) {
    throw new Error(`At most ${MAX_EXCERPTS} excerpts may be sent to /ai.`);
  }

  const normalizedExcerpts = excerpts.map((entry, idx) => {
    if (!isPlainObject(entry)) {
      throw new TypeError(`Excerpt ${idx} must be a plain object.`);
    }
    if (typeof entry.id !== "string" || entry.id.trim().length === 0) {
      throw new Error(`Excerpt ${idx} must have a non-empty string id.`);
    }
    if (typeof entry.text !== "string" || entry.text.trim().length === 0) {
      throw new Error(`Excerpt ${idx} must have a non-empty string text.`);
    }
    if (entry.text.length > MAX_EXCERPT_CHARS) {
      throw new Error(`Excerpt ${idx} exceeds ${MAX_EXCERPT_CHARS} characters.`);
    }
    return { id: entry.id, text: entry.text };
  });

  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch API is unavailable.");
  }

  const res = await fetchImpl(`${normalizedBaseUrl}/ai`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cleanToken}`,
    },
    body: JSON.stringify({
      question: cleanQuestion,
      excerpts: normalizedExcerpts,
    }),
    redirect: "error",
    cache: "no-store",
    signal,
  });

  if (res.redirected || (res.status >= 300 && res.status < 400)) {
    throw new Error("Redirects are not allowed.");
  }
  if (!res.ok) {
    throw new Error(`AI request failed (HTTP ${res.status}).`);
  }

  const payload = await res.json();
  if (!isPlainObject(payload)) {
    throw new Error("AI response must be a plain JSON object.");
  }
  if (payload.unsupported === true || payload.supported === false) {
    throw new Error("AI response refused: unsupported source claims.");
  }
  if (Array.isArray(payload.unsupportedClaims) && payload.unsupportedClaims.length > 0) {
    throw new Error("AI response refused: unsupported source claims.");
  }
  if (typeof payload.answer !== "string" || payload.answer.trim().length === 0) {
    throw new Error("AI response must include a non-empty answer string.");
  }

  const grounded = normalizedExcerpts.length > 0;
  const selectedIds = new Set(normalizedExcerpts.map((e) => e.id));
  const hasCitationsArray = Array.isArray(payload.citations);

  if (payload.citations !== undefined && !hasCitationsArray) {
    throw new Error("AI response citations must be an array of strings.");
  }
  const rawCitations = payload.citations ?? [];
  const uniqueCitations = [];
  const seenCitations = new Set();

  for (const cid of rawCitations) {
    if (typeof cid !== "string" || cid.trim().length === 0) {
      throw new Error("AI response contains an invalid citation ID.");
    }
    if (!selectedIds.has(cid)) {
      throw new Error(`AI response cited unselected source "${cid}".`);
    }
    if (!seenCitations.has(cid)) {
      seenCitations.add(cid);
      uniqueCitations.push(cid);
    }
  }

  const trimmedAnswer = payload.answer.trim();
  const isServerRefusal =
    grounded &&
    hasCitationsArray &&
    uniqueCitations.length === 0 &&
    trimmedAnswer === SERVER_SOURCE_BACKED_REFUSAL;

  if (grounded && uniqueCitations.length === 0 && !isServerRefusal) {
    throw new Error("AI response is missing citations in grounded mode.");
  }

  const inlineIds = extractInlineCitationIds(payload.answer);
  for (const inlineId of inlineIds) {
    if (!selectedIds.has(inlineId)) {
      throw new Error(`AI answer referenced unselected source "${inlineId}".`);
    }
  }

  return {
    answer: trimmedAnswer,
    citations: uniqueCitations,
  };
}
