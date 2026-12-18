import assert from "node:assert/strict";
import test from "node:test";
import { Euler, Quaternion, Vector3 } from "three";
import { correctViroGyro, deviceUp, useViroFrameCounter } from "../experiments/ar-comparison/camera-preview.js";
import { createPlacementMath, createViroView, projectTinyvioFrame } from "../experiments/ar-comparison/renderers.js";
import { createViroPlacementGate, createViroVisibility, getScanHint, selectFloorHit } from "../experiments/ar-comparison/placement.js";

test("Viro misst vor der Verankerung und verwendet Bogenmaß für Kreis, Anker und Modell", async () => {
  const nodes = [];
  const scene = {
    getRootNode: () => ({}),
    createNode() {
      const node = {};
      nodes.push(node);
      return node;
    },
    setNodePosition(node, ...xyz) { node.position = xyz; },
    setNodeRotation(node, ...xyz) { node.rotation = new Euler(...xyz, "ZYX"); },
    setNodeScale(node, ...xyz) { node.scale = xyz; },
    getNodeBoundingBox() {
      assert.equal(anchor.position, undefined);
      assert.equal(anchor.rotation, undefined);
      return { minX: 2, maxX: 24, minY: -0.05, maxY: 3.3, minZ: -3, maxZ: 2 };
    }
  };
  for (const name of ["addChildNode", "setNodeVisible", "createGeometry", "createMaterial",
    "setMaterialLightingModel", "setGeometryMaterial", "setNodeGeometry", "createLight",
    "setLightIntensity", "addLightToNode", "setLightDirection", "setMaterialDiffuseColor"]) {
    scene[name] = () => {};
  }
  const view = await createViroView({
    ViroWebRenderer: { create: async () => ({ scene, loadModel: async () => true }) },
    ViroLightingModel: {}, ViroLightType: {}, ViroModelFormat: {}
  });
  const [ring, anchor, transform, model] = nodes;
  const rotation = new Quaternion().setFromEuler(new Euler(1.02, 0.52, -0.23));
  const up = new Vector3(0, 1, 0).applyQuaternion(rotation);
  const position = [1.25, 0.3, -1.7];
  view.showReticle({ position, normal: up.toArray() }, true);
  view.setAnchor(position, rotation, false);
  await view.load({ asset: "data:application/octet-stream,", position: { x: 0, y: -1.86, z: 1.32 }, scale: 1.32, rotation: 90 });
  view.setAnchor(undefined, rotation, true);
  // The planter feet extend below the floor mesh at local Y = 0.
  assert.deepEqual(model.position, [-13, 0, 0.5]);
  assert.deepEqual(transform.scale, [1.32, 1.32, 1.32]);
  assert.deepEqual(transform.position, [0, 0, 1.32]);
  assert.equal(transform.rotation.y, Math.PI / 2);
  assert.deepEqual(anchor.position, position);
  assert.ok(new Quaternion().setFromEuler(anchor.rotation).angleTo(rotation) < 1e-6);
  assert.ok(new Vector3(0, 1, 0).applyEuler(ring.rotation).distanceTo(up) < 1e-6);
});

test("ReactVision verankert nur mehrere eigenständige Messungen derselben stabilen Bodenfläche", () => {
  const gate = createViroPlacementGate();
  const hit = (y, anchorId = "floor") => ({ anchorId, position: [1, y, -2], normal: [0, 1, 0] });
  for (let i = 0; i < 20; i++) assert.equal(gate.update(hit(0), 0), false);
  assert.equal(gate.update(hit(0), 500), false);
  assert.equal(gate.update(hit(0.12), 550), false);
  assert.equal(gate.update(hit(0.12, "second"), 600), false);
  assert.equal(gate.update(undefined, 650), false);
  assert.equal(gate.place(), undefined);
  for (let i = 0; i < 10; i++) gate.update(hit(i % 2 ? 0.01 : -0.01), 700 + i * 40);
  const position = gate.place();
  assert.ok(Math.abs(position[1]) < 0.003);
  assert.equal(gate.update(hit(0.25), 1200), false);
  assert.deepEqual(gate.anchor, position);
  gate.reset();
  assert.equal(gate.anchor, undefined);
  assert.equal(gate.target, undefined);
});

test("ReactVision sperrt den Tipp nach einem Sprung der Höhe oder der Flächenausrichtung", () => {
  const gate = createViroPlacementGate();
  const hit = { anchorId: "floor", position: [0, 0, 0], normal: [0, 1, 0] };
  for (const jump of [{ position: [0, 0.05, 0] }, { normal: [0.2, Math.sqrt(0.96), 0] }]) {
    gate.reset();
    for (let i = 0; i < 10; i++) gate.update(hit, i * 40);
    assert.equal(gate.update(hit, 360), true);
    assert.equal(gate.update({ ...hit, ...jump }, 390), false);
    assert.equal(gate.place(), undefined);
  }
});

