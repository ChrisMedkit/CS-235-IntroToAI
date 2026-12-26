import { normalizeSeed } from "./seed.js";

const SURFACE_PRESETS = [
  "f(x, y) = sin(x) * cos(y)\nxRange = -3.14, 3.14\nyRange = -3.14, 3.14\ngrid = 14\nframes = 12",
  "f(x, y) = cos(sqrt(x^2 + y^2))\nxRange = -4, 4\nyRange = -4, 4\ngrid = 14\nframes = 12",
  "f(x, y) = (x^2 - y^2) * 0.25\nxRange = -2.5, 2.5\nyRange = -2.5, 2.5\ngrid = 12\nframes = 12",
  "f(x, y) = sin(x + y) * 0.8\nxRange = -3.14, 3.14\nyRange = -3.14, 3.14\ngrid = 14\nframes = 12",
];

export const surface3d = {
  id: "surface3d",
  title: "3D Surface Graphing",
  description: "Samples z = f(x, y) over a bounded 2D grid and animates a rotating 3D wireframe.",
  example(seed = 0) {
    return SURFACE_PRESETS[normalizeSeed(seed) % SURFACE_PRESETS.length];
  },
};

const TRANSFORM_PRESETS = [
  "0.866 -0.5 0\n0.5 0.866 0\n0 0 1.25",
  "1 0.4 0\n0 1 0.3\n0 0 1",
  "0 -1\n1 0",
  "1.5 0.5 0\n0 0.8 -0.4\n0 0.4 0.8",
];

export const transform = {
  id: "transform",
  title: "3D Linear Transformations",
  description: "Animates a 2x2 or 3x3 Matrix Lab input from identity I to A in 3D space.",
  example(seed = 0) {
    return TRANSFORM_PRESETS[normalizeSeed(seed) % TRANSFORM_PRESETS.length];
  },
};

const CALCULUS_PRESETS = [
  "f(x) = x^3 - 3*x + 1\na = -1.5\nb = 2\nx0 = 1\nn = 16",
  "f(x) = sin(x) + 1.2\na = 0\nb = 3.14159\nx0 = 1.2\nn = 16",
  "f(x) = x^2\na = 0\nb = 1\nx0 = 0.5\nn = 12",
];

export const calculus = {
  id: "calculus",
  title: "Calculus Lab",
  description: "Computes numerical derivatives, tangent lines, and Riemann/Simpson integrals.",
  example(seed = 0) {
    return CALCULUS_PRESETS[normalizeSeed(seed) % CALCULUS_PRESETS.length];
  },
};

const ODE_PRESETS = [
  "dx = y\ndy = -x - 0.15*y\nx0 = 2\ny0 = 0\ndt = 0.1\nsteps = 80",
  "dx = 1.1*x - 0.4*x*y\ndy = 0.1*x*y - 0.4*y\nx0 = 4\ny0 = 2\ndt = 0.08\nsteps = 100",
  "dx = y\ndy = (1 - x^2)*y - x\nx0 = 0.5\ny0 = 0.5\ndt = 0.08\nsteps = 100",
];

export const ode = {
  id: "ode",
  title: "ODE Solver (RK4)",
  description: "Integrates a 2D autonomous ODE system dx/dt = f(x, y), dy/dt = g(x, y) via RK4.",
  example(seed = 0) {
    return ODE_PRESETS[normalizeSeed(seed) % ODE_PRESETS.length];
  },
};

const FOURIER_PRESETS = [
  "freq = 220\nharmonics = 1, 0.5, 0.33, 0.25, 0.2\nduration = 0.2",
  "freq = 261.63\nharmonics = 1, 0, 0.33, 0, 0.2, 0, 0.14\nduration = 0.2",
  "freq = 196\nharmonics = 1, 0.7, 0.4, 0.2, 0.1\nduration = 0.25",
];

export const fourierAudio = {
  id: "fourier-audio",
  title: "Fourier Audio Lab",
  description: "Synthesizes normalized 8000 Hz PCM audio from harmonic partials.",
  example(seed = 0) {
    return FOURIER_PRESETS[normalizeSeed(seed) % FOURIER_PRESETS.length];
  },
};

