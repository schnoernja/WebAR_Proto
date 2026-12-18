import { selectScenarios } from "./config.js";
import { createPlacementGate, createViroPlacementGate, createViroVisibility, getScanHint, isFloor, selectFloorHit } from "./placement.js";
import { correctViroGyro, deviceUp, requestMotionPermission, screenAngle, SDK_URL, TRACKER_OPTIONS, useViroFrameCounter } from "./camera-preview.js";

const siteConfigUrl = new URL("../../public/sites/klimawocheFHE.json", import.meta.url);
const frontendBase = new URL("../../", siteConfigUrl);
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
const gate = usesViro ? createViroPlacementGate() : createPlacementGate();
const frameInterval = 1000 / 30;
let session;
let view;
let scenario;
let placementMath;
let deviceVertical;
let anchorRotation;
let viroVisibility;
let frame;
let nextUpdateAt = 0;
let planes = new Map();
let tinyFrame;
let scanHint = "Warte auf das erste Trackingbild …";
let trackingAt = -Infinity;
let stopped = false;
let modelReady = false;

function showStatus(message) {
  if (status.textContent !== message) status.textContent = message;
}

function cameraPose() {
  return usesViro ? session.cameraPose : tinyFrame?.cameraPose;
}

function recordVertical(event) {
  deviceVertical = deviceUp(event) ?? deviceVertical;
}

function worldUp(pose) {
  return placementMath.worldUp(pose.quaternion, deviceVertical, screenAngle());
}

function updateScanHint(detail) {
  const tracking = Number.isFinite(trackingAt);
  let hasFloor = false;
  if (tracking) {
    const pose = cameraPose();
    const up = worldUp(pose);
    for (const plane of planes.values()) {
      if (isFloor(plane, pose.position, up)) {
        hasFloor = true;
        break;
      }
    }
  }
  scanHint = getScanHint({ reason: detail?.reason, confidence: detail?.confidence, tracking, hasFloor });
}

function currentFloorHit(now) {
  const pose = cameraPose();
  if (now - trackingAt > 250 || !pose) return undefined;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return undefined;
  const hits = usesViro ? session.hitTest(width / 2, height / 2, width, height) : tinyFrame.hits;
  return selectFloorHit(hits, planes, pose.position, placementMath.containsPoint, worldUp(pose), gate.target?.anchorId);
}

function update(now) {
  frame = requestAnimationFrame(update);
  if (now < nextUpdateAt - 1) return;
  nextUpdateAt = now + frameInterval;

  if (gate.anchor) {
    const tracking = usesViro ? viroVisibility.visible(now) : now - trackingAt <= 250;
    view.setAnchor(undefined, anchorRotation, tracking && modelReady);
    if (modelReady) {
      const lost = usesViro
        ? "Tracking unterbrochen. Zeige langsam wieder auf einen bereits erfassten Bereich."
        : "Tracking unterbrochen. Richte die Kamera wieder auf die platzierte Stelle.";
      showStatus(tracking ? "" : lost);
    }
  } else {
    const hit = currentFloorHit(now);
    const ready = gate.update(hit, usesViro ? trackingAt : now, now);
    view.showReticle(usesViro ? gate.target : hit, ready);
    placeButton.disabled = !ready;
    showStatus(ready ? "Tippe auf den grünen Kreis." : hit ? "Halte das Handy kurz ruhig." : scanHint);
  }
  view.render();
}

async function place() {
  if (placeButton.disabled || gate.anchor) return;
  // Recheck the latest hit at tap time. An expired or moved target cannot be placed.
  const now = performance.now();
  const hit = currentFloorHit(now);
  if (!gate.update(hit, usesViro ? trackingAt : now, now)) return;
  const anchor = gate.place();
  anchorRotation = placementMath.anchorRotation(cameraPose().quaternion, (gate.target ?? hit).normal);
  view.setAnchor(anchor, anchorRotation, modelReady);
  view.showReticle();
  placeButton.hidden = true;
  resetButton.hidden = false;
  if (modelReady) return;

  resetButton.disabled = true;
  showStatus(`${scenario.label}: Anker gesetzt. 3D-Modell wird geladen …`);
  try {
    await view.load(scenario);
    if (stopped) return;
    modelReady = true;
    resetButton.disabled = false;
  } catch (error) {
    if (!stopped) showError(error);
  }
}

function stop() {
  stopped = true;
  window.removeEventListener("deviceorientation", recordVertical);
  cancelAnimationFrame(frame);
  session?.stop();
  session = undefined;
  view?.dispose();
  view = undefined;
}

function showError(error) {
  stop();
  canvas.hidden = true;
  showStatus(error.name === "NotAllowedError" ? "Kamerazugriff verweigert. Bitte erlaube den Zugriff und starte erneut." : error.message);
  placeButton.hidden = resetButton.hidden = true;
  controls.hidden = false;
  stopButton.textContent = "Neu laden";
}