test("ReactVision überbrückt fehlende Bodentreffer und verwirft einzelne Tiefensprünge ohne Platzierung", () => {
  const gate = createViroPlacementGate();
  const hit = { anchorId: "floor", position: [0, 0, -2], normal: [0, 1, 0] };
  for (let i = 0; i <= 10; i++) gate.update(hit, i * 30);
  assert.equal(gate.update(undefined, -Infinity, 330), false);
  assert.deepEqual(gate.target.position, hit.position);
  assert.equal(gate.place(), undefined);
  assert.equal(gate.update(hit, 360), true);
  const far = { ...hit, position: [0, 0, -5] };
  assert.equal(gate.update(far, 390), false);
  assert.deepEqual(gate.target.position, hit.position);
  assert.equal(gate.place(), undefined);
  assert.equal(gate.update(hit, 420), true);
  gate.update(undefined, 420, 630);
  assert.equal(gate.target, undefined);
  assert.equal(gate.update(far, 660), false);
  for (let i = 1; i <= 10; i++) gate.update(far, 660 + i * 30);
  assert.deepEqual(gate.place(), far.position);
});

test("Bei überlappenden Flächen bleibt der Kreis auf dem erfassten Boden, solange der Punkt darin liegt", () => {
  const normal = [0, 1, 0];
  const camera = [0, 1.5, 0];
  const plane = { alignment: "HorizontalUpward", normal, center: [0, 0, -2], polygon: [[-1, -1], [1, -1], [1, 1], [-1, 1]] };
  const planes = new Map([["floor", plane], ["near", { ...plane, center: [0, 0.6, -1.2] }]]);
  const hits = [...planes].reverse().map(([anchorId, p]) => ({ anchorId, kind: "plane", position: p.center, normal }));
  const { containsPoint } = createPlacementMath();
  assert.equal(selectFloorHit(hits, planes, camera, containsPoint, normal), hits[0]);
  assert.equal(selectFloorHit(hits, planes, camera, containsPoint, normal, "floor"), hits[1]);
  hits[1].position = [0, 0, -4];
  assert.equal(selectFloorHit(hits, planes, camera, containsPoint, normal, "floor"), hits[0]);
});

test("ReactVision behält den Anker beim Wegdrehen, blendet bei echtem Verlust aus und prüft die Rückkehr", () => {
  const confidence = { None: 0, RotationOnly: 1, PositionNoScale: 2, Full: 3 };
  const model = createViroVisibility(confidence);
  const frame = (type, time) => {
    model.update(type, time);
    return model.visible(time);
  };
  assert.equal(model.visible(0), false);
  for (let i = 0; i < 10; i++) frame(confidence.Full, i * 30);
  assert.equal(frame(confidence.RotationOnly, 310), true);
  assert.equal(frame(confidence.RotationOnly, 460), true);
  assert.equal(frame(confidence.RotationOnly, 540), false);
  assert.equal(frame(confidence.Full, 570), false);
  assert.equal(frame(confidence.Full, 600), false);
  assert.equal(frame(confidence.Full, 630), true);
  assert.equal(frame(confidence.None, 660), true);
  assert.equal(frame(confidence.None, 760), false);
  for (let i = 0; i < 5; i++) frame(confidence.Full, 800 + i * 30);
  assert.equal(frame(confidence.PositionNoScale, 940), false);
  assert.equal(frame(confidence.RotationOnly, 950), false);
  for (let i = 0; i < 5; i++) frame(confidence.Full, 1000 + i * 30);
  // A blocking GLB upload stalls both the renderer and tracker. The next
  // complete frame is usable if there was no intervening tracking loss.
  assert.equal(frame(confidence.Full, 2400), true);
  assert.equal(model.visible(2700), false);
  assert.equal(frame(confidence.Full, 2720), false);
});

test("Nur Firefox für Android liefert die Drehachsen in der von Viro auf Android vertauschten Reihenfolge", () => {
  for (const [ua, expected] of [
    ["Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0", [1, 2, 3]],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/145.0", [2, 3, 1]],
    ["Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 FxiOS/145.0", [2, 3, 1]]
  ]) {
    const calls = [];
    const engine = { feedImu(...args) { calls.push(args); } };
    correctViroGyro({ engine }, ua);
    engine.feedImu(0, 4, 5, 6, 2, 3, 1);
    assert.deepEqual(calls, [[0, 4, 5, 6, ...expected]]);
  }
});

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
