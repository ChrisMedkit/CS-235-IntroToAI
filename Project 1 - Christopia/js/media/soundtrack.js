/**
 * Original procedural instrumental soundtrack synthesizer for Christopia.
 * Pure DSP + WAV synthesis: no third-party music, samples, DOM, or audio device access.
 */

const SAMPLE_RATE = 44100;
const NUM_CHANNELS = 2;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SAMPLE = BITS_PER_SAMPLE / 8;
const BLOCK_ALIGN = NUM_CHANNELS * BYTES_PER_SAMPLE;
const WAV_HEADER_BYTES = 44;
const CHUNK_FRAMES = 16384; // ~0.37s of audio per chunk; bounded CPU & prompt abort/UI yield.
const TWO_PI = Math.PI * 2;

export const tracks = Object.freeze([
  Object.freeze({
    id: "campus-sunrise",
    title: "Quad Sunrise",
    artist: "Christopia Ensemble",
    album: "Christopia Disc I: Neon Campus",
    duration: 48,
    genre: "Synthwave",
  }),
  Object.freeze({
    id: "library-rain",
    title: "Midnight at the Library",
    artist: "Christopia Ensemble",
    album: "Christopia Disc I: Neon Campus",
    duration: 54,
    genre: "Lo-Fi Chillhop",
  }),
  Object.freeze({
    id: "pixel-arcade",
    title: "8-Bit Commons",
    artist: "Christopia Ensemble",
    album: "Christopia Disc I: Neon Campus",
    duration: 44,
    genre: "Chiptune Fusion",
  }),
  Object.freeze({
    id: "coffee-circuit",
    title: "Espresso & Algorithms",
    artist: "Christopia Ensemble",
    album: "Christopia Disc I: Neon Campus",
    duration: 58,
    genre: "Nu-Disco",
  }),
  Object.freeze({
    id: "starlight-drift",
    title: "Observatory Dome",
    artist: "Christopia Ensemble",
    album: "Christopia Disc II: Astral Observatory",
    duration: 62,
    genre: "Ambient Synth",
  }),
  Object.freeze({
    id: "quantum-echo",
    title: "Quantum Echoes",
    artist: "Christopia Ensemble",
    album: "Christopia Disc II: Astral Observatory",
    duration: 56,
    genre: "Downtempo",
  }),
  Object.freeze({
    id: "aurora-lab",
    title: "Aurora Over Menomonie",
    artist: "Christopia Ensemble",
    album: "Christopia Disc II: Astral Observatory",
    duration: 66,
    genre: "Electronic",
  }),
  Object.freeze({
    id: "horizon-theme",
    title: "Christopia Horizon",
    artist: "Christopia Ensemble",
    album: "Christopia Disc II: Astral Observatory",
    duration: 70,
    genre: "Cinematic Synth",
  }),
]);

export const stations = Object.freeze([
  Object.freeze({
    id: "neon-campus-fm",
    name: "Neon Campus FM",
    trackIds: Object.freeze([
      "campus-sunrise",
      "library-rain",
      "pixel-arcade",
      "coffee-circuit",
    ]),
  }),
  Object.freeze({
    id: "astral-observatory-fm",
    name: "Astral Observatory FM",
    trackIds: Object.freeze([
      "starlight-drift",
      "quantum-echo",
      "aurora-lab",
      "horizon-theme",
    ]),
  }),
  Object.freeze({
    id: "deep-focus-radio",
    name: "Deep Focus Radio",
    trackIds: Object.freeze([
      "library-rain",
      "starlight-drift",
      "quantum-echo",
      "aurora-lab",
    ]),
  }),
  Object.freeze({
    id: "christopia-all-stars",
    name: "Christopia All-Access",
    trackIds: Object.freeze([
      "campus-sunrise",
      "quantum-echo",
      "coffee-circuit",
      "aurora-lab",
      "pixel-arcade",
      "horizon-theme",
    ]),
  }),
]);

const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  majPent: [0, 2, 4, 7, 9],
  minPent: [0, 3, 5, 7, 10],
};

