// Interactive offline tutor & guided practice engine for Christopia (Algorithms & Math).
// Pure JS (no DOM, no storage, no network calls). Works in browsers and Node tests.

export const TUTOR_TOPICS = Object.freeze([
  { id: "all", label: "All Topics (Algorithms & Math)", category: "all" },
  { id: "sorting", label: "Algorithms: Sorting & Stability", category: "algorithms" },
  { id: "graphs", label: "Algorithms: BFS, DFS, Dijkstra & A*", category: "algorithms" },
  { id: "structures", label: "Algorithms: BST, Heap & Hashing", category: "algorithms" },
  { id: "bigo", label: "Algorithms: Big-O & Complexity", category: "algorithms" },
  { id: "matrices", label: "Math: Matrices, Determinants & RREF", category: "math" },
  { id: "calculus", label: "Math: Derivatives, Integrals & Limits", category: "math" },
]);

function normalizeText(raw) {
  return String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\s+/g, " ");
}

function normalizeBigO(raw) {
  let s = normalizeText(raw)
    .replace(/\*/g, "")
    .replace(/\s+/g, "");
  if (s.startsWith("o(") && s.endsWith(")")) {
    s = s.slice(2, -1);
  }
  return s.replace(/[()]/g, "");
}

function parseNumeric(raw) {
  const s = normalizeText(raw).replace(/\s+/g, "");
  if (!s) return Number.NaN;
  const fracMatch = /^([+-]?\d+(?:\.\d+)?)\/([+-]?\d+(?:\.\d+)?)$/.exec(s);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den === 0) return Number.NaN;
    return num / den;
  }
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) {
    return Number(s);
  }
  return Number.NaN;
}

function makeBigOChecker(acceptedForms) {
  const normalizedSet = new Set(acceptedForms.map(normalizeBigO));
  return (raw) => normalizedSet.has(normalizeBigO(raw));
}

function makeNumberChecker(target, tolerance = 1e-6) {
  return (raw) => {
    const val = parseNumeric(raw);
    return Number.isFinite(val) && Math.abs(val - target) <= tolerance;
  };
}

function makeAliasChecker(aliases) {
  const normalizedSet = new Set(aliases.map((a) => normalizeText(a).replace(/[-_]/g, " ")));
  return (raw) => {
    const cleaned = normalizeText(raw).replace(/[-_]/g, " ").replace(/[.,!?]+$/g, "");
    return normalizedSet.has(cleaned);
  };
}

