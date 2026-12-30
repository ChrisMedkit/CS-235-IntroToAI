import { createRng } from "../seed.js";
import { roundNum, makeFrame, errorFrames, validateInputString, nonEmptyLines } from "./helpers.js";

function parseNeuralInput(input) {
  const err = validateInputString(input);
  if (err) return { error: err };

  const lines = nonEmptyLines(input);
  let activation = "sigmoid";
  let lr = 0.8;
  let epochs = 20;
  let hidden = 2;
  let inData = false;
  const data = [];

  for (const line of lines) {
    if (/^data\s*:$/i.test(line)) {
      inData = true;
      continue;
    }
    const kv = line.match(/^([a-z_]+)\s*:\s*(.*)$/i);
    if (kv && !line.includes("->")) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === "activation") activation = v.toLowerCase();
      else if (k === "lr") lr = Number(v);
      else if (k === "epochs") epochs = Math.trunc(Number(v));
      else if (k === "hidden") hidden = Math.trunc(Number(v));
      else return { error: `Unknown key '${k}' in neural network.` };
      continue;
    }
    if (inData || line.includes("->")) {
      const m = line.match(/^(.+?)\s*->\s*(-?\d+(?:\.\d+)?)$/);
      if (!m) return { error: `Invalid training sample '${line}'. Expected 'x1, x2 -> y'.` };
      const xs = m[1].split(",").map((s) => Number(s.trim()));
      const y = Number(m[2]);
      if (xs.length === 0 || xs.some((v) => !Number.isFinite(v)) || !Number.isFinite(y)) {
        return { error: `Non-numeric value in sample '${line}'.` };
      }
      data.push({ x: xs, y });
    } else {
      return { error: `Unrecognized line '${line}'.` };
    }
  }

  if (!["sigmoid", "tanh", "relu"].includes(activation)) {
    return { error: `Unsupported activation '${activation}'. Use sigmoid, tanh, or relu.` };
  }
  if (!Number.isFinite(lr) || lr <= 0 || lr > 5) return { error: "Learning rate lr must be in (0, 5]." };
  if (!Number.isFinite(epochs) || epochs < 1 || epochs > 60) return { error: "Epochs must be in [1, 60]." };
  if (!Number.isFinite(hidden) || hidden < 1 || hidden > 8) return { error: "Hidden units must be in [1, 8]." };
  if (data.length === 0) return { error: "No training data provided." };
  const inDim = data[0].x.length;
  if (data.some((d) => d.x.length !== inDim)) return { error: "All training samples must have the same input dimension." };

  return { activation, lr, epochs, hidden, inDim, data };
}

function runNeuralNetwork(input, seed = 0) {
  const parsed = parseNeuralInput(input);
  if (parsed.error) return errorFrames("Neural Network Error", parsed.error);

  const { activation, lr, epochs, hidden, inDim, data } = parsed;
  const rng = createRng(seed);
  const randWeight = () => roundNum((rng() * 2 - 1) * 0.9, 4);

  const W1 = Array.from({ length: hidden }, () => Array.from({ length: inDim }, randWeight));
  const b1 = Array.from({ length: hidden }, randWeight);
  const W2 = Array.from({ length: hidden }, randWeight);
  let b2 = randWeight();

  const act = (z) => {
    if (activation === "tanh") return Math.tanh(z);
    if (activation === "relu") return z > 0 ? z : 0;
    return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z))));
  };
  const dAct = (a, z) => {
    if (activation === "tanh") return 1 - a * a;
    if (activation === "relu") return z > 0 ? 1 : 0;
    return a * (1 - a);
  };

  function forward(x) {
    const z1 = [];
    const h = [];
    for (let j = 0; j < hidden; j++) {
      let sum = b1[j];
      for (let i = 0; i < inDim; i++) sum += W1[j][i] * x[i];
      z1.push(sum);
      h.push(act(sum));
    }
    let z2 = b2;
    for (let j = 0; j < hidden; j++) z2 += W2[j] * h[j];
    const yHat = 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, z2))));
    return { z1, h, yHat };
  }

  const lossCurve = [];
  const frames = [];

  for (let epoch = 0; epoch <= epochs; epoch++) {
    let totalLoss = 0;
    const preds = [];
    for (const sample of data) {
      const { h, yHat } = forward(sample.x);
      const err = yHat - sample.y;
      totalLoss += 0.5 * err * err;
      preds.push(yHat);
    }
    const mse = roundNum(totalLoss / data.length, 5);
    lossCurve.push([epoch, mse]);

    if (epoch === 0 || epoch === epochs || epoch % Math.max(1, Math.floor(epochs / 8)) === 0) {
      frames.push(
        makeFrame({
          title: epoch === 0 ? "Initial Network (Epoch 0)" : `Epoch ${epoch} (Loss=${mse})`,
          detail: `${inDim}->${hidden}->1 (${activation}, lr=${lr}); MSE=${mse}`,
          points: lossCurve.slice(),
          lines: lossCurve.length >= 2 ? [lossCurve.slice()] : [],
          table: [
            ["Input", "Target", "Prediction", "Error"],
            ...data.map((d, idx) => [
              d.x.join(", "),
              String(d.y),
              String(roundNum(preds[idx], 4)),
              String(roundNum(preds[idx] - d.y, 4)),
            ]),
          ],
        }),
      );
    }

    if (epoch < epochs) {
      for (const sample of data) {
        const { z1, h, yHat } = forward(sample.x);
        const dLoss = yHat - sample.y;
        const dOut = dLoss * yHat * (1 - yHat);
        const dH = [];
        for (let j = 0; j < hidden; j++) {
          dH.push(dOut * W2[j] * dAct(h[j], z1[j]));
        }
        for (let j = 0; j < hidden; j++) {
          W2[j] -= lr * dOut * h[j];
        }
        b2 -= lr * dOut;
        for (let j = 0; j < hidden; j++) {
          for (let i = 0; i < inDim; i++) {
            W1[j][i] -= lr * dH[j] * sample.x[i];
          }
          b1[j] -= lr * dH[j];
        }
      }
    }
  }

  return frames;
}

export function run(input, seed = 0) {
  return runNeuralNetwork(input, seed);
}
