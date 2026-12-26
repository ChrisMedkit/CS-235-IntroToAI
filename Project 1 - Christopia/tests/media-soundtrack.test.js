// Unit tests for apps/media/soundtrack.js. Run: node --test tests/media-soundtrack.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { tracks, stations, synthesize } from "../apps/media/soundtrack.js";

function parseWav(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const ascii = (offset, len) =>
    String.fromCharCode(...new Uint8Array(arrayBuffer, offset, len));

  return {
    riff: ascii(0, 4),
    chunkSize: view.getUint32(4, true),
    wave: ascii(8, 4),
    fmt: ascii(12, 4),
    fmtSize: view.getUint32(16, true),
    audioFormat: view.getUint16(20, true),
    numChannels: view.getUint16(22, true),
    sampleRate: view.getUint32(24, true),
    byteRate: view.getUint32(28, true),
    blockAlign: view.getUint16(32, true),
    bitsPerSample: view.getUint16(34, true),
    dataTag: ascii(36, 4),
    dataSize: view.getUint32(40, true),
    samples: new Int16Array(arrayBuffer, 44),
  };
}

test("tracks metadata: >= 6 distinct 40-75s tracks across 2 themed virtual CDs", () => {
  assert.ok(Array.isArray(tracks), "tracks must be an array");
  assert.ok(tracks.length >= 6, `expected >= 6 tracks, got ${tracks.length}`);

  const ids = new Set();
  const titles = new Set();
  const albums = new Map();

  for (const track of tracks) {
    assert.equal(typeof track.id, "string");
    assert.ok(track.id.length > 0);
    assert.equal(typeof track.title, "string");
    assert.ok(track.title.length > 0);
    assert.equal(typeof track.artist, "string");
    assert.ok(track.artist.length > 0);
    assert.equal(typeof track.album, "string");
    assert.ok(track.album.length > 0);
    assert.equal(typeof track.genre, "string");
    assert.ok(track.genre.length > 0);
    assert.equal(typeof track.duration, "number");
    assert.ok(
      track.duration >= 40 && track.duration <= 75,
      `track ${track.id} duration ${track.duration}s outside 40-75s`,
    );

    assert.ok(!ids.has(track.id), `duplicate track id: ${track.id}`);
    assert.ok(!titles.has(track.title), `duplicate track title: ${track.title}`);
    ids.add(track.id);
    titles.add(track.title);
    albums.set(track.album, (albums.get(track.album) ?? 0) + 1);
  }

  assert.equal(albums.size, 2, `expected 2 virtual CDs, got ${albums.size}`);
  for (const [album, count] of albums) {
    assert.ok(count >= 3, `virtual CD "${album}" should have at least 3 tracks`);
  }
});

test("stations metadata: curated offline playlists reference valid tracks", () => {
  assert.ok(Array.isArray(stations), "stations must be an array");
  assert.ok(stations.length >= 2, "expected at least 2 stations");

  const validTrackIds = new Set(tracks.map((t) => t.id));
  const stationIds = new Set();

  for (const station of stations) {
    assert.equal(typeof station.id, "string");
    assert.ok(station.id.length > 0);
    assert.ok(!stationIds.has(station.id), `duplicate station id: ${station.id}`);
    stationIds.add(station.id);

    assert.equal(typeof station.name, "string");
    assert.ok(station.name.length > 0);
    assert.ok(Array.isArray(station.trackIds) && station.trackIds.length >= 2);
    for (const tid of station.trackIds) {
      assert.ok(validTrackIds.has(tid), `station ${station.id} references unknown track ${tid}`);
    }
  }
});