const TUTOR_PROBLEMS = [
  // --- Sorting ---
  {
    id: "sorting-1",
    topic: "sorting",
    category: "algorithms",
    title: "Merge Sort Worst-Case Time",
    prompt: "What is the worst-case time complexity of Merge Sort on an array of n elements?",
    placeholder: "e.g. O(n log n)",
    hints: [
      "Merge Sort splits the array in half at each level of recursion, creating log2(n) levels.",
      "Each level merges all n elements in linear O(n) time.",
    ],
    answer: "O(n log n)",
    explanation:
      "Merge Sort divides the input into halves recursively (O(log n) levels) and merges n elements per level (O(n) work), giving O(n log n) worst-case time.",
    check: makeBigOChecker(["O(n log n)", "n log n", "O(n*log n)", "O(n log2 n)"]),
  },
  {
    id: "sorting-2",
    topic: "sorting",
    category: "algorithms",
    title: "Quick Sort Worst-Case Time",
    prompt:
      "What is the worst-case time complexity of standard Quick Sort (for example, when picking the smallest element as pivot every time)?",
    placeholder: "e.g. O(n^2)",
    hints: [
      "An unbalanced partition leaves subproblems of size 0 and n - 1.",
      "Summing n + (n - 1) + ... + 1 gives a quadratic bound.",
    ],
    answer: "O(n^2)",
    explanation:
      "When pivots repeatedly produce maximally unbalanced partitions (size 0 and n - 1), Quick Sort performs n + (n - 1) + ... + 1 = Theta(n^2) comparisons.",
    check: makeBigOChecker(["O(n^2)", "n^2", "O(n*n)"]),
  },
  {
    id: "sorting-3",
    topic: "sorting",
    category: "algorithms",
    title: "In-Place & Stable Sort Check",
    prompt:
      "Which O(n^2) worst-case comparison sort runs in O(n) time on an already-sorted array and is stable: Insertion Sort or Selection Sort?",
    placeholder: "e.g. Insertion Sort",
    hints: [
      "One of them only shifts elements while the current key is smaller than its left neighbor.",
      "Selection Sort always scans the remaining suffix even if the array is already sorted.",
    ],
    answer: "Insertion Sort",
    explanation:
      "Insertion Sort checks each element against its predecessor; on an already-sorted array, the inner loop terminates immediately, taking O(n) time, and equal keys keep their original relative order (stable).",
    check: makeAliasChecker(["insertion sort", "insertion"]),
  },

  // --- Graphs ---
  {
    id: "graphs-1",
    topic: "graphs",
    category: "algorithms",
    title: "Unweighted Shortest Path",
    prompt:
      "Which graph traversal guarantees the shortest path (fewest edges) in an unweighted graph: BFS or DFS?",
    placeholder: "e.g. BFS",
    hints: [
      "Think about which traversal explores vertices in increasing order of distance (levels) from the source.",
      "A FIFO queue visits all distance-k vertices before any distance-(k+1) vertex.",
    ],
    answer: "BFS",
    explanation:
      "Breadth-First Search (BFS) uses a FIFO queue to explore vertices level by level, so the first time it reaches a vertex in an unweighted graph is via a minimum-edge path.",
    check: makeAliasChecker(["bfs", "breadth first search", "breadth first"]),
  },
  {
    id: "graphs-2",
    topic: "graphs",
    category: "algorithms",
    title: "A* with Zero Heuristic",
    prompt:
      "If A* search uses heuristic h(n) = 0 for every node n, which classic shortest-path algorithm does it behave like?",
    placeholder: "e.g. Dijkstra",
    hints: [
      "In A*, the priority key is f(n) = g(n) + h(n).",
      "When h(n) = 0, the priority key simplifies to f(n) = g(n), the exact distance from start.",
    ],
    answer: "Dijkstra",
    explanation:
      "With h(n) = 0, A* sets f(n) = g(n) + 0 = g(n), expanding the unsettled vertex with smallest exact path cost from the start—identical to Dijkstra's algorithm.",
    check: makeAliasChecker(["dijkstra", "dijkstras", "dijkstra's", "dijkstra's algorithm"]),
  },
  {
    id: "graphs-3",
    topic: "graphs",
    category: "algorithms",
    title: "BFS / DFS Time Complexity",
    prompt:
      "Using an adjacency list representation for a graph with V vertices and E edges, what is the time complexity of BFS?",
    placeholder: "e.g. O(V + E)",
    hints: [
      "Each vertex is enqueued and dequeued at most once.",
      "Each edge is examined at most twice (once per endpoint in an undirected graph).",
    ],
    answer: "O(V + E)",
    explanation:
      "With adjacency lists, BFS visits each reachable vertex once (O(V)) and scans its incident edges once (O(E)), giving O(V + E) total time.",
    check: makeBigOChecker(["O(V + E)", "V + E", "O(E + V)", "E + V"]),
  },

  // --- Data Structures ---
  {
    id: "structures-1",
    topic: "structures",
    category: "algorithms",
    title: "Min-Heap Peek Complexity",
    prompt: "What is the worst-case time complexity to read (peek) the minimum element of a binary min-heap of size n?",
    placeholder: "e.g. O(1)",
    hints: [
      "Where is the minimum key always stored in a min-heap?",
      "The root of the heap is at array index 0.",
    ],
    answer: "O(1)",
    explanation:
      "In a binary min-heap, every parent is <= its children, so the minimum element is always at the root (index 0) and can be read in O(1) time.",
    check: makeBigOChecker(["O(1)", "1"]),
  },
  {
    id: "structures-2",
    topic: "structures",
    category: "algorithms",
    title: "Balanced BST Search Time",
    prompt: "What is the worst-case search time complexity in a balanced Binary Search Tree (BST) with n nodes?",
    placeholder: "e.g. O(log n)",
    hints: [
      "Each comparison eliminates half of the remaining subtree.",
      "A balanced BST has height proportional to log2(n).",
    ],
    answer: "O(log n)",
    explanation:
      "Search in a BST takes O(h) time where h is the tree height. When balanced, h = O(log n), so search runs in O(log n) worst-case time.",
    check: makeBigOChecker(["O(log n)", "log n", "O(log2 n)"]),
  },
  {
    id: "structures-3",
    topic: "structures",
    category: "algorithms",
    title: "Hash Table Expected Lookup",
    prompt:
      "With a uniform hash function and bounded load factor, what is the expected time complexity of a hash table lookup?",
    placeholder: "e.g. O(1)",
    hints: [
      "A bounded load factor keeps the expected number of items per bucket constant.",
      "Computing the bucket index and scanning a constant-size bucket does not grow with n.",
    ],
    answer: "O(1)",
    explanation:
      "When the load factor n/m is bounded by a constant and keys hash uniformly, the expected bucket chain length is O(1), so lookup takes O(1) expected time.",
    check: makeBigOChecker(["O(1)", "1"]),
  },

  // --- Big-O ---
  {
    id: "bigo-1",
    topic: "bigo",
    category: "algorithms",
    title: "Nested Halving Loop Complexity",
    prompt:
      "An outer loop runs n times, and for each iteration an inner loop halves a counter j = n; j > 1; j = floor(j / 2). What is the Big-O time complexity?",
    placeholder: "e.g. O(n log n)",
    hints: [
      "How many times can you divide n by 2 before reaching 1?",
      "Multiply the outer loop count (n) by the inner loop count (log n).",
    ],
    answer: "O(n log n)",
    explanation:
      "The outer loop executes n times and the inner halving loop executes O(log n) times per outer iteration, yielding O(n log n) total work.",
    check: makeBigOChecker(["O(n log n)", "n log n", "O(n*log n)"]),
  },
  {
    id: "bigo-2",
    topic: "bigo",
    category: "algorithms",
    title: "Dominant Term Simplification",
    prompt: "Simplify the runtime T(n) = 5n^2 + 100n log n + 42 to tight Big-O notation.",
    placeholder: "e.g. O(n^2)",
    hints: [
      "Drop constant coefficients and lower-order terms as n -> infinity.",
      "Compare n^2 versus n log n: which grows faster?",
    ],
    answer: "O(n^2)",
    explanation:
      "Since n^2 dominates n log n and constants are dropped in asymptotic notation, 5n^2 + 100n log n + 42 = O(n^2).",
    check: makeBigOChecker(["O(n^2)", "n^2", "O(n*n)"]),
  },
  {
    id: "bigo-3",
    topic: "bigo",
    category: "algorithms",
    title: "Binary Search Complexity",
    prompt: "What is the worst-case time complexity of binary search on a sorted array of n elements?",
    placeholder: "e.g. O(log n)",
    hints: [
      "Each step compares the middle element and discards half of the remaining range.",
      "The search interval shrinks from n to n/2, n/4, ..., 1.",
    ],
    answer: "O(log n)",
    explanation:
      "Binary search halves the search interval at each comparison, finishing in at most floor(log2(n)) + 1 steps, which is O(log n).",
    check: makeBigOChecker(["O(log n)", "log n", "O(log2 n)"]),
  },

  // --- Matrices & RREF ---
  {
    id: "matrices-1",
    topic: "matrices",
    category: "math",
    title: "2x2 Determinant",
    prompt: "Compute the determinant of the 2x2 matrix [[4, 2], [3, 5]].",
    placeholder: "e.g. 14",
    hints: [
      "For [[a, b], [c, d]], the determinant is ad - bc.",
      "Compute (4 * 5) - (2 * 3).",
    ],
    answer: "14",
    explanation: "det([[4, 2], [3, 5]]) = (4)(5) - (2)(3) = 20 - 6 = 14.",
    check: makeNumberChecker(14),
  },
  {
    id: "matrices-2",
    topic: "matrices",
    category: "math",
    title: "Invertibility & Determinant",
    prompt: "For what value of k is the matrix [[2, 4], [3, k]] NOT invertible?",
    placeholder: "e.g. 6",
    hints: [
      "A square matrix is non-invertible (singular) when its determinant equals 0.",
      "Set 2k - (4 * 3) = 0 and solve for k.",
    ],
    answer: "6",
    explanation:
      "A 2x2 matrix is singular iff its determinant is 0: 2k - 12 = 0 => k = 6 (the second row becomes 1.5 times the first row).",
    check: makeNumberChecker(6),
  },
  {
    id: "matrices-3",
    topic: "matrices",
    category: "math",
    title: "Rank from RREF",
    prompt:
      "After row reduction, a 3x4 matrix has RREF [[1, 0, 2, 0], [0, 1, -1, 0], [0, 0, 0, 1]]. What is its rank?",
    placeholder: "e.g. 3",
    hints: [
      "The rank of a matrix equals the number of pivot (leading 1) rows in its RREF.",
      "Count how many rows have a leading 1.",
    ],
    answer: "3",
    explanation:
      "All 3 rows contain a leading 1 (in columns 1, 2, and 4), so there are 3 pivots and the matrix has rank 3.",
    check: makeNumberChecker(3),
  },

  // --- Calculus & Limits ---
  {
    id: "calculus-1",
    topic: "calculus",
    category: "math",
    title: "Power Rule Derivative",
    prompt: "Let f(x) = 3x^2 - 4x + 7. Evaluate the derivative f'(2).",
    placeholder: "e.g. 8",
    hints: [
      "Apply the power rule: d/dx(x^k) = k * x^(k-1), so f'(x) = 6x - 4.",
      "Substitute x = 2 into 6x - 4.",
    ],
    answer: "8",
    explanation: "f'(x) = 6x - 4, so f'(2) = 6(2) - 4 = 12 - 4 = 8.",
    check: makeNumberChecker(8),
  },
  {
    id: "calculus-2",
    topic: "calculus",
    category: "math",
    title: "Definite Integral",
    prompt: "Compute the definite integral of f(x) = 3x^2 from x = 0 to x = 2.",
    placeholder: "e.g. 8",
    hints: [
      "Find an antiderivative F(x) of 3x^2: F(x) = x^3.",
      "Evaluate F(2) - F(0) = 2^3 - 0^3.",
    ],
    answer: "8",
    explanation:
      "An antiderivative of 3x^2 is F(x) = x^3. By the Fundamental Theorem of Calculus, F(2) - F(0) = 8 - 0 = 8.",
    check: makeNumberChecker(8),
  },
  {
    id: "calculus-3",
    topic: "calculus",
    category: "math",
    title: "Vertical Asymptote Location",
    prompt: "At what x-value does g(x) = (x + 1) / (x - 3) have a vertical asymptote?",
    placeholder: "e.g. 3",
    hints: [
      "A vertical asymptote occurs where the denominator is 0 and the numerator is nonzero.",
      "Solve x - 3 = 0 and verify x + 1 != 0 there.",
    ],
    answer: "3",
    explanation:
      "The denominator x - 3 = 0 at x = 3, while the numerator is 3 + 1 = 4 != 0, so g(x) has a vertical asymptote at x = 3.",
    check: makeNumberChecker(3),
  },
];

