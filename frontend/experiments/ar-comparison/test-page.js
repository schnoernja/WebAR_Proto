import { Quaternion, Vector3 } from "three";
import { selectScenarios } from "./config.js";
import { createPlacementGate, selectFloorHit } from "./placement.js";
import { createThreeView, createViroView } from "./renderers.js";

const sdkUrl = "https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/dist/index.js";
const frontendBase = new URL("../../", import.meta.url);
const usesViro = document.body.dataset.renderer === "viro";
const setup = document.querySelector("#setup");
const scenarioInput = document.querySelector("#scenario");
const startButton = document.querySelector("#start");
const placeButton = document.querySelector("#place");
const resetButton = document.querySelector("#reset");
const stopButton = document.querySelector("#stop");
const status = document.querySelector("#status");
const controls = document.querySelector("#controls");
const canvas = document.querySelector("#render");
const feed = document.querySelector("#camera-feed");
const gate = createPlacementGate();
const up = new Vector3(0, 1, 0);
const local = new Vector3();
const normal = new Vector3();
const rotation = new Quaternion();
const forward = new Vector3();
let session;
let view;
let frame;
let planes = new Map();
let trackingAt = -Infinity;
let yaw = 0;
let stopped = false;

function showStatus(message) {
  if (status.textContent !== message) status.textContent = message;
}

function insideBoundary(plane, position) {
  normal.fromArray(plane.normal);
  rotation.setFromUnitVectors(up, normal).invert();
  local.fromArray(position);
  local.x -= plane.center[0];
  local.y -= plane.center[1];
  local.z -= plane.center[2];
  local.applyQuaternion(rotation);
  let inside = false;
  for (let i = 0, j = plane.polygon.length - 1; i < plane.polygon.length; j = i++) {
    const [xi, zi] = plane.polygon[i];
    const [xj, zj] = plane.polygon[j];
    if ((zi > local.z) !== (zj > local.z) &&
        local.x < (xj - xi) * (local.z - zi) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function currentFloorHit(now) {
  const pose = session.cameraPose;
  if (now - trackingAt > 250 || !pose) return undefined;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return undefined;
  const hits = session.hitTest(width / 2, height / 2, width, height);
  return selectFloorHit(hits, planes, pose.position[1], insideBoundary);
}

function update(now) {
  const tracking = now - trackingAt <= 250;
  if (gate.anchor) {
    view.setAnchor(undefined, yaw, tracking);
    showStatus(tracking ? "" : "Tracking unterbrochen. Richte die Kamera wieder auf die platzierte Stelle.");
  } else {
    const hit = currentFloorHit(now);
    const ready = gate.update(hit, now);
    view.showReticle(hit?.position, ready);
    placeButton.disabled = !ready;
    showStatus(ready ? "Tippe auf den grünen Kreis." : "Schwenke die Kamera langsam über den Boden.");
  }
  view.render();
  frame = requestAnimationFrame(update);
}

function place() {
  if (placeButton.disabled || gate.anchor) return;
  // Recheck the latest hit at tap time. An expired or moved target cannot be placed.
  const now = performance.now();
  if (!gate.update(currentFloorHit(now), now)) return;
  const anchor = gate.place();
  const pose = session.cameraPose;
  rotation.fromArray(pose.quaternion);
  forward.set(0, 0, -1).applyQuaternion(rotation);
  yaw = Math.atan2(-forward.x, -forward.z);
  view.setAnchor(anchor, yaw, true);
  view.showReticle();
  placeButton.hidden = true;
  resetButton.hidden = false;
}

function stop() {
  stopped = true;
  cancelAnimationFrame(frame);
  session?.stop();
  session = undefined;
  view?.dispose();
  view = undefined;
}

canvas.addEventListener("click", (event) => {
  if (Math.hypot(event.clientX - canvas.clientWidth / 2, event.clientY - canvas.clientHeight / 2) <= 64) {
    place();
  }
});
placeButton.addEventListener("click", place);
resetButton.addEventListener("click", () => {
  gate.reset();
  view.setAnchor(undefined, yaw, false);
  resetButton.hidden = true;
  placeButton.hidden = false;
  placeButton.disabled = true;
});
stopButton.addEventListener("click", () => {
  stop();
  window.location.reload();
});
window.addEventListener("pagehide", stop);

async function initialize() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    showStatus("Für Kamera und Bewegungssensoren ist eine vertrauenswürdige HTTPS-Verbindung erforderlich.");
    return;
  }
  const response = await fetch(new URL("public/sites/klimawocheFHE.json", frontendBase));
  if (!response.ok) throw new Error("Die Klimawoche-Szenarien konnten nicht geladen werden.");
  const scenarios = selectScenarios(await response.json(), frontendBase);
  for (const { id, label } of scenarios) scenarioInput.add(new Option(label, id));

  showStatus("Tracking-SDK wird geladen …");
  const sdk = await import(sdkUrl);
  showStatus("");
  startButton.disabled = false;
  setup.addEventListener("submit", async (event) => {
    event.preventDefault();
    startButton.disabled = true;
    showStatus("AR-Test wird vorbereitet …");
    try {
      // iOS requires the motion permission request to originate directly from the tap.
      if (!await sdk.requestDeviceMotionPermission()) {
        throw new Error("Bewegungssensoren fehlen oder der Zugriff wurde verweigert.");
      }
      if (stopped) return;
      document.body.classList.add("running");
      setup.hidden = true;
      canvas.hidden = false;
      feed.hidden = usesViro;
      controls.hidden = false;
      const activeView = usesViro ? await createViroView(sdk, canvas) : createThreeView(canvas, feed);
      if (stopped) {
        activeView.dispose();
        return;
      }
      view = activeView;
      await view.load(scenarios.find(({ id }) => id === scenarioInput.value));
      if (stopped) return;
      const activeSession = new sdk.ViroArSession({
        sceneApi: view.sceneApi,
        detectPlanes: true,
        hideContentWhenLost: false,
        onAnchorsUpdated: (anchors) => { planes = new Map(anchors.map((plane) => [plane.id, plane])); },
        onStatus: (state, _quality, detail) => {
          trackingAt = state === sdk.ViroTrackingState.Normal && detail?.confidence === sdk.PoseConfidence.Full
            ? performance.now() : -Infinity;
        }
      });
      session = activeSession;
      await activeSession.start();
      if (stopped) {
        activeSession.stop();
        return;
      }
      frame = requestAnimationFrame(update);
    } catch (error) {
      stop();
      canvas.hidden = feed.hidden = true;
      showStatus(error.message);
      placeButton.hidden = true;
      controls.hidden = false;
      stopButton.textContent = "Neu laden";
    }
  }, { once: true });
}

initialize().catch((error) => { showStatus(`AR-Test konnte nicht vorbereitet werden. ${error.message}`); });
