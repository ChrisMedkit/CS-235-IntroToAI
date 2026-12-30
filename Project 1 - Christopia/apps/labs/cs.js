// Synchronous compatibility API for consumers that need every engine.
import * as catalog from "./cs-catalog.js";
import { run as finiteAutomata } from "./cs/finite-automata.js";
import { run as pushdownAutomata } from "./cs/pushdown-automata.js";
import { run as turingMachine } from "./cs/turing-machine.js";
import { run as compilerStages } from "./cs/compiler-stages.js";
import { run as cpuSimulator } from "./cs/cpu-simulator.js";
import { run as osScheduling } from "./cs/os-scheduling.js";
import { run as sqlEngine } from "./cs/sql-engine.js";
import { run as gitDag } from "./cs/git-dag.js";
import { run as neuralNetwork } from "./cs/neural-network.js";
import { run as algorithmDebugger } from "./cs/algorithm-debugger.js";
import { run as dataStructures } from "./cs/data-structures.js";

export const labs = [
  { ...catalog.finiteAutomata, run: finiteAutomata },
  { ...catalog.pushdownAutomata, run: pushdownAutomata },
  { ...catalog.turingMachine, run: turingMachine },
  { ...catalog.compilerStages, run: compilerStages },
  { ...catalog.cpuSimulator, run: cpuSimulator },
  { ...catalog.osScheduling, run: osScheduling },
  { ...catalog.sqlEngine, run: sqlEngine },
  { ...catalog.gitDag, run: gitDag },
  { ...catalog.neuralNetwork, run: neuralNetwork },
  { ...catalog.algorithmDebugger, run: algorithmDebugger },
  { ...catalog.dataStructures, run: dataStructures },
];