canvas.addEventListener("click", (event) => {
  if (Math.hypot(event.clientX - canvas.clientWidth / 2, event.clientY - canvas.clientHeight / 2) <= 64) {
    place();
  }
});
placeButton.addEventListener("click", place);
resetButton.addEventListener("click", () => {
  gate.reset();
  if (usesViro) trackingAt = -Infinity;
  view.setAnchor(undefined, anchorRotation, false);
  resetButton.hidden = true;
  placeButton.hidden = false;
  placeButton.disabled = true;
});
stopButton.addEventListener("click", () => {
  stop();
  window.location.reload();
});
function endBackgroundSession() {
  showError(new Error("Der AR-Test wurde im Hintergrund beendet und die Kamera freigegeben."));
}

window.addEventListener("pagehide", stop);
// Firefox can keep the rear camera reserved when a second test tab takes focus.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || stopped || !session) return;
  if (frame === undefined && !document.querySelector("video")?.srcObject?.active) return;
  endBackgroundSession();
});

async function initialize() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    showStatus("Für Kamera und Bewegungssensoren ist eine vertrauenswürdige HTTPS-Verbindung erforderlich.");
    return;
  }
  const response = await fetch(siteConfigUrl);
  if (!response.ok) throw new Error("Die Klimawoche-Szenarien konnten nicht geladen werden.");
  const scenarios = selectScenarios(await response.json(), frontendBase);
  for (const { id, label } of scenarios) scenarioInput.add(new Option(label, id));

  showStatus("");
  startButton.disabled = false;
  setup.addEventListener("submit", async (event) => {
    event.preventDefault();
    startButton.disabled = true;
    try {
      // iOS requires the motion permission request to originate directly from the tap.
      if (!await requestMotionPermission()) {
        throw new Error("Bewegungssensoren fehlen oder der Zugriff wurde verweigert.");
      }
      if (stopped) return;
      document.body.classList.add("running");
      setup.hidden = true;
      controls.hidden = false;
      showStatus(usesViro ? "ReactVision wird geladen …" : "tinyvio und Three.js werden geladen …");
      const [backend, renderers] = await Promise.all([
        usesViro ? import(SDK_URL) : import("./tinyvio-session.js"),
        import("./renderers.js")
      ]);
      if (stopped) return;
      placementMath = renderers.createPlacementMath();
      canvas.hidden = false;
      const activeView = usesViro
        ? await renderers.createViroView(backend, canvas)
        : renderers.createThreeView(canvas);
      if (stopped) {
        activeView.dispose();
        return;
      }
      view = activeView;
      showStatus("Kamera und Tracking werden gestartet …");
      if (usesViro) {
        viroVisibility = createViroVisibility(backend.PoseConfidence);
        window.addEventListener("deviceorientation", recordVertical);
        session = new backend.ViroArSession({
          sceneApi: view.sceneApi,
          ...TRACKER_OPTIONS,
          showCameraBackground: true,
          maxFrameRate: 30,
          poseSmoothing: { minCutoff: 0.7, beta: 1.2 },
          detectPlanes: true,
          hideContentWhenLost: false,
          onAnchorsUpdated: (anchors) => { planes = new Map(anchors.map((plane) => [plane.id, plane])); },
          onStatus: (state, _quality, detail) => {
            const now = performance.now();
            viroVisibility.update(detail?.confidence, now);
            if (gate.anchor) return;
            trackingAt = state === backend.ViroTrackingState.Normal && detail?.confidence === backend.PoseConfidence.Full
              ? now : -Infinity;
            updateScanHint(detail);
          }
        });
        useViroFrameCounter(session);
      } else {
        session = backend.createTinyvioSession({
          onCalibration: view.setIntrinsics,
          onFrame: (data) => {
            deviceVertical = data.up;
            tinyFrame = renderers.projectTinyvioFrame(data);
            planes = tinyFrame.planes;
            trackingAt = tinyFrame.cameraPose ? data.time : -Infinity;
            if (tinyFrame.cameraPose) view.setCameraPose(tinyFrame.cameraPose);
            updateScanHint(data);
          },
          onError: showError
        });
      }
      const activeSession = session;
      await activeSession.start();
      if (stopped) {
        activeSession.stop();
        return;
      }
      if (usesViro) correctViroGyro(activeSession);
      if (document.hidden) {
        endBackgroundSession();
        return;
      }
      scenario = scenarios.find(({ id }) => id === scenarioInput.value);
      frame = requestAnimationFrame(update);
    } catch (error) {
      if (!stopped) showError(error);
    }
  }, { once: true });
}

initialize().catch((error) => { showStatus(`AR-Test konnte nicht vorbereitet werden. ${error.message}`); });
