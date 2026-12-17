import { selectScenarios } from "./config.js";
import { createPlacementGate, selectFloorHit } from "./placement.js";
import { requestMotionPermission, SDK_URL, TRACKER_OPTIONS } from "./camera-preview.js";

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
const gate = createPlacementGate();
const frameInterval = 1000 / 30;
let session;
let view;
let scenario;
let containsPoint;
let cameraYaw;
let frame;
let nextUpdateAt = 0;
let planes = new Map();
let tinyFrame;
let trackingAt = -Infinity;
let yaw = 0;
let stopped = false;
let modelReady = false;

function showStatus(message) {
  if (status.textContent !== message) status.textContent = message;
}

function cameraPose() {
  return usesViro ? session.cameraPose : tinyFrame?.cameraPose;
}

function currentFloorHit(now) {
  const pose = cameraPose();
  if (now - trackingAt > 250 || !pose) return undefined;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return undefined;
  const hits = usesViro ? session.hitTest(width / 2, height / 2, width, height) : tinyFrame.hits;
  return selectFloorHit(hits, planes, pose.position[1], containsPoint);
}

function update(now) {
  frame = requestAnimationFrame(update);
  if (now < nextUpdateAt - 1) return;
  nextUpdateAt = now + frameInterval;

  const tracking = now - trackingAt <= 250;
  if (gate.anchor) {
    view.setAnchor(undefined, yaw, tracking && modelReady);
    if (modelReady) {
      showStatus(tracking ? "" : "Tracking unterbrochen. Richte die Kamera wieder auf die platzierte Stelle.");
    }
  } else {
    const hit = currentFloorHit(now);
    const ready = gate.update(hit, now);
    view.showReticle(hit?.position, ready);
    placeButton.disabled = !ready;
    showStatus(ready ? "Tippe auf den grünen Kreis." : "Schwenke die Kamera langsam über den Boden.");
  }
  view.render();
}

async function place() {
  if (placeButton.disabled || gate.anchor) return;
  // Recheck the latest hit at tap time. An expired or moved target cannot be placed.
  const now = performance.now();
  if (!gate.update(currentFloorHit(now), now)) return;
  const anchor = gate.place();
  yaw = cameraYaw(cameraPose().quaternion);
  view.setAnchor(anchor, yaw, modelReady);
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
      ({ containsPoint, cameraYaw } = renderers.createPlacementMath());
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
        session = new backend.ViroArSession({
          sceneApi: view.sceneApi,
          ...TRACKER_OPTIONS,
          showCameraBackground: true,
          maxFrameRate: 30,
          detectPlanes: true,
          hideContentWhenLost: false,
          onAnchorsUpdated: (anchors) => { planes = new Map(anchors.map((plane) => [plane.id, plane])); },
          onStatus: (state, _quality, detail) => {
            trackingAt = state === backend.ViroTrackingState.Normal && detail?.confidence === backend.PoseConfidence.Full
              ? performance.now() : -Infinity;
          }
        });
      } else {
        session = backend.createTinyvioSession({
          onCalibration: view.setIntrinsics,
          onFrame: (data) => {
            tinyFrame = renderers.projectTinyvioFrame(data);
            planes = tinyFrame.planes;
            trackingAt = tinyFrame.cameraPose ? data.time : -Infinity;
            if (tinyFrame.cameraPose) view.setCameraPose(tinyFrame.cameraPose);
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
      scenario = scenarios.find(({ id }) => id === scenarioInput.value);
      frame = requestAnimationFrame(update);
    } catch (error) {
      if (!stopped) showError(error);
    }
  }, { once: true });
}

initialize().catch((error) => { showStatus(`AR-Test konnte nicht vorbereitet werden. ${error.message}`); });