const TOPIC_MAP = new Map(TUTOR_TOPICS.map((t) => [t.id, t]));
const PROBLEM_MAP = new Map(TUTOR_PROBLEMS.map((p) => [p.id, p]));

export function getCanonicalTutorSolution(problemOrId) {
  const id =
    typeof problemOrId === "string"
      ? problemOrId
      : problemOrId && typeof problemOrId === "object" && typeof problemOrId.id === "string"
        ? problemOrId.id
        : "";
  if (!id) return null;
  const problem = PROBLEM_MAP.get(id);
  if (!problem) return null;
  return {
    id: problem.id,
    title: problem.title,
    answer: problem.answer,
    explanation: problem.explanation,
  };
}

export function listTutorTopics() {
  return TUTOR_TOPICS.map((t) => ({ ...t }));
}

export function getProblemsForTopic(topicId = "all") {
  if (typeof topicId !== "string" || !TOPIC_MAP.has(topicId)) {
    throw new Error(`Unknown tutor topic "${String(topicId)}".`);
  }
  const filtered =
    topicId === "all"
      ? TUTOR_PROBLEMS
      : TUTOR_PROBLEMS.filter((problem) => problem.topic === topicId);
  return filtered.map((p) => ({
    id: p.id,
    topic: p.topic,
    category: p.category,
    title: p.title,
    prompt: p.prompt,
    placeholder: p.placeholder,
    hints: [...p.hints],
    answer: p.answer,
    explanation: p.explanation,
  }));
}

