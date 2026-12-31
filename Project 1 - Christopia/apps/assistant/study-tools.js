// Contextual handoff mappings between Christopia tutor topics/queries and canonical interactive tools.
// Pure module: imports ONLY { TOOLS } from ../../shared/contracts/tools.js.

import { TOOLS } from "../../shared/contracts/tools.js";

const TOOL_BY_ID = new Map(TOOLS.map((tool) => [tool.id, tool]));

function makeToolEntry(toolId, workedExample, copyText) {
  const tool = TOOL_BY_ID.get(toolId);
  if (!tool) {
    throw new Error(`Unknown tool catalog entry "${toolId}".`);
  }
  return {
    toolId: tool.id,
    name: tool.name,
    href: tool.href,
    summary: tool.summary,
    workedExample,
    copyText,
  };
}

const PROBLEM_CUSTOM_EXAMPLES = new Map([
  [
    "sorting-1",
    {
      sorting: {
        workedExample:
          "Load [8, 3, 5, 1, 9, 2] in Merge Sort to trace log2(n) split levels and O(n) merges.",
        copyText: "8, 3, 5, 1, 9, 2",
      },
    },
  ],
  [
    "sorting-2",
    {
      sorting: {
        workedExample:
          "Run Quick Sort on an already-sorted input [1, 2, 3, 4, 5, 6] to inspect unbalanced pivot splits.",
        copyText: "1, 2, 3, 4, 5, 6",
      },
    },
  ],
  [
    "sorting-3",
    {
      sorting: {
        workedExample:
          "Compare Insertion Sort vs Selection Sort on [1, 2, 3, 4, 5] to verify O(n) adaptive passes.",
        copyText: "1, 2, 3, 4, 5",
      },
    },
  ],
  [
    "graphs-1",
    {
      graphs: {
        workedExample:
          "Draw a small maze on the grid and run BFS to verify minimum-edge path discovery.",
        copyText: "BFS unweighted shortest path",
      },
    },
  ],
  [
    "graphs-2",
    {
      graphs: {
        workedExample:
          "Switch between Dijkstra and A* (with zero vs Manhattan heuristic) on the same obstacle grid.",
        copyText: "A* with h(n) = 0 equals Dijkstra",
      },
    },
  ],
  [
    "structures-1",
    {
      structures: {
        workedExample:
          "Insert [12, 4, 19, 2, 9] into the binary min-heap and confirm index 0 always holds the min.",
        copyText: "12, 4, 19, 2, 9",
      },
    },
  ],
  [
    "structures-2",
    {
      structures: {
        workedExample:
          "Insert [10, 5, 15, 2, 7, 12, 18] into a balanced BST and trace O(log n) search depth.",
        copyText: "10, 5, 15, 2, 7, 12, 18",
      },
    },
  ],
  [
    "matrices-1",
    {
      matrix: {
        workedExample:
          "Enter [[4, 2], [3, 5]] to verify det = 4*5 - 2*3 = 14 step by step.",
        copyText: "4 2\n3 5",
      },
    },
  ],
  [
    "matrices-2",
    {
      matrix: {
        workedExample:
          "Test [[2, 4], [3, 6]] in Matrix Lab to confirm det = 0 and singular RREF.",
        copyText: "2 4\n3 6",
      },
    },
  ],
  [
    "matrices-3",
    {
      matrix: {
        workedExample:
          "Inspect [[1, 0, 2, 0], [0, 1, -1, 0], [0, 0, 0, 1]] and count the 3 pivot rows.",
        copyText: "1 0 2 0\n0 1 -1 0\n0 0 0 1",
      },
    },
  ],
  [
    "calculus-1",
    {
      plotter: {
        workedExample:
          "Plot y = 3*x^2 - 4*x + 7 alongside tangent slope 8 at x = 2.",
        copyText: "3*x^2 - 4*x + 7",
      },
    },
  ],
  [
    "calculus-2",
    {
      plotter: {
        workedExample:
          "Plot y = 3*x^2 over [0, 2] to inspect the region whose area equals 2^3 - 0^3 = 8.",
        copyText: "3*x^2",
      },
    },
  ],
  [
    "calculus-3",
    {
      plotter: {
        workedExample:
          "Plot y = (x + 1) / (x - 3) over [-2, 8] to inspect the vertical asymptote at x = 3.",
        copyText: "(x + 1) / (x - 3)",
      },
    },
  ],
]);

