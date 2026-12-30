import { normalizeSeed } from "./seed.js";

export const finiteAutomata = {
  id: "finite-automata",
  title: "Finite Automata (DFA / NFA)",
  description: "Simulate editable DFAs and NFAs (with epsilon transitions) step-by-step on an input string.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "transitions:",
        "q0, a -> q1",
        "q0, b -> q0",
        "q1, b -> q2",
        "q1, a -> q1",
        "q2, a -> q2",
        "q2, b -> q2",
        "input: aabba",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "transitions:",
        "q0, 0 -> q0, q1",
        "q0, 1 -> q0",
        "q1, 1 -> q2",
        "input: 1001",
      ].join("\n");
    }
    return [
      "states: q0, q1, q2",
      "start: q0",
      "accept: q0",
      "transitions:",
      "q0, 0 -> q0",
      "q0, 1 -> q1",
      "q1, 0 -> q2",
      "q1, 1 -> q0",
      "q2, 0 -> q1",
      "q2, 1 -> q2",
      "input: 110",
    ].join("\n");
  },
};

export const pushdownAutomata = {
  id: "pushdown-automata",
  title: "Pushdown Automata (PDA)",
  description: "Simulate editable PDAs with stack push/pop and epsilon transitions.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "states: q0, q1, q2",
        "start: q0",
        "accept: q2",
        "stack_bottom: $",
        "transitions:",
        "q0, a, $ -> q0, A$",
        "q0, a, A -> q0, AA",
        "q0, b, A -> q1, eps",
        "q1, b, A -> q1, eps",
        "q1, eps, $ -> q2, $",
        "input: aabb",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "states: q0, q1",
        "start: q0",
        "accept: q1",
        "stack_bottom: $",
        "transitions:",
        "q0, (, $ -> q0, P$",
        "q0, (, P -> q0, PP",
        "q0, ), P -> q0, eps",
        "q0, eps, $ -> q1, $",
        "input: (())()",
      ].join("\n");
    }
    return [
      "states: q0, q1, q2",
      "start: q0",
      "accept: q2",
      "stack_bottom: $",
      "transitions:",
      "q0, a, $ -> q0, a$",
      "q0, b, $ -> q0, b$",
      "q0, a, a -> q0, aa",
      "q0, a, b -> q0, ab",
      "q0, b, a -> q0, ba",
      "q0, b, b -> q0, bb",
      "q0, c, eps -> q1, eps",
      "q1, a, a -> q1, eps",
      "q1, b, b -> q1, eps",
      "q1, eps, $ -> q2, $",
      "input: abcba",
    ].join("\n");
  },
};

export const turingMachine = {
  id: "turing-machine",
  title: "Turing Machine",
  description: "Simulate an editable single-tape deterministic Turing machine with L/R/S head moves.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "start: q0",
        "accept: qacc",
        "reject: qrej",
        "blank: _",
        "tape: 1011",
        "transitions:",
        "q0, 1 -> q0, 1, R",
        "q0, 0 -> q0, 0, R",
        "q0, _ -> q1, _, L",
        "q1, 1 -> q1, 0, L",
        "q1, 0 -> qacc, 1, S",
        "q1, _ -> qacc, 1, S",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "start: q0",
        "accept: qacc",
        "reject: qrej",
        "blank: _",
        "tape: 11+111",
        "transitions:",
        "q0, 1 -> q0, 1, R",
        "q0, + -> q1, 1, R",
        "q1, 1 -> q1, 1, R",
        "q1, _ -> q2, _, L",
        "q2, 1 -> qacc, _, S",
      ].join("\n");
    }
    return [
      "start: q0",
      "accept: qacc",
      "reject: qrej",
      "blank: _",
      "tape: 0011",
      "transitions:",
      "q0, 0 -> q1, X, R",
      "q0, Y -> q3, Y, R",
      "q0, _ -> qacc, _, S",
      "q1, 0 -> q1, 0, R",
      "q1, Y -> q1, Y, R",
      "q1, 1 -> q2, Y, L",
      "q2, 0 -> q2, 0, L",
      "q2, Y -> q2, Y, L",
      "q2, X -> q0, X, R",
      "q3, Y -> q3, Y, R",
      "q3, _ -> qacc, _, S",
    ].join("\n");
  },
};