// Track composition specs: each track has a unique tempo, key, scale,
// chord progression, melodic motif, bass groove, drum pattern, and timbre palette.
const TRACK_SPECS = {
  "campus-sunrise": {
    seed: 101,
    bpm: 112,
    rootMidi: 62, // D4
    scale: "major",
    chords: [
      [0, 2, 4, 6], // Dmaj7
      [4, 6, 8, 10], // A6/add
      [5, 7, 9, 11], // Bm7
      [3, 5, 7, 9], // Gmaj7
    ],
    motifA: [0, 2, 4, null, 6, 4, 2, 1, 2, null, 4, 5, 4, 2, 0, null],
    motifB: [4, 5, 6, 7, 6, 4, 2, null, 5, 4, 2, 1, 2, 4, 2, null],
    arpPattern: [0, 1, 2, 3, 2, 1, 0, 2],
    bassPattern: [0, 0, null, 0, 0, null, 4, 2],
    drumStyle: "synthwave",
    leadTimbre: "warmPulse",
    padTimbre: "detunedPad",
    bassTimbre: "subSaw",
    swing: 0,
    delaySec: 0.268,
    delayMix: 0.22,
    fadeInSec: 0.35,
    fadeOutSec: 2.2,
  },
  "library-rain": {
    seed: 202,
    bpm: 82,
    rootMidi: 65, // F4
    scale: "dorian",
    chords: [
      [0, 2, 4, 6], // Fm7
      [3, 5, 7, 9], // Bb7/9
      [1, 3, 5, 7], // Gm7
      [4, 6, 8, 10], // Cm7
    ],
    motifA: [4, null, 3, 2, 0, null, 1, 2, 3, null, 2, 0, -1, null, 0, null],
    motifB: [6, 5, 4, null, 3, 4, 5, 4, 2, null, 3, 2, 0, null, -1, null],
    arpPattern: [0, 2, 1, 3],
    bassPattern: [0, null, null, 0, null, 2, 0, null],
    drumStyle: "chillhop",
    leadTimbre: "softFlute",
    padTimbre: "fmEpiano",
    bassTimbre: "warmSub",
    swing: 0.14,
    delaySec: 0.365,
    delayMix: 0.24,
    fadeInSec: 0.6,
    fadeOutSec: 2.6,
  },
  "pixel-arcade": {
    seed: 303,
    bpm: 124,
    rootMidi: 60, // C4
    scale: "lydian",
    chords: [
      [0, 2, 4, 6], // Cmaj7
      [1, 3, 5, 7], // D/C
      [4, 6, 8, 10], // Gmaj7
      [5, 7, 9, 11], // Am7
    ],
    motifA: [0, 2, 4, 6, 7, 6, 4, 2, 3, 4, 5, 4, 2, 1, 0, null],
    motifB: [7, 6, 5, 4, 5, 6, 7, null, 6, 4, 2, 4, 5, 4, 2, null],
    arpPattern: [0, 1, 2, 3, 0, 2, 1, 3],
    bassPattern: [0, 7, 0, 7, 0, 4, 2, 0],
    drumStyle: "chiptune",
    leadTimbre: "chipLead",
    padTimbre: "chipChord",
    bassTimbre: "chipBass",
    swing: 0,
    delaySec: 0.181,
    delayMix: 0.16,
    fadeInSec: 0.15,
    fadeOutSec: 1.8,
  },
  "coffee-circuit": {
    seed: 404,
    bpm: 116,
    rootMidi: 57, // A3
    scale: "minor",
    chords: [
      [0, 2, 4, 6], // Am7
      [5, 7, 9, 11], // Fmaj7
      [2, 4, 6, 8], // Cmaj7
      [4, 6, 8, 10], // Em7
    ],
    motifA: [0, null, 2, 3, 4, null, 3, 2, 4, 5, 4, 2, 0, null, -1, null],
    motifB: [4, 5, 7, null, 5, 4, 2, 3, 4, null, 2, 1, 0, null, 2, null],
    arpPattern: [0, 2, 3, 1, 2, 0, 3, 2],
    bassPattern: [0, null, 0, 4, 0, null, 2, 4],
    drumStyle: "nudisco",
    leadTimbre: "fmPluck",
    padTimbre: "fmEpiano",
    bassTimbre: "subSaw",
    swing: 0.04,
    delaySec: 0.258,
    delayMix: 0.2,
    fadeInSec: 0.25,
    fadeOutSec: 2.2,
  },
  "starlight-drift": {
    seed: 505,
    bpm: 76,
    rootMidi: 64, // E4
    scale: "lydian",
    chords: [
      [0, 2, 4, 6], // Emaj7
      [1, 3, 5, 7], // F#6
      [3, 5, 7, 9], // A#m7b5 / G#m7 feel
      [4, 6, 8, 10], // Bmaj7
    ],
    motifA: [4, null, null, 6, 4, null, 2, null, 1, null, 2, 4, 2, null, null, null],
    motifB: [7, null, 6, 4, 5, null, 4, 2, 4, null, 2, 1, 0, null, null, null],
    arpPattern: [0, 1, 2, 3],
    bassPattern: [0, null, null, null, 0, null, 4, null],
    drumStyle: "ambient",
    leadTimbre: "glassBell",
    padTimbre: "detunedPad",
    bassTimbre: "warmSub",
    swing: 0,
    delaySec: 0.394,
    delayMix: 0.32,
    fadeInSec: 1.2,
    fadeOutSec: 3.0,
  },
  "quantum-echo": {
    seed: 606,
    bpm: 92,
    rootMidi: 67, // G4
    scale: "minor",
    chords: [
      [0, 2, 4, 6], // Gm7
      [3, 5, 7, 9], // Cm7
      [5, 7, 9, 11], // Ebmaj7
      [4, 6, 8, 10], // Dm7
    ],
    motifA: [0, 2, 3, null, 4, 3, 2, null, 3, 4, 6, 4, 3, 2, 0, null],
    motifB: [7, 6, 4, null, 3, 4, 5, 4, 2, 3, 4, 2, 0, null, -1, null],
    arpPattern: [0, 2, 1, 3, 2, 1],
    bassPattern: [0, null, 0, null, 4, null, 2, 0],
    drumStyle: "halftime",
    leadTimbre: "fmPluck",
    padTimbre: "detunedPad",
    bassTimbre: "warmSub",
    swing: 0.08,
    delaySec: 0.326,
    delayMix: 0.28,
    fadeInSec: 0.5,
    fadeOutSec: 2.5,
  },
  "aurora-lab": {
    seed: 707,
    bpm: 104,
    rootMidi: 66, // F#4
    scale: "minor",
    chords: [
      [0, 2, 4, 6], // F#m7
      [5, 7, 9, 11], // Dmaj7
      [2, 4, 6, 8], // Amaj7
      [4, 6, 8, 10], // C#m7
    ],
    motifA: [4, 2, 0, null, 2, 4, 5, 4, 2, null, 3, 2, 0, -1, 0, null],
    motifB: [7, 6, 4, 2, 4, 5, 7, null, 6, 4, 3, 2, 4, 2, 0, null],
    arpPattern: [0, 1, 3, 2, 1, 3, 2, 0],
    bassPattern: [0, 0, 4, 0, 0, 2, 4, 2],
    drumStyle: "electronic",
    leadTimbre: "glassBell",
    padTimbre: "fmEpiano",
    bassTimbre: "subSaw",
    swing: 0,
    delaySec: 0.288,
    delayMix: 0.26,
    fadeInSec: 0.6,
    fadeOutSec: 2.8,
  },
  "horizon-theme": {
    seed: 808,
    bpm: 96,
    rootMidi: 61, // C#4
    scale: "minor",
    chords: [
      [0, 2, 4, 6], // C#m7
      [5, 7, 9, 11], // Amaj7
      [2, 4, 6, 8], // Emaj7
      [4, 6, 8, 10], // G#m7
    ],
    motifA: [0, null, 2, 4, 5, null, 4, 2, 4, null, 6, 7, 6, 4, 2, null],
    motifB: [7, null, 9, 7, 6, 4, 5, null, 4, 2, 4, 6, 4, 2, 0, null],
    arpPattern: [0, 2, 1, 3, 2, 3],
    bassPattern: [0, null, 0, 0, null, 4, 2, 0],
    drumStyle: "cinematic",
    leadTimbre: "warmPulse",
    padTimbre: "detunedPad",
    bassTimbre: "subSaw",
    swing: 0,
    delaySec: 0.312,
    delayMix: 0.27,
    fadeInSec: 0.9,
    fadeOutSec: 3.0,
  },
};

