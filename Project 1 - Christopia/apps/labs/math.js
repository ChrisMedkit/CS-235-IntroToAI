// Synchronous compatibility API for consumers that need every engine.
import * as catalog from "./math-catalog.js";
import { run as surface3d } from "./math/surface3d.js";
import { run as transform } from "./math/transform.js";
import { run as calculus } from "./math/calculus.js";
import { run as ode } from "./math/ode.js";
import { run as fourierAudio } from "./math/fourier-audio.js";
import { run as complexMap } from "./math/complex-map.js";
import { run as fractals } from "./math/fractals.js";
import { run as lsystem } from "./math/lsystem.js";
import { run as proofs } from "./math/proofs.js";
import { run as statistics } from "./math/statistics.js";
import { run as chaos } from "./math/chaos.js";

export const labs = [
  { ...catalog.surface3d, run: surface3d },
  { ...catalog.transform, run: transform },
  { ...catalog.calculus, run: calculus },
  { ...catalog.ode, run: ode },
  { ...catalog.fourierAudio, run: fourierAudio },
  { ...catalog.complexMap, run: complexMap },
  { ...catalog.fractals, run: fractals },
  { ...catalog.lsystem, run: lsystem },
  { ...catalog.proofs, run: proofs },
  { ...catalog.statistics, run: statistics },
  { ...catalog.chaos, run: chaos },
];
