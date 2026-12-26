// Read-only graph experiment helpers for assistant workflows (no persistence or app execution).
import { gridSearch } from "../computer-science/cs-lib.js";
import { validateCSRecord } from "../computer-science/cs-documents.js";

const HEURISTICS = new Set(["manhattan", "euclidean", "zero"]);

const EXAMPLE_GRID = [
  [1, 1, 1, 1, 0, 1, 1, 1, 1],
  [1, 1, 5, 1, 0, 1, 5, 1, 1],
  [1, 1, 5, 1, 1, 1, 5, 1, 1],
  [1, 1, 0, 0, 5, 0, 0, 1, 1],
  [1, 1, 1, 1, 1, 1, 1, 1, 1],
  [1, 5, 5, 1, 0, 1, 1, 1, 1],
  [1, 1, 1, 1, 0, 1, 1, 1, 1],
];

/**
 * Return a fresh, valid graphs experiment record with walls and weighted cells.
 * @returns {{version: 1, type: "experiment", data: {appId: "graphs", state: object}}}
 */
export function exampleGraph() {
  return validateCSRecord("graphs", {
    version: 1,
    type: "experiment",
    data: {
      appId: "graphs",
      state: {
        algorithm: "astar",
        heuristic: "manhattan",
        tool: "wall",
        speed: 60,
        rows: EXAMPLE_GRID.length,
        cols: EXAMPLE_GRID[0].length,
        grid: EXAMPLE_GRID.map((row) => [...row]),
        start: [2, 1],
        end: [2, 7],
        shown: 0,
      },
    },
  });
}

function formatRunStats(label, res) {
  if (!res.path.length) {
    return `${label}: unreachable after visiting ${res.visited.length} cells`;
  }
  return `${label}: cost ${res.cost}, ${res.path.length - 1} moves, visited ${res.visited.length} cells`;
}

/**
 * Run Dijkstra and A* on a validated graphs experiment record and return actual traces + summary.
 * @param {unknown} record
 * @returns {{
 *   dijkstra: {cost: number, visited: [number, number][], path: [number, number][]},
 *   astar: {cost: number, visited: [number, number][], path: [number, number][]},
 *   summary: string
 * }}
 */
export function compareRuns(record) {
  const validated = validateCSRecord("graphs", record);
  const { grid, start, end, heuristic } = validated.data.state;
  const dijkstra = gridSearch(grid, start, end, "dijkstra");
  const astar = gridSearch(grid, start, end, "astar", heuristic);

  const visitedDiff = dijkstra.visited.length - astar.visited.length;
  const comparison =
    !dijkstra.path.length && !astar.path.length
      ? "Both algorithms found no path."
      : visitedDiff > 0
        ? `A* (${heuristic}) visited ${visitedDiff} fewer cells than Dijkstra.`
        : visitedDiff < 0
          ? `A* (${heuristic}) visited ${-visitedDiff} more cells than Dijkstra.`
          : `Both visited ${astar.visited.length} cells.`;

  const summary = `${formatRunStats("Dijkstra", dijkstra)}. ${formatRunStats(`A* (${heuristic})`, astar)}. ${comparison}`;
  return { dijkstra, astar, summary };
}

/**
 * Build a deep independent copy of a graphs experiment record configured for A* with `heuristic`.
 * Does not persist or execute any app actions.
 * @param {unknown} record
 * @param {"manhattan"|"euclidean"|"zero"} heuristic
 * @returns {{record: {version: 1, type: "experiment", data: {appId: "graphs", state: object}}, summary: string}}
 */
export function previewGraphCopy(record, heuristic) {
  if (typeof heuristic !== "string" || !HEURISTICS.has(heuristic)) {
    throw new RangeError(`Invalid graphs heuristic: ${String(heuristic)}`);
  }
  const validated = validateCSRecord("graphs", record);
  const prevState = validated.data.state;
  const copied = validateCSRecord("graphs", {
    version: 1,
    type: "experiment",
    data: {
      appId: "graphs",
      state: {
        ...prevState,
        algorithm: "astar",
        heuristic,
        grid: prevState.grid.map((row) => [...row]),
        start: [...prevState.start],
        end: [...prevState.end],
        shown: 0,
      },
    },
  });

  const summary = `Preview copy: A* with "${heuristic}" heuristic (from ${prevState.algorithm}/${prevState.heuristic}). Not saved or opened.`;
  return { record: copied, summary };
}