const TOPIC_TOOL_SPECS = new Map([
  [
    "sorting",
    [
      {
        toolId: "sorting",
        workedExample:
          "Step through Merge Sort, Quick Sort, and Insertion Sort on [5, 2, 8, 1, 2] to observe comparisons and stability.",
        copyText: "5, 2, 8, 1, 2",
      },
      {
        toolId: "bigo",
        workedExample:
          "Compare n*log2(n) against n^2 across input sizes to visualize worst-case vs average-case scaling.",
        copyText: "n log n vs n^2",
      },
    ],
  ],
  [
    "graphs",
    [
      {
        toolId: "graphs",
        workedExample:
          "Place obstacles on a grid and compare BFS, DFS, Dijkstra, and A* node expansions.",
        copyText: "BFS vs Dijkstra vs A*",
      },
      {
        toolId: "bigo",
        workedExample:
          "Inspect O(V + E) scaling for adjacency-list graph traversals.",
        copyText: "O(V + E)",
      },
    ],
  ],
  [
    "structures",
    [
      {
        toolId: "structures",
        workedExample:
          "Animate operations on Min-Heaps, Balanced BSTs, and Hash Tables with sample keys [15, 6, 23, 4, 9].",
        copyText: "15, 6, 23, 4, 9",
      },
      {
        toolId: "bigo",
        workedExample:
          "Contrast O(1) heap peek and hash lookup against O(log n) tree height.",
        copyText: "O(1) vs O(log n)",
      },
    ],
  ],
  [
    "bigo",
    [
      {
        toolId: "bigo",
        workedExample:
          "Plot O(1), O(log n), O(n), O(n log n), and O(n^2) growth curves side by side.",
        copyText: "5*n^2 + 100*n*log(n) + 42",
      },
      {
        toolId: "plotter",
        workedExample:
          "Graph 5*x^2 + 100*x*log(x) and x^2 to compare dominant asymptotic terms.",
        copyText: "5*x^2 + 100*x*log(x) + 42",
      },
    ],
  ],
  [
    "matrices",
    [
      {
        toolId: "matrix",
        workedExample:
          "Run row-by-row RREF, determinant, and inverse checks on [[4, 2], [3, 5]].",
        copyText: "4 2\n3 5",
      },
      {
        toolId: "math-lab",
        workedExample:
          "Visualize 2D linear transformations and see how det = 0 collapses area.",
        copyText: "4 2\n3 5",
      },
    ],
  ],
  [
    "calculus",
    [
      {
        toolId: "plotter",
        workedExample:
          "Graph f(x) = 3*x^2 - 4*x + 7 or rational functions like (x + 1)/(x - 3) to verify slopes and asymptotes.",
        copyText: "3*x^2 - 4*x + 7",
      },
      {
        toolId: "latex",
        workedExample:
          "Typeset derivatives, definite integrals, and limit steps cleanly in LaTeX.",
        copyText: "\\int_0^2 3x^2\\,dx = 8",
      },
    ],
  ],
]);