export const compilerStages = {
  id: "compiler-stages",
  title: "Compiler Pipeline",
  description: "Lex, parse, semantically check, lower to TAC IR, and execute bytecode for a mini expression language.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return "let x = 2 + 3 * 4;\nlet y = (x - 4) / 2;\nreturn y + 1;";
    }
    if (pick === 1) {
      return "let a = 10;\nlet b = a * 2 - 5;\nreturn b + a;";
    }
    return "let base = 6;\nlet height = 4;\nreturn (base * height) / 2;";
  },
};

export const cpuSimulator = {
  id: "cpu-simulator",
  title: "CPU Fetch-Decode-Execute",
  description: "Simulate an editable register-and-memory CPU with arithmetic, flags, branches, and HALT.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "MOV R0, 5",
        "MOV R1, 1",
        "loop:",
        "MUL R1, R0",
        "SUB R0, 1",
        "CMP R0, 1",
        "JGT loop",
        "STORE R1, [0]",
        "HALT",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "MOV R0, 6",
        "MOV R1, 0",
        "sum:",
        "ADD R1, R0",
        "SUB R0, 1",
        "JNZ sum",
        "STORE R1, [1]",
        "HALT",
      ].join("\n");
    }
    return [
      "MOV R0, 0",
      "MOV R1, 1",
      "MOV R3, 6",
      "fib:",
      "MOV R2, R0",
      "ADD R2, R1",
      "MOV R0, R1",
      "MOV R1, R2",
      "SUB R3, 1",
      "JNZ fib",
      "HALT",
    ].join("\n");
  },
};

export const osScheduling = {
  id: "os-scheduling",
  title: "OS Process Scheduling",
  description: "Simulate FCFS, SJF, SRTF, Priority, and Round Robin scheduling with Gantt charts and metrics.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "algorithm: RR",
        "quantum: 2",
        "processes:",
        "P1, arrival=0, burst=5, priority=2",
        "P2, arrival=1, burst=3, priority=1",
        "P3, arrival=2, burst=4, priority=3",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "algorithm: SRTF",
        "processes:",
        "P1, arrival=0, burst=6, priority=1",
        "P2, arrival=2, burst=2, priority=2",
        "P3, arrival=3, burst=3, priority=3",
      ].join("\n");
    }
    return [
      "algorithm: PRIORITY",
      "processes:",
      "P1, arrival=0, burst=4, priority=3",
      "P2, arrival=1, burst=3, priority=1",
      "P3, arrival=2, burst=2, priority=2",
    ].join("\n");
  },
};

export const sqlEngine = {
  id: "sql-engine",
  title: "SQL Query Execution",
  description: "Execute editable SQL SELECT queries with JOIN, WHERE, GROUP BY, aggregates, ORDER BY, and LIMIT.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "TABLE users (id, name, dept_id, salary)",
        "1, Alice, 10, 95000",
        "2, Bob, 20, 72000",
        "3, Carol, 10, 88000",
        "4, Dave, 20, 65000",
        "",
        "TABLE depts (id, dept_name)",
        "10, Engineering",
        "20, Design",
        "",
        "QUERY:",
        "SELECT users.name, depts.dept_name, users.salary",
        "FROM users",
        "JOIN depts ON users.dept_id = depts.id",
        "WHERE users.salary >= 70000",
        "ORDER BY users.salary DESC",
        "LIMIT 3",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "TABLE scores (student, subject, points)",
        "Ada, CS, 98",
        "Grace, CS, 94",
        "Alan, Math, 91",
        "Emmy, Math, 97",
        "",
        "QUERY:",
        "SELECT subject, COUNT(*) AS n, AVG(points) AS avg_pts",
        "FROM scores",
        "GROUP BY subject",
        "ORDER BY avg_pts DESC",
      ].join("\n");
    }
    return [
      "TABLE items (id, category, price)",
      "1, book, 18",
      "2, pen, 4",
      "3, lamp, 35",
      "4, notebook, 12",
      "",
      "QUERY:",
      "SELECT id, category, price",
      "FROM items",
      "WHERE price >= 10 AND price <= 30",
      "ORDER BY price ASC",
    ].join("\n");
  },
};