function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function scaleDegreeToMidi(rootMidi, scaleName, degree) {
  const intervals = SCALES[scaleName];
  const len = intervals.length;
  const octave = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  return rootMidi + octave * 12 + intervals[idx];
}

function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt;
    return x + x - x * x - 1;
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt;
    return x * x + x + x + 1;
  }
  return 0;
}

function oscPolyBlepSaw(phase01, dt) {
  return 2 * phase01 - 1 - polyBlep(phase01, dt);
}

function oscPolyBlepPulse(phase01, dt, width = 0.5) {
  let v = phase01 < width ? 1 : -1;
  v += polyBlep(phase01, dt);
  v -= polyBlep((phase01 - width + 1) % 1, dt);
  return v;
}

function oscTriangle(phase01) {
  return 1 - 4 * Math.abs(Math.round(phase01 - 0.25) - (phase01 - 0.25));
}

function adsr(t, dur, a, d, s, r) {
  if (t < 0) return 0;
  const releaseStart = Math.max(a + d, dur - r);
  if (t >= dur) return 0;
  if (t < a) return a > 0 ? t / a : 1;
  if (t < a + d) {
    const k = (t - a) / d;
    return 1 - (1 - s) * k;
  }
  if (t < releaseStart) return s;
  const relLen = Math.max(0.005, dur - releaseStart);
  return s * Math.max(0, 1 - (t - releaseStart) / relLen);
}

function createAbortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  if (typeof signal?.reason === "string" && signal.reason) {
    return new DOMException(signal.reason, "AbortError");
  }
  return new DOMException("Soundtrack synthesis aborted", "AbortError");
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

function yieldToEventLoop(signal) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      if (signal?.aborted) {
        reject(createAbortError(signal));
      } else {
        resolve();
      }
    }, 0);
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

function buildTrackEvents(spec, durationSec) {
  const secPerBeat = 60 / spec.bpm;
  const barSec = secPerBeat * 4;
  const totalBars = Math.floor(durationSec / barSec);
  const events = [];

  const pushNote = (startSec, durSec, kind, freq, vel, pan = 0) => {
    if (startSec >= durationSec - 0.15) return;
    const clampedDur = Math.min(durSec, durationSec - startSec);
    if (clampedDur <= 0.02) return;
    events.push({
      startSample: Math.floor(startSec * SAMPLE_RATE),
      endSample: Math.floor((startSec + clampedDur) * SAMPLE_RATE),
      kind,
      freq,
      vel,
      pan,
      durSec: clampedDur,
    });
  };

  for (let bar = 0; bar < totalBars; bar++) {
    const barStart = bar * barSec;
    const progress = bar / Math.max(1, totalBars - 1);
    const isIntro = bar < 2;
    const isOutro = bar >= totalBars - 2;
    const isBSection = !isIntro && !isOutro && bar >= Math.floor(totalBars * 0.4) && bar < Math.floor(totalBars * 0.72);

    const chord = spec.chords[bar % spec.chords.length];
    const chordRootDegree = chord[0];

    // 1. Harmony / Pad / Electric Piano
    const padVel = isIntro ? 0.18 : isOutro ? 0.15 : 0.24;
    for (let i = 0; i < chord.length; i++) {
      const midi = scaleDegreeToMidi(spec.rootMidi - 12, spec.scale, chord[i]);
      const pan = (i - 1.5) * 0.22;
      pushNote(barStart, barSec * 0.98, spec.padTimbre, midiToFreq(midi), padVel, pan);
    }

    // 2. Arpeggiated texture (subtle in intro/B/outro, rhythmic sparkle)
    if (!isOutro) {
      const arpSteps = 8;
      const stepSec = barSec / arpSteps;
      for (let s = 0; s < arpSteps; s++) {
        const chordDegree = chord[spec.arpPattern[s % spec.arpPattern.length] % chord.length];
        const midi = scaleDegreeToMidi(spec.rootMidi, spec.scale, chordDegree + (isBSection ? 7 : 0));
        const swingOffset = s % 2 === 1 ? stepSec * spec.swing : 0;
        const vel = isIntro ? 0.08 : 0.13;
        pushNote(
          barStart + s * stepSec + swingOffset,
          stepSec * 0.85,
          "arpPluck",
          midiToFreq(midi),
          vel,
          (s % 2 === 0 ? -0.35 : 0.35)
        );
      }
    }

    // 3. Bassline (enters after bar 0, drops out on final bar)
    if (bar >= 1 && bar < totalBars - 1) {
      const bassSteps = 8;
      const stepSec = barSec / bassSteps;
      for (let s = 0; s < bassSteps; s++) {
        const degOffset = spec.bassPattern[s % spec.bassPattern.length];
        if (degOffset === null) continue;
        const midi = scaleDegreeToMidi(spec.rootMidi - 24, spec.scale, chordRootDegree + degOffset);
        const swingOffset = s % 2 === 1 ? stepSec * spec.swing : 0;
        pushNote(
          barStart + s * stepSec + swingOffset,
          stepSec * 0.88,
          spec.bassTimbre,
          midiToFreq(midi),
          0.34,
          0
        );
      }
    }

    // 4. Melodic Motif (plays in A and B sections, rests in first intro bar & last outro bar)
    if (bar >= 1 && bar < totalBars - 1) {
      const motif = isBSection ? spec.motifB : spec.motifA;
      const halfPhrase = bar % 2;
      const stepSec = barSec / 8;
      for (let s = 0; s < 8; s++) {
        const deg = motif[halfPhrase * 8 + s];
        if (deg === null || deg === undefined) continue;
        const midi = scaleDegreeToMidi(spec.rootMidi + 12, spec.scale, deg);
        const swingOffset = s % 2 === 1 ? stepSec * spec.swing : 0;
        const vel = isIntro || isOutro ? 0.18 : 0.28 + 0.04 * Math.sin(progress * Math.PI);
        pushNote(
          barStart + s * stepSec + swingOffset,
          stepSec * 1.35,
          spec.leadTimbre,
          midiToFreq(midi),
          vel,
          0.12 * Math.sin((bar + s) * 0.7)
        );
      }
    }

    // 5. Drum Groove (bar >= 1 and < totalBars - 1, lighter in intro/outro)
    if (bar >= 1 && bar < totalBars - 1) {
      const drumSteps = 16;
      const stepSec = barSec / drumSteps;
      for (let s = 0; s < drumSteps; s++) {
        const swingOffset = s % 2 === 1 ? stepSec * spec.swing : 0;
        const t = barStart + s * stepSec + swingOffset;

        if (spec.drumStyle === "synthwave" || spec.drumStyle === "nudisco") {
          if (s % 4 === 0) pushNote(t, 0.18, "kick", 55, 0.55, 0);
          if (s === 4 || s === 12) pushNote(t, 0.22, "snare", 180, 0.36, -0.05);
          if (s % 2 === 0 || spec.drumStyle === "nudisco") {
            pushNote(t, 0.07, "hat", 6500, s % 4 === 2 ? 0.15 : 0.08, 0.25);
          }
        } else if (spec.drumStyle === "chillhop") {
          if (s === 0 || s === 7 || s === 10) pushNote(t, 0.2, "kick", 50, 0.52, 0);
          if (s === 4 || s === 12) pushNote(t, 0.19, "snare", 165, 0.3, -0.08);
          if (s % 2 === 0) pushNote(t, 0.06, "hat", 5200, s % 4 === 2 ? 0.11 : 0.06, 0.22);
        } else if (spec.drumStyle === "chiptune") {
          if (s === 0 || s === 6 || s === 8) pushNote(t, 0.12, "kick", 65, 0.5, 0);
          if (s === 4 || s === 12) pushNote(t, 0.12, "snare", 220, 0.32, 0.1);
          if (s % 2 === 0) pushNote(t, 0.04, "hat", 8000, 0.1, -0.2);
        } else if (spec.drumStyle === "halftime") {
          if (s === 0 || s === 10) pushNote(t, 0.22, "kick", 48, 0.54, 0);
          if (s === 8) pushNote(t, 0.24, "snare", 175, 0.34, 0.06);
          if (s % 2 === 1) pushNote(t, 0.08, "hat", 6000, 0.09, -0.22);
        } else if (spec.drumStyle === "electronic" || spec.drumStyle === "cinematic") {
          if (s === 0 || (spec.drumStyle === "electronic" && s === 10)) {
            pushNote(t, 0.22, "kick", 52, 0.52, 0);
          }
          if (s === 4 || s === 12) pushNote(t, 0.2, "snare", 170, 0.28, -0.08);
          if (s % 4 === 2) pushNote(t, 0.09, "hat", 5800, 0.1, 0.24);
        } else {
          // ambient
          if (s === 0) pushNote(t, 0.24, "kick", 46, 0.34, 0);
          if (s === 8 || s === 14) pushNote(t, 0.1, "hat", 4800, 0.06, s === 8 ? -0.3 : 0.3);
        }
      }
    }
  }

  events.sort((a, b) => a.startSample - b.startSample);
  return events;
}