const QUERY_TOOL_RULES = [
  {
    test: (q) =>
      /\b(rref|matrix|matrices|determinant|eigenvalue|eigenvector|inverse|gaussian|pivot|rank)\b/.test(q),
    spec: {
      toolId: "matrix",
      workedExample:
        "Enter a matrix like [[4, 2], [3, 5]] to step through RREF pivots, determinants, and eigenvalues.",
      copyText: "4 2\n3 5",
    },
  },
  {
    test: (q) => /\b(regex|regular expressions?|quantifiers?|character class)\b/.test(q),
    spec: {
      toolId: "regex",
      workedExample:
        "Test regex blocks like ^[A-Za-z0-9_]+$ against sample lines and inspect step-by-step explanations.",
      copyText: "^[A-Za-z0-9_]+$",
    },
  },
  {
    test: (q) => /\b(latex|tex|typeset)\b/.test(q),
    spec: {
      toolId: "latex",
      workedExample:
        "Preview rendered math equations like f'(x) = 6x - 4 or \\det(A) = ad - bc and export .tex.",
      copyText: "\\det(A) = ad - bc",
    },
  },
  {
    test: (q) =>
      /\b(bfs|dfs|dijkstra|a-?star|pathfinding|shortest path|heuristic|adjacency|unweighted|graph traversal)\b/.test(
        q,
      ) || /\ba\s*\*/.test(q),
    spec: {
      toolId: "graphs",
      workedExample:
        "Draw walls on a grid and run BFS, DFS, Dijkstra, and A* side by side.",
      copyText: "BFS vs Dijkstra vs A*",
    },
  },
  {
    test: (q) =>
      /\b(derivative|integral|limit|calculus|asymptote|plotter|plot|parabola)\b/.test(q) ||
      /f\s*\(\s*x\s*\)|y\s*=/.test(q),
    spec: {
      toolId: "plotter",
      workedExample:
        "Plot 2D or 3D curves like y = 3*x^2 - 4*x + 7 or (x + 1)/(x - 3) to inspect slopes and asymptotes.",
      copyText: "3*x^2 - 4*x + 7",
    },
  },
  {
    test: (q) => /\bgraphs?\b/.test(q),
    spec: {
      toolId: "graphs",
      workedExample:
        "Draw a graph grid and trace BFS, DFS, Dijkstra, or A* shortest paths.",
      copyText: "BFS vs Dijkstra vs A*",
    },
  },
  {
    test: (q) =>
      /\b(sort|sorting|quicksort|quick sort|mergesort|merge sort|heapsort|heap sort|insertion sort|selection sort|bubble sort|stability)\b/.test(
        q,
      ),
    spec: {
      toolId: "sorting",
      workedExample:
        "Watch Merge Sort, Quick Sort, and Insertion Sort compare and swap [5, 2, 8, 1, 2].",
      copyText: "5, 2, 8, 1, 2",
    },
  },
  {
    test: (q) =>
      /\b(stack|queue|linked list|bst|binary search tree|min-?heap|max-?heap|heap|priority queue|hash(?:ing| table|map)?)\b/.test(
        q,
      ),
    spec: {
      toolId: "structures",
      workedExample:
        "Insert and search keys in animated Stacks, Queues, BSTs, Heaps, and Hash Tables.",
      copyText: "15, 6, 23, 4, 9",
    },
  },
  {
    test: (q) =>
      /\bbig[\s-]*o\b/.test(q) ||
      /\b(complexity|asymptotic|runtime|theta|binary search)\b/.test(q) ||
      /o\(\s*(?:1|log\s*n|n(?:\s*log\s*n|\^2)?|v\s*\+\s*e)\s*\)/.test(q),
    spec: {
      toolId: "bigo",
      workedExample:
        "Compare O(1), O(log n), O(n), O(n log n), and O(n^2) growth curves and benchmarks.",
      copyText: "O(n log n)",
    },
  },
  {
    test: (q) => /\b(automata|dfa|nfa|turing|sql|git dag|neural|cpu scheduling)\b/.test(q),
    spec: {
      toolId: "cs-lab",
      workedExample:
        "Experiment with interactive automata, CPU scheduling, SQL, and Git DAG simulations.",
      copyText: "automata",
    },
  },
  {
    test: (q) => /\b(fractal|chaos|ode|differential equation|3d surface|linear transform)\b/.test(q),
    spec: {
      toolId: "math-lab",
      workedExample:
        "Explore 3D surfaces, linear transforms, ODEs, and fractals in Math Lab.",
      copyText: "linear transform",
    },
  },
];

export function getContextualToolsForTopic(topicId, problemId = null) {
  let effectiveTopic = typeof topicId === "string" ? topicId.trim().toLowerCase() : "";
  if ((!effectiveTopic || effectiveTopic === "all") && typeof problemId === "string") {
    const prefix = problemId.split("-")[0];
    if (TOPIC_TOOL_SPECS.has(prefix)) {
      effectiveTopic = prefix;
    }
  }

  const specs = TOPIC_TOOL_SPECS.get(effectiveTopic);
  if (!specs) return [];

  const overrides = typeof problemId === "string" ? PROBLEM_CUSTOM_EXAMPLES.get(problemId) : null;
  return specs.map((spec) => {
    const custom = overrides?.[spec.toolId];
    return makeToolEntry(
      spec.toolId,
      custom ? custom.workedExample : spec.workedExample,
      custom ? custom.copyText : spec.copyText,
    );
  });
}

export function getContextualToolForQuery(text) {
  if (typeof text !== "string" || text.trim().length === 0) return null;
  const q = text.trim().toLowerCase();
  for (const rule of QUERY_TOOL_RULES) {
    if (rule.test(q)) {
      return makeToolEntry(rule.spec.toolId, rule.spec.workedExample, rule.spec.copyText);
    }
  }
  return null;
}
