// Both paths expose the tracking reasons and pose confidence of tinyvio 1.5.0.
const scanHints = {
  1: "Warte auf die Bewegungssensoren. Halte das Handy kurz ruhig.",
  2: "Bewege das Handy langsam seitlich über derselben Stelle. Drehen allein reicht nicht.",
  3: "Richte die Kamera auf einen Boden mit sichtbarem Muster oder Kanten.",
  4: "Zu wenig Licht. Richte die Kamera auf eine hellere Stelle.",
  5: "Bewege das Handy langsamer.",
  6: "Kameraposition verloren. Zeige wieder auf die zuletzt erfasste Stelle."
};

export function getScanHint({ reason, confidence, tracking, hasFloor }) {
  if (!tracking) {
    if (scanHints[reason]) return scanHints[reason];
    if (confidence === 2) return "Der Maßstab fehlt noch. Bewege das Handy langsam seitlich.";
    return "Richte die Kamera auf den Boden und bewege das Handy langsam seitlich.";
  }
  return hasFloor
    ? "Bewege die Bildmitte auf die bereits erfasste Bodenfläche."
    : "Noch keine Bodenfläche erkannt. Bewege das Handy seitlich über einer strukturierten Stelle.";
}

const defaultUp = [0, 1, 0];

export function isFloor(plane, camera, up = defaultUp) {
  if (plane?.alignment !== "HorizontalUpward" || !(plane.polygon?.length >= 3)) return false;
  const [nx, ny, nz] = plane.normal;
  const [x, y, z] = plane.center;
  // The tracking origin can be tilted. Use the measured vertical and perpendicular clearance.
  return nx * up[0] + ny * up[1] + nz * up[2] >= 0.96 &&
    (camera[0] - x) * nx + (camera[1] - y) * ny + (camera[2] - z) * nz >= 0.35;
}

// Require the SDK's mapped boundary. Its raycast also hits the plane beyond that boundary.
export function selectFloorHit(hits, planes, camera, containsPoint, up) {
  return hits.find((hit) => {
    const plane = planes.get(hit.anchorId);
    return hit.kind === "plane" &&
      isFloor(plane, camera, up) &&
      containsPoint(plane, hit.position);
  });
}

// A Viro camera update may be displayed more than once. Only fresh poses
// contribute to the contact point and the normal frozen at the tap.
export function createViroPlacementGate() {
  const minAlignment = Math.cos(4 * Math.PI / 180);
  let first;
  let target;
  let since;
  let last;
  let count;
  let ready;
  let anchor;

  function reset() {
    first = target = anchor = undefined;
    ready = false;
  }

  function moved(hit) {
    const [nx, ny, nz] = first.normal;
    const [x, y, z] = hit.position;
    const dx = x - first.position[0];
    const dy = y - first.position[1];
    const dz = z - first.position[2];
    return hit.anchorId !== first.anchorId ||
      Math.abs(dx * nx + dy * ny + dz * nz) > 0.03 ||
      Math.hypot(dx, dy, dz) > 0.08 ||
      nx * hit.normal[0] + ny * hit.normal[1] + nz * hit.normal[2] < minAlignment;
  }

  return {
    update(hit, sampleTime) {
      if (anchor) return false;
      if (!hit || !Number.isFinite(sampleTime)) {
        reset();
        return false;
      }
      if (!first || sampleTime < last || sampleTime - last > 250 || moved(hit)) {
        first = hit;
        target = { ...hit, position: [...hit.position], normal: [...hit.normal] };
        since = last = sampleTime;
        count = 1;
        ready = false;
      } else if (sampleTime > last) {
        last = sampleTime;
        count++;
        const weight = 1 / Math.min(count, 8);
        const { position, normal } = target;
        for (let i = 0; i < 3; i++) {
          position[i] += (hit.position[i] - position[i]) * weight;
          normal[i] += (hit.normal[i] - normal[i]) * weight;
        }
        const length = Math.hypot(...normal);
        for (let i = 0; i < 3; i++) normal[i] /= length;
        ready = count >= 6 && last - since >= 300;
      }
      return ready;
    },
    place() {
      if (!ready || anchor) return undefined;
      anchor = [...target.position];
      return anchor;
    },
    reset,
    get anchor() { return anchor; },
    get target() { return target; }
  };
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
