// Catalog paths are relative to the project, including when hosted below a Pages subpath.
// Only TOOLS can be launched. Planned services belong to the Home rack.

/**
 * @typedef {Object} Tool
 * @property {string} id Stable app ID, independent of any running instance.
 * @property {string} name
 * @property {string} href Standalone URL and native link fallback.
 * @property {string} icon
 * @property {string} preview
 * @property {string} summary
 * @property {"live"} status
 * @property {"math"|"cs"|"social"} category
 * @property {string[]} fileTypes Input kinds. An empty list means no file association.
 * @property {"single"|"multiple"} instancePolicy
 * @property {{width:number,height:number,minWidth:number,minHeight:number,maxWidth:number,maxHeight:number}} size
 * @property {{launch:"page"|"window",suspend:string,resume:string,save:"none"|"export"|"local"|"vault",close:string}} lifecycle
 */

function app({ id, category, fileTypes = [], size, launch = "window", save = "none", ...details }) {
  const preview = `assets/images/${id}.svg`;
  return {
    id,
    ...details,
    category,
    status: "live",
    icon: category === "social" ? preview : `assets/images/icons/${id}.svg`,
    preview,
    fileTypes,
    instancePolicy: category === "social" ? "single" : "multiple",
    size: {
      minWidth: 320,
      minHeight: 280,
      width: 720,
      height: 560,
      maxWidth: 1200,
      maxHeight: 960,
      ...size,
    },
    // Hiding a frame preserves its document. Only closing destroys that instance.
    lifecycle:
      launch === "window"
        ? { launch, suspend: "hide", resume: "show", save, close: "remove" }
        : { launch, suspend: "browser", resume: "browser", save, close: "browser" },
  };
}

/** @type {Tool[]} */
export const TOOLS = [
  {
    id: "plotter",
    name: "Function Plotter",
    href: "math/plotter.html",
    summary: "Graph y = f(x) in 2D and z = f(x, y) in 3D.",
    category: "math",
    fileTypes: ["function"],
    size: { width: 600, height: 560, minHeight: 456 },
  },
  {
    id: "matrix",
    name: "Matrix Lab",
    href: "math/matrix.html",
    summary: "RREF with row steps, determinant, inverse, eigenvalues.",
    category: "math",
    fileTypes: ["matrix"],
    size: { width: 440, height: 480, minHeight: 420 },
  },
  {
    id: "latex",
    name: "LaTeX Scratchpad",
    href: "math/latex.html",
    summary: "Write math, see it rendered, export .tex.",
    category: "math",
    fileTypes: ["text/plain", "application/x-tex"],
    save: "export",
    size: { width: 640, height: 540, minHeight: 380 },
  },
  {
    id: "scanner",
    name: "Notes Scanner",
    href: "math/scanner.html",
    summary: "Photo of your notes in, typed text out.",
    category: "math",
    fileTypes: ["image/*"],
    save: "local",
    size: { width: 600, height: 540, minHeight: 400 },
  },
  {
    id: "math-lab",
    name: "Math Lab",
    href: "math/lab.html",
    summary: "Interactive 3D surfaces, linear transforms, ODEs, fractals and chaos.",
    category: "math",
    fileTypes: ["experiment", "matrix"],
    size: { width: 820, height: 600, minWidth: 360, minHeight: 400 },
  },
  {
    id: "sorting",
    name: "Sorting Visualizer",
    href: "cs/sorting.html",
    summary: "Watch six sorting algorithms compare and swap, step by step.",
    category: "cs",
    size: { width: 680, height: 560, minHeight: 400 },
  },
  {
    id: "structures",
    name: "Data Structures",
    href: "cs/data-structures.html",
    summary: "Stacks, queues, linked lists, BSTs, heaps and hash tables, animated.",
    category: "cs",
    size: { width: 680, height: 560, minHeight: 400 },
  },
  {
    id: "graphs",
    name: "Graphs & Pathfinding",
    href: "cs/graphs.html",
    summary: "BFS, DFS, Dijkstra and A* on a grid you draw.",
    category: "cs",
    size: { width: 720, height: 580, minHeight: 420 },
  },
  {
    id: "bigo",
    name: "Big-O Playground",
    href: "cs/big-o.html",
    summary: "Compare growth rates and benchmark real algorithms.",
    category: "cs",
    size: { width: 700, height: 560, minHeight: 420 },
  },
  {
    id: "regex",
    name: "Regex Builder",
    href: "cs/regex.html",
    summary: "Build a regular expression from blocks, see it explained and matched.",
    category: "cs",
    size: { width: 680, height: 560, minHeight: 400 },
  },
  {
    id: "cs-lab",
    name: "CS Lab",
    href: "cs/lab.html",
    summary: "Interactive automata, CPU, scheduling, SQL, Git DAG and neural net labs.",
    category: "cs",
    fileTypes: ["experiment"],
    size: { width: 820, height: 600, minWidth: 360, minHeight: 400 },
  },
  {
    id: "forum",
    name: "Forum",
    href: "social/forum.html",
    summary: "Threads and replies for classes, projects and anything else.",
    category: "social",
    save: "local",
    size: { width: 720, height: 560, minHeight: 400 },
  },
  {
    id: "events",
    name: "Events",
    href: "social/events.html",
    summary: "Create events, RSVP, and add them to your calendar.",
    category: "social",
    save: "local",
    size: { width: 720, height: 560, minHeight: 400 },
  },
  {
    id: "journal",
    name: "Private Journal",
    href: "social/journal.html",
    summary: "Password-locked, encrypted notes with a Notion-style editor.",
    category: "social",
    save: "vault",
    size: { width: 820, height: 580, minHeight: 420 },
  },
  {
    id: "friends",
    name: "Friends",
    href: "social/friends.html",
    summary: "Friends' buttons, neighbor sites and a guestbook.",
    category: "social",
    save: "local",
    size: { width: 680, height: 560, minHeight: 400 },
  },
].map(app);

export const PLANNED_SERVICES = [
  {
    id: "home-server",
    name: "Home Server",
    summary: "Status of services on the home server.",
    status: "planned",
  },
  {
    id: "smart-home",
    name: "Smart Home",
    summary: "Lights and devices.",
    status: "planned",
  },
];

export function toolsFor(category) {
  return TOOLS.filter((tool) => !category || tool.category === category);
}

const launches = new Map();

/** Per-desktop sequence. Closing a sibling never renumbers a running window. */
export function createInstance(appId) {
  const tool = TOOLS.find((item) => item.id === appId);
  if (!tool) throw new Error(`Unknown app: ${appId}`);
  const multiple = tool.instancePolicy === "multiple";
  const number = multiple ? (launches.get(appId) ?? 0) + 1 : 1;
  launches.set(appId, number);
  return {
    tool,
    instanceId: `app-${appId}-${number}`,
    title: multiple ? `${tool.name} ${number}` : tool.name,
  };
}