export const gitDag = {
  id: "git-dag",
  title: "Git DAG & Commands",
  description: "Simulate commit, branch, checkout, merge, rebase, cherry-pick, tag, and reset on a real commit DAG.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "commit init app",
        "branch feature",
        "checkout feature",
        "commit add login",
        "commit add tests",
        "checkout main",
        "commit update readme",
        "merge feature",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "commit base",
        "branch topic",
        "checkout topic",
        "commit topic work",
        "checkout main",
        "commit main fix",
        "checkout topic",
        "rebase main",
      ].join("\n");
    }
    return [
      "commit v1",
      "tag v1.0",
      "branch hotfix",
      "checkout hotfix",
      "commit patch bug",
      "checkout main",
      "commit next feature",
    ].join("\n");
  },
};

export const neuralNetwork = {
  id: "neural-network",
  title: "Neural Network & Backprop",
  description: "Train an editable 2-layer MLP with forward pass, MSE loss, and exact backpropagation.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "activation: sigmoid",
        "lr: 1.5",
        "epochs: 30",
        "hidden: 2",
        "data:",
        "0, 0 -> 0",
        "0, 1 -> 1",
        "1, 0 -> 1",
        "1, 1 -> 0",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "activation: sigmoid",
        "lr: 1.0",
        "epochs: 20",
        "hidden: 2",
        "data:",
        "0, 0 -> 0",
        "0, 1 -> 0",
        "1, 0 -> 0",
        "1, 1 -> 1",
      ].join("\n");
    }
    return [
      "activation: tanh",
      "lr: 0.6",
      "epochs: 20",
      "hidden: 3",
      "data:",
      "0, 0 -> 0",
      "0, 1 -> 1",
      "1, 0 -> 1",
      "1, 1 -> 1",
    ].join("\n");
  },
};

export const algorithmDebugger = {
  id: "algorithm-debugger",
  title: "Algorithm Debugger",
  description: "Step through editable pseudocode with arrays, loops, variable watches, and assert invariants.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "let arr = [2, 5, 8, 12, 16, 23];",
        "let target = 16;",
        "let low = 0;",
        "let high = 5;",
        "let found = -1;",
        "while (low <= high) {",
        "  let mid = floor((low + high) / 2);",
        "  assert(mid >= 0 && mid < 6);",
        "  if (arr[mid] == target) {",
        "    found = mid;",
        "    break;",
        "  } else if (arr[mid] < target) {",
        "    low = mid + 1;",
        "  } else {",
        "    high = mid - 1;",
        "  }",
        "}",
        "assert(found == 4);",
        "return found;",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "let arr = [4, 1, 7, 3, 9];",
        "let maxVal = arr[0];",
        "let i = 1;",
        "while (i < len(arr)) {",
        "  if (arr[i] > maxVal) {",
        "    maxVal = arr[i];",
        "  }",
        "  i = i + 1;",
        "}",
        "assert(maxVal == 9);",
        "return maxVal;",
      ].join("\n");
    }
    return [
      "let arr = [1, 3, 5, 7, 9];",
      "let sum = 0;",
      "let i = 0;",
      "while (i < len(arr)) {",
      "  sum = sum + arr[i];",
      "  i = i + 1;",
      "}",
      "assert(sum == 25);",
      "return sum;",
    ].join("\n");
  },
};

export const dataStructures = {
  id: "data-structures",
  title: "Editable Data Structures",
  description: "Simulate AVL, BST, Min-Heap, Hash Table, Stack, Queue, and Linked List operations.",
  example(seed = 0) {
    const pick = normalizeSeed(seed) % 3;
    if (pick === 0) {
      return [
        "structure: avl",
        "ops:",
        "insert 30",
        "insert 20",
        "insert 10",
        "insert 25",
        "insert 40",
        "delete 20",
        "search 25",
      ].join("\n");
    }
    if (pick === 1) {
      return [
        "structure: minheap",
        "ops:",
        "push 15",
        "push 7",
        "push 22",
        "push 3",
        "pop",
        "pop",
      ].join("\n");
    }
    return [
      "structure: hash",
      "ops:",
      "insert 10",
      "insert 17",
      "insert 24",
      "search 17",
      "delete 17",
      "search 24",
    ].join("\n");
  },
};

export const labs = [
  finiteAutomata,
  pushdownAutomata,
  turingMachine,
  compilerStages,
  cpuSimulator,
  osScheduling,
  sqlEngine,
  gitDag,
  neuralNetwork,
  algorithmDebugger,
  dataStructures,
];
