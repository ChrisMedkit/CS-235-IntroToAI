import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

const hasRenderer = existsSync(new URL("../apps/universe/universe-renderer.js", import.meta.url));

test(
  "universe-scene projection, orbit ellipse, and narrow-phone de-occlusion",
  { skip: !hasRenderer ? "waiting for apps/universe/universe-renderer.js" : false },
  async () => {
    const {
      projectOrbitEllipse,
      resolveFocusAnchorPositions,
      computeUniverseFrame,
    } = await import("../apps/universe/universe-scene.js");

    // 1. Exact orbit ellipse projection
    const ellipse = projectOrbitEllipse(
      { x: 200, y: 150 },
      { x: 1, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
      0,
      Math.PI / 6,
      100,
    );
    assert.equal(ellipse.x, 200);
    assert.equal(ellipse.y, 150);
    assert.ok(Math.abs(ellipse.rx - 100) < 1e-6);
    assert.ok(Math.abs(ellipse.ry - 50) < 1e-6);
    assert.ok(Number.isFinite(ellipse.angle));

    // 2. Narrow phone focus de-occlusion (360x480 and 320x320)
    const narrowSats = Array.from({ length: 6 }, (_, i) => ({
      id: `tool-${i}`,
      x: 180,
      y: 220,
    }));
    const resolved = resolveFocusAnchorPositions(
      narrowSats,
      { x: 180, y: 210, r: 44 },
      360,
      480,
    );
    assert.equal(resolved.size, 6);
    for (const pos of resolved.values()) {
      assert.ok(pos.x >= 72 && pos.x <= 288, `x=${pos.x} within 360px viewport`);
      assert.ok(pos.y >= 28 && pos.y <= 448, `y=${pos.y} within 480px viewport`);
    }

    const phone320Sats = Array.from({ length: 6 }, (_, i) => ({
      id: `p320-${i}`,
      x: 160,
      y: 150,
    }));
    const resolved320 = resolveFocusAnchorPositions(
      phone320Sats,
      { x: 160, y: 150, r: 40 },
      320,
      320,
    );
    assert.equal(resolved320.size, 6);
    for (const pos of resolved320.values()) {
      assert.ok(pos.x >= 72 && pos.x <= 248, `x=${pos.x} within 320px viewport`);
      assert.ok(pos.y >= 28 && pos.y <= 288, `y=${pos.y} within 320px viewport`);
    }

    // 3. Full frame composition
    const frame = computeUniverseFrame({
      width: 960,
      height: 600,
      dpr: 2,
      time: 1.5,
      planets: [
        { id: "math", name: "Mathematics", satellites: [{ id: "matrix" }, { id: "plotter" }] },
        { id: "cs", name: "Computer Science", satellites: [{ id: "sorting" }] },
        { id: "social", name: "Social", satellites: [{ id: "forum" }] },
      ],
      selectedId: null,
      focusBlend: 0,
      cameraTarget: { x: 0, y: 0, z: 0 },
      yaw: 0.2,
      pitch: 0.3,
      zoom: 1,
    });

    assert.equal(frame.planets.length, 3);
    assert.equal(frame.satellites.length, 4);
    assert.ok(frame.orbits.length >= 3);
    assert.deepEqual(
      frame.secrets.map((s) => s.id),
      ["comet", "signal"],
    );
    for (const p of frame.planets) {
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && p.r > 0 && Number.isFinite(p.z));
    }
  },
);

test(
  "createUniverseScene throws synchronously on invalid root",
  { skip: !hasRenderer ? "waiting for apps/universe/universe-renderer.js" : false },
  async () => {
    const { createUniverseScene } = await import("../apps/universe/universe-scene.js");
    assert.throws(() => createUniverseScene({ root: null, planets: [] }), TypeError);
  },
);
