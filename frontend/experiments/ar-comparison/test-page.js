import { selectScenarios } from "./config.js";
import { createPlacementGate, selectFloorHit } from "./placement.js";

const sdkUrl = "https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/dist/index.js";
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
const feed = document.querySelector("#camera-feed");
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
let trackingAt = -Infinity;
let yaw = 0;
let stopped = false;
let modelReady = false;

function showStatus(message) {
  if (status.textContent !== message) status.textContent = message;
}

async function requestMotionPermission() {
  const motion = window.DeviceMotionEvent;
  const orientation = window.DeviceOrientationEvent;
  if (!motion) return false;
  if (typeof orientation?.requestPermission === "function") {
    orientation.requestPermission().catch(() => undefined);
  }
  if (typeof motion.requestPermission !== "function") return true;
  return await motion.requestPermission() === "granted";
}

function currentFloorHit(now) {
  const pose = session.cameraPose;
  if (now - trackingAt > 250 || !pose) return undefined;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return undefined;
  const hits = session.hitTest(width / 2, height / 2, width, height);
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
  yaw = cameraYaw(session.cameraPose.quaternion);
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
  canvas.hidden = feed.hidden = true;
  showStatus(error.message);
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
      showStatus("Tracking-SDK und Renderer werden geladen …");
      const [sdk, renderers] = await Promise.all([import(sdkUrl), import("./renderers.js")]);
      if (stopped) return;
      ({ containsPoint, cameraYaw } = renderers.createPlacementMath());
      canvas.hidden = false;
      feed.hidden = usesViro;
      const activeView = usesViro
        ? await renderers.createViroView(sdk, canvas)
        : renderers.createThreeView(canvas, feed);
      if (stopped) {
        activeView.dispose();
        return;
      }
      view = activeView;
      showStatus("Kamera und Tracking werden gestartet …");
      const activeSession = new sdk.ViroArSession({
        sceneApi: view.sceneApi,
        feedWidth: 640,
        feedHeight: 480,
        captureWidth: 480,
        captureHeight: 360,
        maxFrameRate: 30,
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
      scenario = scenarios.find(({ id }) => id === scenarioInput.value);
      frame = requestAnimationFrame(update);
    } catch (error) {
      if (!stopped) showError(error);
    }
  }, { once: true });
}

initialize().catch((error) => { showStatus(`AR-Test konnte nicht vorbereitet werden. ${error.message}`); });
