// Require the SDK's mapped boundary. Its raycast also hits the plane beyond that boundary.
export function selectFloorHit(hits, planes, cameraHeight, containsPoint) {
  return hits.find((hit) => {
    const plane = planes.get(hit.anchorId);
    return hit.kind === "plane" &&
      plane?.alignment === "HorizontalUpward" &&
      hit.normal[1] >= 0.96 &&
      cameraHeight - hit.position[1] >= 0.35 &&
      plane.polygon?.length >= 3 &&
      containsPoint(plane, hit.position);
  });
}

export function createPlacementGate({ dwellMs = 220, maxMovement = 0.06 } = {}) {
  let firstHit;
  let since;
  let pose;
  let anchor;

  return {
    update(hit, now) {
      if (anchor) return false;
      if (!hit) {
        firstHit = pose = undefined;
        return false;
      }
      const [x, y, z] = hit.position;
      if (!firstHit || firstHit.anchorId !== hit.anchorId ||
          Math.hypot(x - firstHit.position[0], y - firstHit.position[1], z - firstHit.position[2]) > maxMovement) {
        firstHit = hit;
        since = now;
      }
      pose = now - since >= dwellMs ? hit.position : undefined;
      return Boolean(pose);
    },
    place() {
      if (!pose || anchor) return undefined;
      anchor = [...pose];
      return anchor;
    },
    reset() {
      firstHit = pose = anchor = undefined;
    },
    get anchor() {
      return anchor;
    }
  };
}