/**
 * Create a deterministic local interactive tutor session.
 * Handles topic selection, progressive hints, local answer checking, and advancing problems.
 */
export function createTutorSession({ topic = "all" } = {}) {
  if (typeof topic !== "string" || !TOPIC_MAP.has(topic)) {
    throw new Error(`Unknown tutor topic "${String(topic)}".`);
  }

  let currentTopic = topic;
  let problems = getProblemsForTopicInternal(currentTopic);
  let problemIndex = 0;
  let hintsRevealed = 0;
  let attempts = 0;
  let solved = false;
  let solvedCount = 0;
  let streak = 0;
  let lastFeedback = "";
  let lastResult = null; // "correct" | "incorrect" | null
  let solutionRevealed = false;

  function getProblemsForTopicInternal(tid) {
    return tid === "all"
      ? TUTOR_PROBLEMS
      : TUTOR_PROBLEMS.filter((p) => p.topic === tid);
  }

  function currentProblem() {
    return problems[problemIndex];
  }

  function resetProblemState() {
    hintsRevealed = 0;
    attempts = 0;
    solved = false;
    lastFeedback = "";
    lastResult = null;
    solutionRevealed = false;
  }

  function getState() {
    const p = currentProblem();
    return {
      topic: currentTopic,
      problemCount: problems.length,
      problemIndex,
      problem: {
        id: p.id,
        topic: p.topic,
        category: p.category,
        title: p.title,
        prompt: p.prompt,
        placeholder: p.placeholder,
        totalHints: p.hints.length,
      },
      hintsRevealed,
      hints: p.hints.slice(0, hintsRevealed),
      hasMoreHints: hintsRevealed < p.hints.length,
      attempts,
      solved,
      solutionRevealed,
      solvedCount,
      streak,
      lastFeedback,
      lastResult,
    };
  }

  function setTopic(nextTopic) {
    if (typeof nextTopic !== "string" || !TOPIC_MAP.has(nextTopic)) {
      throw new Error(`Unknown tutor topic "${String(nextTopic)}".`);
    }
    currentTopic = nextTopic;
    problems = getProblemsForTopicInternal(currentTopic);
    problemIndex = 0;
    resetProblemState();
    return getState();
  }

  function nextHint() {
    const p = currentProblem();
    if (hintsRevealed >= p.hints.length) {
      return {
        hint: null,
        hintsRevealed,
        totalHints: p.hints.length,
        hasMoreHints: false,
      };
    }
    const hint = p.hints[hintsRevealed];
    hintsRevealed += 1;
    return {
      hint,
      hintsRevealed,
      totalHints: p.hints.length,
      hasMoreHints: hintsRevealed < p.hints.length,
    };
  }

  function submitAnswer(rawAnswer) {
    const trimmed = typeof rawAnswer === "string" ? rawAnswer.trim() : "";
    if (!trimmed) {
      return {
        valid: false,
        correct: false,
        feedback: "Please enter an answer before checking.",
        explanation: "",
        solution: null,
        attempts,
        solved,
        streak,
      };
    }

    const p = currentProblem();
    attempts += 1;
    const correct = Boolean(p.check(trimmed));

    if (correct) {
      if (!solved) {
        solved = true;
        solvedCount += 1;
        streak += 1;
      }
      lastResult = "correct";
      lastFeedback = `Correct! ${p.explanation}`;
      return {
        valid: true,
        correct: true,
        feedback: lastFeedback,
        explanation: p.explanation,
        solution: p.answer,
        attempts,
        solved,
        streak,
      };
    }

    streak = 0;
    lastResult = "incorrect";
    const hintNudge =
      hintsRevealed < p.hints.length
        ? "Try using Hint for a step-by-step nudge, or revise your answer."
        : `Review the hints above and try again (expected format: ${p.placeholder}).`;
    lastFeedback = `Not quite yet for "${p.title}". ${hintNudge}`;
    return {
      valid: true,
      correct: false,
      feedback: lastFeedback,
      explanation: "",
      solution: null,
      attempts,
      solved,
      streak,
    };
  }

  function nextProblem() {
    if (problems.length > 1) {
      problemIndex = (problemIndex + 1) % problems.length;
    }
    resetProblemState();
    return getState();
  }

  function revealSolution() {
    const p = currentProblem();
    const canonical = p ? getCanonicalTutorSolution(p.id) : null;
    if (!p || !canonical) {
      return { ok: false };
    }
    solutionRevealed = true;
    return {
      ok: true,
      id: p.id,
      topic: p.topic,
      answer: canonical.answer,
      explanation: canonical.explanation,
    };
  }

  function isSolutionRevealed() {
    return solutionRevealed;
  }

  return {
    getState,
    setTopic,
    nextHint,
    submitAnswer,
    nextProblem,
    revealSolution,
    isSolutionRevealed,
  };
}

