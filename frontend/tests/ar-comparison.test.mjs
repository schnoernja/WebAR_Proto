import assert from "node:assert/strict";
import test from "node:test";
import { createPlacementMath, projectTinyvioFrame } from "../experiments/ar-comparison/renderers.js";
import { selectFloorHit } from "../experiments/ar-comparison/placement.js";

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
  const hit = selectFloorHit(hits, planes, cameraPose.position[1], containsPoint);
  assert.equal(hit.anchorId, "7");
  assert.ok(Math.abs(hit.position[1]) < 1e-6);
  assert.ok(Math.abs(hit.position[2] + 1.5) < 1e-6);
  const outside = projectTinyvioFrame({ pose, planes: [{ ...floor, boundary: [1, 1, 0, 2, 1, 0, 2, 2, 0] }] });
  assert.equal(selectFloorHit(outside.hits, outside.planes, 1.5, containsPoint), undefined);
  assert.equal(projectTinyvioFrame({ pose: undefined, planes: [] }).cameraPose, undefined);
});