function createActiveVoice(ev, rng) {
  return {
    ...ev,
    phase: rng(),
    phase2: rng(),
    lpState: 0,
    noiseSeed: (rng() * 0xffffffff) >>> 0,
  };
}

function renderVoiceSample(voice, sampleIdx, rng) {
  const t = (sampleIdx - voice.startSample) / SAMPLE_RATE;
  const dur = voice.durSec;
  const dt = voice.freq / SAMPLE_RATE;
  let sample = 0;

  switch (voice.kind) {
    case "warmPulse": {
      const env = adsr(t, dur, 0.015, 0.12, 0.65, 0.14);
      const vib = 1 + 0.003 * Math.sin(TWO_PI * 5.2 * t);
      voice.phase = (voice.phase + dt * vib) % 1;
      const raw = 0.65 * oscPolyBlepPulse(voice.phase, dt, 0.35) + 0.35 * oscTriangle(voice.phase);
      voice.lpState += 0.18 * (raw - voice.lpState);
      sample = voice.lpState * env * voice.vel;
      break;
    }
    case "softFlute": {
      const env = adsr(t, dur, 0.04, 0.15, 0.72, 0.16);
      const vib = 1 + 0.004 * Math.sin(TWO_PI * 4.8 * t);
      voice.phase = (voice.phase + dt * vib) % 1;
      const tone = 0.75 * Math.sin(TWO_PI * voice.phase) + 0.25 * oscTriangle(voice.phase);
      sample = tone * env * voice.vel;
      break;
    }
    case "chipLead": {
      const env = adsr(t, dur, 0.005, 0.08, 0.6, 0.06);
      voice.phase = (voice.phase + dt) % 1;
      sample = oscPolyBlepPulse(voice.phase, dt, 0.25) * env * voice.vel * 0.72;
      break;
    }
    case "fmPluck": {
      const env = adsr(t, dur, 0.005, 0.18, 0.22, 0.12);
      const modEnv = Math.exp(-t * 14);
      voice.phase = (voice.phase + dt) % 1;
      voice.phase2 = (voice.phase2 + dt * 2) % 1;
      const mod = Math.sin(TWO_PI * voice.phase2) * 1.8 * modEnv;
      sample = Math.sin(TWO_PI * voice.phase + mod) * env * voice.vel;
      break;
    }
    case "glassBell": {
      const env = adsr(t, dur, 0.008, 0.35, 0.25, 0.25);
      const modEnv = Math.exp(-t * 7);
      voice.phase = (voice.phase + dt) % 1;
      voice.phase2 = (voice.phase2 + dt * 3.0) % 1;
      const mod = Math.sin(TWO_PI * voice.phase2) * 1.3 * modEnv;
      sample = Math.sin(TWO_PI * voice.phase + mod) * env * voice.vel;
      break;
    }
    case "arpPluck": {
      const env = adsr(t, dur, 0.004, 0.11, 0.18, 0.08);
      voice.phase = (voice.phase + dt) % 1;
      const raw = 0.6 * oscTriangle(voice.phase) + 0.4 * Math.sin(TWO_PI * voice.phase);
      sample = raw * env * voice.vel;
      break;
    }
    case "detunedPad": {
      const env = adsr(t, dur, 0.25, 0.3, 0.78, 0.35);
      voice.phase = (voice.phase + dt * 0.997) % 1;
      voice.phase2 = (voice.phase2 + dt * 1.003) % 1;
      const raw = 0.5 * (oscPolyBlepSaw(voice.phase, dt) + oscPolyBlepSaw(voice.phase2, dt));
      voice.lpState += 0.06 * (raw - voice.lpState);
      sample = voice.lpState * env * voice.vel;
      break;
    }
    case "fmEpiano": {
      const env = adsr(t, dur, 0.01, 0.35, 0.48, 0.22);
      const modEnv = Math.exp(-t * 9);
      voice.phase = (voice.phase + dt) % 1;
      voice.phase2 = (voice.phase2 + dt * 1) % 1;
      const mod = Math.sin(TWO_PI * voice.phase2) * 1.1 * modEnv;
      sample = Math.sin(TWO_PI * voice.phase + mod) * env * voice.vel;
      break;
    }
    case "chipChord": {
      const env = adsr(t, dur, 0.01, 0.12, 0.55, 0.1);
      voice.phase = (voice.phase + dt) % 1;
      sample = oscTriangle(voice.phase) * env * voice.vel;
      break;
    }
    case "subSaw": {
      const env = adsr(t, dur, 0.008, 0.09, 0.72, 0.08);
      voice.phase = (voice.phase + dt) % 1;
      const raw = 0.55 * Math.sin(TWO_PI * voice.phase) + 0.45 * oscPolyBlepSaw(voice.phase, dt);
      voice.lpState += 0.11 * (raw - voice.lpState);
      sample = voice.lpState * env * voice.vel;
      break;
    }
    case "warmSub": {
      const env = adsr(t, dur, 0.01, 0.12, 0.75, 0.1);
      voice.phase = (voice.phase + dt) % 1;
      sample = (0.75 * Math.sin(TWO_PI * voice.phase) + 0.25 * oscTriangle(voice.phase)) * env * voice.vel;
      break;
    }
    case "chipBass": {
      const env = adsr(t, dur, 0.004, 0.08, 0.65, 0.05);
      voice.phase = (voice.phase + dt) % 1;
      sample = oscPolyBlepPulse(voice.phase, dt, 0.5) * env * voice.vel * 0.65;
      break;
    }
    case "kick": {
      const env = Math.exp(-t * 22);
      const pitchSweep = voice.freq + 115 * Math.exp(-t * 48);
      voice.phase = (voice.phase + pitchSweep / SAMPLE_RATE) % 1;
      const click = t < 0.008 ? (1 - t / 0.008) * 0.25 : 0;
      sample = (Math.sin(TWO_PI * voice.phase) * env + click) * voice.vel;
      break;
    }
    case "snare": {
      const env = Math.exp(-t * 24);
      const noise = rng() * 2 - 1;
      voice.phase = (voice.phase + voice.freq / SAMPLE_RATE) % 1;
      const body = Math.sin(TWO_PI * voice.phase) * Math.exp(-t * 36) * 0.45;
      voice.lpState += 0.35 * (noise - voice.lpState);
      sample = (voice.lpState * 0.75 + body) * env * voice.vel;
      break;
    }
    case "hat": {
      const env = Math.exp(-t * 58);
      const noise = rng() * 2 - 1;
      const hp = noise - voice.lpState;
      voice.lpState += 0.55 * (noise - voice.lpState);
      sample = hp * env * voice.vel;
      break;
    }
    default:
      break;
  }

  return sample;
}