const COMPLEX_PRESETS = [
  "w = z^2\nxRange = -1.5, 1.5\nyRange = -1.5, 1.5\ngrid = 9\nframes = 10",
  "w = z^3 - 0.5*z\nxRange = -1.2, 1.2\nyRange = -1.2, 1.2\ngrid = 9\nframes = 10",
  "w = exp(0.6*z)\nxRange = -1.5, 1.5\nyRange = -2.0, 2.0\ngrid = 9\nframes = 10",
  "w = sin(z)\nxRange = -1.5, 1.5\nyRange = -1.2, 1.2\ngrid = 9\nframes = 10",
];

export const complexMap = {
  id: "complex-map",
  title: "Complex Mapping Lab",
  description: "Animates a conformal homotopy from z to w = f(z) on a complex coordinate grid.",
  example(seed = 0) {
    return COMPLEX_PRESETS[normalizeSeed(seed) % COMPLEX_PRESETS.length];
  },
};

const FRACTAL_PRESETS = [
  "type = julia\ncRe = -0.7\ncIm = 0.27015\nsize = 20\nmaxIter = 32",
  "type = mandelbrot\ncRe = 0\ncIm = 0\nsize = 20\nmaxIter = 32",
  "type = julia\ncRe = -0.8\ncIm = 0.156\nsize = 20\nmaxIter = 32",
];

export const fractals = {
  id: "fractals",
  title: "Fractal Explorer",
  description: "Computes bounded Mandelbrot and Julia escape-time sets and orbit trajectories.",
  example(seed = 0) {
    return FRACTAL_PRESETS[normalizeSeed(seed) % FRACTAL_PRESETS.length];
  },
};

const LSYSTEM_PRESETS = [
  "axiom = F\nrules = F -> F+F-F-F+F\nangle = 90\niterations = 3",
  "axiom = F-G-G\nrules = F -> F-G+F+G-F; G -> GG\nangle = 120\niterations = 3",
  "axiom = X\nrules = X -> F+[[X]-X]-F[-FX]+X; F -> FF\nangle = 25\niterations = 3",
];

export const lsystem = {
  id: "lsystem",
  title: "L-System Growth",
  description: "Expands a deterministic L-system grammar and renders turtle geometry per generation.",
  example(seed = 0) {
    return LSYSTEM_PRESETS[normalizeSeed(seed) % LSYSTEM_PRESETS.length];
  },
};

const PROOF_PRESETS = [
  "theorem = sum_integers\nn = 8",
  "theorem = sum_odds\nn = 7",
  "theorem = geometric_half\nn = 6",
  "theorem = pythagorean\na = 3\nb = 4",
];

export const proofs = {
  id: "proofs",
  title: "Interactive Proof Stepper",
  description: "Verifies mathematical identities step by step with geometric visuals.",
  example(seed = 0) {
    return PROOF_PRESETS[normalizeSeed(seed) % PROOF_PRESETS.length];
  },
};

const STATS_PRESETS = [
  "dist = normal\nsamples = 120\nbins = 10\nmean = 0\nstd = 1",
  "dist = uniform\nsamples = 120\nbins = 10\nmean = 0\nstd = 1",
  "dist = exponential\nsamples = 120\nbins = 10\nmean = 1\nstd = 1",
];

export const statistics = {
  id: "statistics",
  title: "Statistics & CLT Lab",
  description: "Draws seeded samples, computes running summary statistics, and builds a histogram.",
  example(seed = 0) {
    return STATS_PRESETS[normalizeSeed(seed) % STATS_PRESETS.length];
  },
};

const CHAOS_PRESETS = [
  "system = lorenz\nsigma = 10\nrho = 28\nbeta = 2.6667\nsteps = 240\ndt = 0.01",
  "system = logistic\nr = 3.9\nx0 = 0.2\nsteps = 80",
];

export const chaos = {
  id: "chaos",
  title: "Chaos & Attractors",
  description: "Simulates Lorenz 3D attractor or Logistic map with sensitive dependence on initial conditions.",
  example(seed = 0) {
    return CHAOS_PRESETS[normalizeSeed(seed) % CHAOS_PRESETS.length];
  },
};

export const labs = [
  surface3d,
  transform,
  calculus,
  ode,
  fourierAudio,
  complexMap,
  fractals,
  lsystem,
  proofs,
  statistics,
  chaos,
];
