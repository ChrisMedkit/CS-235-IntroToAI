import { fmt, clampRange, parseKeyValues, parseNumberList } from "./helpers.js";

const AUDIO_SAMPLE_RATE = 8000;


export function run(input, _seed = 0) {
  const kv = parseKeyValues(input);
  const freq = clampRange(kv.freq !== undefined ? Number(kv.freq) : 220, 20, 3999, "freq");
  const duration = clampRange(kv.duration !== undefined ? Number(kv.duration) : 0.2, 0.02, 2.0, "duration");
  const harmonics = kv.harmonics ? parseNumberList(kv.harmonics, null, "harmonics") : [1, 0.5, 0.33];
  if (harmonics.length > 16) throw new RangeError("harmonics supports at most 16 partials.");
  harmonics.forEach((h, i) => clampRange(h, -100, 100, `harmonics[${i}]`));

  const nSamples = Math.round(duration * AUDIO_SAMPLE_RATE);
  const accum = new Float64Array(nSamples);
  const waveSamples = Math.min(128, nSamples);
  const frames = [];

  for (let m = 0; m < harmonics.length; m++) {
    const amp = harmonics[m];
    const k = m + 1;
    const omega = (2 * Math.PI * k * freq) / AUDIO_SAMPLE_RATE;
    for (let n = 0; n < nSamples; n++) {
      accum[n] += amp * Math.sin(omega * n);
    }

    let peak = 0;
    for (let n = 0; n < nSamples; n++) {
      const a = Math.abs(accum[n]);
      if (a > peak) peak = a;
    }
    const scale = peak > 0 ? 1 / peak : 1;
    const audio = Array.from({ length: nSamples }, (_, n) => accum[n] * scale);
    const waveLine = Array.from({ length: waveSamples }, (_, n) => [n / AUDIO_SAMPLE_RATE, audio[n]]);
    const spectrumPts = harmonics.slice(0, k).map((w, idx) => [(idx + 1) * freq, Math.abs(w)]);

    frames.push({
      title: `Fourier Harmonics 1..${k}`,
      detail: `f0 = ${fmt(freq, 2)} Hz, ${nSamples} samples @ ${AUDIO_SAMPLE_RATE} Hz`,
      points: spectrumPts,
      lines: [waveLine],
      audio,
      table: [
        ["Partial", "Freq (Hz)", "Weight"],
        ...harmonics.slice(0, k).map((w, idx) => [String(idx + 1), fmt((idx + 1) * freq, 2), fmt(w, 4)]),
      ],
    });
  }
  return frames;
}