function writeWavHeader(view, numFrames) {
  const dataBytes = numFrames * BLOCK_ALIGN;
  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
  view.setUint16(22, NUM_CHANNELS, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * BLOCK_ALIGN, true); // ByteRate
  view.setUint16(32, BLOCK_ALIGN, true);
  view.setUint16(34, BITS_PER_SAMPLE, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
}

/**
 * Procedurally synthesize a track by id into a WAV Blob compatible with HTMLAudioElement.
 * Synthesis runs in bounded chunks, yielding to the event loop and aborting promptly on signal.
 * @param {string} id
 * @param {AbortSignal} [signal]
 * @returns {Promise<Blob>}
 */
export async function synthesize(id, signal) {
  throwIfAborted(signal);

  const track = tracks.find((t) => t.id === id);
  const spec = TRACK_SPECS[id];
  if (!track || !spec) {
    throw new Error(`Unknown soundtrack track id: ${String(id)}`);
  }

  const totalFrames = Math.round(track.duration * SAMPLE_RATE);
  const wavBytes = new Uint8Array(WAV_HEADER_BYTES + totalFrames * BLOCK_ALIGN);
  const view = new DataView(wavBytes.buffer);
  writeWavHeader(view, totalFrames);

  const events = buildTrackEvents(spec, track.duration);
  const rng = createRng(spec.seed);
  const activeVoices = [];
  let eventCursor = 0;

  // Stereo ping-pong delay buffer
  const delayFrames = Math.max(1, Math.round(spec.delaySec * SAMPLE_RATE));
  const delayL = new Float32Array(delayFrames);
  const delayR = new Float32Array(delayFrames);
  let delayIdx = 0;

  const fadeInFrames = Math.max(1, Math.round(spec.fadeInSec * SAMPLE_RATE));
  const fadeOutFrames = Math.max(1, Math.round(spec.fadeOutSec * SAMPLE_RATE));
  const fadeOutStart = Math.max(0, totalFrames - fadeOutFrames);

  for (let chunkStart = 0; chunkStart < totalFrames; chunkStart += CHUNK_FRAMES) {
    throwIfAborted(signal);
    const chunkEnd = Math.min(totalFrames, chunkStart + CHUNK_FRAMES);

    for (let i = chunkStart; i < chunkEnd; i++) {
      while (eventCursor < events.length && events[eventCursor].startSample <= i) {
        if (events[eventCursor].endSample > i) {
          activeVoices.push(createActiveVoice(events[eventCursor], rng));
        }
        eventCursor++;
      }

      let dryL = 0;
      let dryR = 0;

      for (let v = activeVoices.length - 1; v >= 0; v--) {
        const voice = activeVoices[v];
        if (i >= voice.endSample) {
          activeVoices.splice(v, 1);
          continue;
        }
        const s = renderVoiceSample(voice, i, rng);
        const panAngle = (voice.pan + 1) * (Math.PI * 0.25);
        dryL += s * Math.cos(panAngle);
        dryR += s * Math.sin(panAngle);
      }

      // Stereo ping-pong delay
      const tapL = delayL[delayIdx];
      const tapR = delayR[delayIdx];
      delayL[delayIdx] = dryL * 0.45 + tapR * 0.36;
      delayR[delayIdx] = dryR * 0.45 + tapL * 0.36;
      delayIdx = (delayIdx + 1) % delayFrames;

      let outL = dryL + tapL * spec.delayMix;
      let outR = dryR + tapR * spec.delayMix;

      // Clean fade-in & fade-out envelope
      let masterEnv = 1;
      if (i < fadeInFrames) {
        masterEnv *= i / fadeInFrames;
      }
      if (i >= fadeOutStart) {
        masterEnv *= Math.max(0, (totalFrames - 1 - i) / fadeOutFrames);
      }

      // Soft saturation & tasteful headroom
      outL = Math.tanh(outL * 1.15) * 0.82 * masterEnv;
      outR = Math.tanh(outR * 1.15) * 0.82 * masterEnv;

      const pcmL = Math.max(-32768, Math.min(32767, Math.round(outL * 32767)));
      const pcmR = Math.max(-32768, Math.min(32767, Math.round(outR * 32767)));

      const byteOffset = WAV_HEADER_BYTES + i * BLOCK_ALIGN;
      view.setInt16(byteOffset, pcmL, true);
      view.setInt16(byteOffset + 2, pcmR, true);
    }

    if (chunkEnd < totalFrames) {
      await yieldToEventLoop(signal);
    }
  }

  throwIfAborted(signal);
  return new Blob([wavBytes], { type: "audio/wav" });
}