/**
 * Build a concise, framing-free Drive search/grounding query for a tutor problem.
 * Never includes prompt framing or built-in solutions.
 */
export function buildTutorDriveQuery(problem) {
  if (!problem || typeof problem !== "object" || typeof problem.prompt !== "string") {
    throw new Error("A valid tutor problem is required to build a Drive query.");
  }
  const title = typeof problem.title === "string" ? problem.title.trim() : "";
  const prompt = problem.prompt.trim();
  return title ? `${title}: ${prompt}` : prompt;
}

/**
 * Build a bounded prompt for querying the local Home AI for an explanation only (no Drive sources).
 * Includes the canonical built-in answer and explanation by problem ID when available,
 * and instructs the model not to grade the student's attempt.
 * Never bypasses opt-in or source safeguards (callers must still run searchSources + askModel).
 */
export function buildTutorExplanationPrompt(
  problem,
  { userAnswer = "", hintsRevealed = 0, solved = false } = {},
) {
  if (!problem || typeof problem !== "object" || typeof problem.prompt !== "string") {
    throw new Error("A valid tutor problem is required to build an explanation prompt.");
  }
  const canonical = getCanonicalTutorSolution(problem);
  const parts = [
    `Explain the underlying concept and step-by-step reasoning for this practice problem (${problem.title || problem.id || "Practice"}):`,
    problem.prompt,
  ];
  if (canonical) {
    parts.push(`Authoritative built-in answer: ${canonical.answer}`);
    parts.push(`Authoritative built-in explanation: ${canonical.explanation}`);
  }
  const cleanAnswer = typeof userAnswer === "string" ? userAnswer.trim() : "";
  if (cleanAnswer) {
    parts.push(`Student attempt: ${cleanAnswer.slice(0, 120)}`);
  }
  if (solved) {
    parts.push("The student already solved it; give a clear conceptual recap.");
  } else if (hintsRevealed > 0) {
    parts.push(`The student has viewed ${hintsRevealed} hint(s); explain the method clearly without skipping steps.`);
  } else {
    parts.push("Explain the method clearly and concisely.");
  }
  if (canonical) {
    parts.push(
      "Use the authoritative built-in answer and explanation above as ground truth; do not contradict them and do not grade the student's attempt.",
    );
  } else {
    parts.push("Do not grade the student's attempt.");
  }
  return parts.join("\n");
}