test("synthesize: produces valid HTMLAudioElement-compatible WAV with clean fades & audio", async () => {
  const firstTrack = tracks[0];
  const blob = await synthesize(firstTrack.id);

  assert.ok(blob instanceof Blob, "synthesize must return a Blob");
  assert.equal(blob.type, "audio/wav");

  const buf = await blob.arrayBuffer();
  const wav = parseWav(buf);

  assert.equal(wav.riff, "RIFF");
  assert.equal(wav.wave, "WAVE");
  assert.equal(wav.fmt, "fmt ");
  assert.equal(wav.fmtSize, 16);
  assert.equal(wav.audioFormat, 1); // PCM
  assert.equal(wav.numChannels, 2);
  assert.equal(wav.sampleRate, 44100);
  assert.equal(wav.bitsPerSample, 16);
  assert.equal(wav.blockAlign, 4);
  assert.equal(wav.byteRate, 44100 * 4);
  assert.equal(wav.dataTag, "data");
  assert.equal(wav.chunkSize, 36 + wav.dataSize);

  const expectedFrames = Math.round(firstTrack.duration * wav.sampleRate);
  assert.equal(wav.dataSize, expectedFrames * wav.blockAlign);
  assert.equal(wav.samples.length, expectedFrames * wav.numChannels);

  // Check audio energy, no hard clipping, and clean fades
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < wav.samples.length; i++) {
    const abs = Math.abs(wav.samples[i]);
    if (abs > peak) peak = abs;
    sumSq += wav.samples[i] * wav.samples[i];
  }
  const rms = Math.sqrt(sumSq / wav.samples.length);
  assert.ok(rms > 800, `expected audible RMS > 800, got ${rms.toFixed(1)}`);
  assert.ok(peak > 4000 && peak < 32767, `expected clean peak in (4000, 32767), got ${peak}`);

  // Clean fade-in (first frame is 0, first 5ms is very quiet)
  assert.equal(wav.samples[0], 0);
  assert.equal(wav.samples[1], 0);

  // Clean fade-out (last 5ms is near zero)
  const tailStart = wav.samples.length - 440;
  let tailPeak = 0;
  for (let i = tailStart; i < wav.samples.length; i++) {
    const abs = Math.abs(wav.samples[i]);
    if (abs > tailPeak) tailPeak = abs;
  }
  assert.ok(tailPeak < 500, `expected clean fade-out tail peak < 500, got ${tailPeak}`);
});

test("synthesize: all tracks synthesize cleanly and produce distinct waveforms", async () => {
  const fingerprints = new Set();

  for (const track of tracks) {
    const blob = await synthesize(track.id);
    assert.equal(blob.type, "audio/wav");
    const buf = await blob.arrayBuffer();
    const wav = parseWav(buf);

    assert.equal(wav.riff, "RIFF");
    assert.equal(wav.dataSize, Math.round(track.duration * wav.sampleRate) * wav.blockAlign);

    // Sample a slice from the middle of the track to verify non-silence & distinctness
    const mid = Math.floor(wav.samples.length * 0.45);
    let midEnergy = 0;
    let hash = 0;
    for (let i = mid; i < mid + 4096; i++) {
      midEnergy += Math.abs(wav.samples[i]);
      hash = (hash * 31 + wav.samples[i]) | 0;
    }
    assert.ok(midEnergy > 50000, `track ${track.id} mid-section appears too quiet`);
    assert.ok(!fingerprints.has(hash), `track ${track.id} collided on waveform fingerprint`);
    fingerprints.add(hash);
  }
});

test("synthesize: rejects unknown track id", async () => {
  await assert.rejects(() => synthesize("non-existent-track"), /Unknown soundtrack track id/);
});

test("synthesize: yields to event loop during bounded synthesis", async () => {
  let timerRanWhileSynthesizing = false;
  const promise = synthesize(tracks[0].id);

  // Schedule a macrotask timer after starting synthesis; bounded chunking must let it run before completion.
  setTimeout(() => {
    timerRanWhileSynthesizing = true;
  }, 0);

  await promise;
  assert.equal(timerRanWhileSynthesizing, true, "synthesize should yield to the event loop");
});

test("synthesize: pre-aborted signal rejects immediately with AbortError", async () => {
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => synthesize(tracks[0].id, controller.signal),
    (err) => err?.name === "AbortError",
  );
});

test("synthesize: mid-flight abort cancels promptly", async () => {
  const controller = new AbortController();
  const start = performance.now();

  const promise = synthesize(tracks[tracks.length - 1].id, controller.signal);
  setTimeout(() => controller.abort(), 5);

  await assert.rejects(
    () => promise,
    (err) => err?.name === "AbortError",
  );
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 1000, `expected prompt abort (<1000ms), took ${elapsed.toFixed(1)}ms`);
});
