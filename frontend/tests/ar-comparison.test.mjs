import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { deviceUp, useViroFrameCounter } from "../experiments/ar-comparison/camera-preview.js";
import { createPlacementMath, projectTinyvioFrame } from "../experiments/ar-comparison/renderers.js";
import { getScanHint, selectFloorHit } from "../experiments/ar-comparison/placement.js";

test("ReactVision verarbeitet neue Firefox-Kamerabilder mit identischem Zeitstempel genau einmal", () => {
  const session = {
    lumaFrames: true,
    presentedFrames: -1,
    lastFrameTime: -1,
    openLumaFrame(video) { return { timestamp: video.timestamp }; }
  };
  useViroFrameCounter(session);
  function process(presented, timestamp) {
    session.presentedFrames = presented;
    const frame = session.openLumaFrame({ timestamp });
    if (frame.timestamp === session.lastFrameTime) return false;
    session.lastFrameTime = frame.timestamp;
    return true;
  }
  assert.equal(process(10, 1000000), true);
  assert.equal(process(10, 1000000), false);
  assert.equal(process(11, 1000000), true);
  assert.equal(process(11, 1000000), false);
  assert.equal(process(14, 1000000), true);
  assert.equal(process(15, 1033333), true);
  assert.equal(process(-1, 1033333), false);
  assert.equal(process(-1, 1066666), true);
});

test("Die Testseite erklärt fehlenden Maßstab und fehlende Bodenabdeckung getrennt", () => {
  assert.match(getScanHint({ confidence: 2, reason: 0 }), /Maßstab/);
  assert.match(getScanHint({ confidence: 0, reason: 2 }), /seitlich/);
  assert.match(getScanHint({ confidence: 3, reason: 4 }), /Licht/);
  assert.match(getScanHint({ tracking: true, hasFloor: false }), /Bodenfläche/);
  assert.match(getScanHint({ tracking: true, hasFloor: true }), /Bildmitte/);
});

test("tinyvio trifft nur die tatsächlich erfasste Bodenfläche vor der Kamera", () => {
  // OpenCV: Kamera in 1,5 m Höhe, um 45° zum Boden geneigt, Welt mit Z nach oben.
  const angle = -3 * Math.PI / 8;
  const pose = { position: [0, 0, 1.5], quaternion: [Math.sin(angle), 0, 0, Math.cos(angle)] };
  const floor = {
    id: "7", center: [0, 1.5, 0], normal: [0, 0, 1],
    boundary: [ -1, 1, 0, 1, 1, 0, 1, 2, 0, -1, 2, 0 ]
  };
  const { containsPoint } = createPlacementMath();
  const { cameraPose, hits, planes } = projectTinyvioFrame({ pose, planes: [floor] });
  assert.deepEqual(cameraPose.position, [0, 1.5, -0]);
  const hit = selectFloorHit(hits, planes, cameraPose.position, containsPoint);
  assert.equal(hit.anchorId, "7");
  assert.ok(Math.abs(hit.position[1]) < 1e-6);
  assert.ok(Math.abs(hit.position[2] + 1.5) < 1e-6);
  const outside = projectTinyvioFrame({ pose, planes: [{ ...floor, boundary: [1, 1, 0, 2, 1, 0, 2, 2, 0] }] });
  assert.equal(selectFloorHit(outside.hits, outside.planes, cameraPose.position, containsPoint), undefined);
  assert.equal(projectTinyvioFrame({ pose: undefined, planes: [] }).cameraPose, undefined);
});

test("Bei geneigtem Trackingraum bestimmen Schwerkraft und Bodennormale Höhe und Modellrotation", () => {
  const math = createPlacementMath();
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 3);
  const normal = new Vector3(0, 1, 0).applyQuaternion(tilt).toArray();
  const position = normal.map((v) => v * 0.6);
  const hit = { kind: "plane", anchorId: "a", normal, position: [0, 0, 0] };
  const floor = { alignment: "HorizontalUpward", normal, center: hit.position, polygon: [[-1, -1], [1, -1], [0, 1]] };
  const planes = new Map([["a", floor]]);
  const up = math.worldUp(tilt.toArray(), deviceUp({ beta: 90, gamma: 0 }), 0);
  assert.equal(selectFloorHit([hit], planes, position, math.containsPoint, up), hit);
  assert.equal(selectFloorHit([hit], planes, position, math.containsPoint, [0, 1, 0]), undefined);
  assert.equal(selectFloorHit([hit], planes, normal.map(v => v * 0.2), math.containsPoint, up), undefined);
  const q = math.anchorRotation(tilt.toArray(), normal);
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(q).distanceTo(new Vector3(...normal)) < 1e-6);
  floor.alignment = "Vertical";
  assert.equal(selectFloorHit([hit], planes, position, math.containsPoint, up), undefined);
});

test("Die Hochachse bleibt bei gedrehtem Display korrekt, ungültige Sensorwerte werden verworfen", () => {
  const math = createPlacementMath();
  const identity = [0, 0, 0, 1];
  const up = math.worldUp(identity, deviceUp({ beta: 0, gamma: -90 }), 90);
  assert.ok(new Vector3(...up).distanceTo(new Vector3(0, 1, 0)) < 1e-6);
  assert.equal(deviceUp({ beta: null, gamma: 0 }), undefined);
  assert.equal(math.worldUp(identity, undefined, 0), undefined);
});
