import { CAMERA_OPTIONS, requestMotionPermission } from "./camera-preview.js";

const setup = document.querySelector("#setup");
const status = document.querySelector("#status");
const controls = document.querySelector("#controls");
const cameraButton = document.querySelector("#camera");
const trackingButton = document.querySelector("#tracking");
let video;
let session;
let stream;
let frame;
let mode;
let measurements = 0;
let videoFrames = 0;
let videoCallback;
let leaving = false;

function stop() {
  cancelAnimationFrame(frame);
  if (videoCallback !== undefined) video?.cancelVideoFrameCallback?.(videoCallback);
  videoCallback = undefined;
  if (session) {
    session.stop();
    session = undefined;
  } else {
    stream?.getTracks().forEach((track) => track.stop());
    video?.remove();
  }
  video = stream = undefined;
  document.body.classList.remove("running");
  setup.hidden = false;
  controls.hidden = true;
  cameraButton.disabled = trackingButton.disabled = false;
}

function beginMeasurement() {
  const result = document.querySelector(`#${mode}-result`);
  const label = mode === "tracking" ? "Kamera und tinyvio" : "Nur Kamera";
  const usePlaybackQuality = typeof video.getVideoPlaybackQuality === "function";
  if (!usePlaybackQuality && video.requestVideoFrameCallback) {
    const count = () => {
      videoFrames++;
      videoCallback = video.requestVideoFrameCallback(count);
    };
    videoCallback = video.requestVideoFrameCallback(count);
  }
  const readVideoFrames = () => {
    if (!usePlaybackQuality) return videoFrames;
    const quality = video.getVideoPlaybackQuality();
    return quality.totalVideoFrames - quality.droppedVideoFrames;
  };
  let startTime = performance.now();
  let baseline = readVideoFrames();
  let lastFrameTime = startTime;
  let uiFrames = 0;
  let longestGap = 0;
  function sample(now) {
    uiFrames++;
    longestGap = Math.max(longestGap, now - lastFrameTime);
    lastFrameTime = now;
    const elapsed = (now - startTime) / 1000;
    if (elapsed >= 2) {
      const currentVideoFrames = readVideoFrames();
      const cameraFps = Math.round(Math.max(0, currentVideoFrames - baseline) / elapsed);
      const trackingFps = Math.round(measurements / elapsed);
      const uiFps = Math.round(uiFrames / elapsed);
      const cameraLabel = usePlaybackQuality || video.requestVideoFrameCallback ? `${cameraFps} Kamera-FPS` : "Kamera-FPS nicht verfügbar";
      const trackerLabel = mode === "tracking" ? `, ${trackingFps} Tracking-Updates/s` : "";
      const summary = `${label}: ${cameraLabel}${trackerLabel}, ${uiFps} Browser-Frames/s. Längste Frame-Pause: ${Math.round(longestGap)} ms.`;
      status.textContent = summary;
      result.textContent = summary;
      result.hidden = false;
      startTime = now;
      baseline = currentVideoFrames;
      measurements = uiFrames = longestGap = 0;
    }
    frame = requestAnimationFrame(sample);
  }
  frame = requestAnimationFrame(sample);
}

async function start(nextMode) {
  mode = nextMode;
  cameraButton.disabled = trackingButton.disabled = true;
  status.textContent = "Kamera wird gestartet …";
  measurements = videoFrames = 0;
  try {
    if (mode === "tracking") {
      if (!await requestMotionPermission()) throw new Error("Bewegungssensoren fehlen oder der Zugriff wurde verweigert.");
      const { createTinyvioSession } = await import("./tinyvio-session.js");
      if (leaving) return;
      const activeSession = createTinyvioSession({
        onFrame: () => { measurements++; },
        onError: (error) => {
          stop();
          if (!leaving) status.textContent = error.message;
        }
      });
      session = activeSession;
      const activeVideo = await activeSession.start();
      if (leaving) {
        activeSession.stop();
        return;
      }
      video = activeVideo;
    } else {
      const activeStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: CAMERA_OPTIONS.feedWidth, height: CAMERA_OPTIONS.feedHeight },
        audio: false
      });
      if (leaving) {
        activeStream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = activeStream;
      video = document.createElement("video");
      video.srcObject = stream;
      video.playsInline = video.muted = true;
      video.classList.add("native-camera-preview");
      document.body.append(video);
      await video.play();
      if (leaving) return;
    }
    document.body.classList.add("running");
    setup.hidden = true;
    controls.hidden = false;
    status.textContent = "Messung läuft …";
    beginMeasurement();
  } catch (error) {
    stop();
    if (!leaving) status.textContent = error.message;
  }
}

cameraButton.addEventListener("click", () => start("camera"));
trackingButton.addEventListener("click", () => start("tracking"));
document.querySelector("#stop").addEventListener("click", () => {
  stop();
  status.textContent = "";
});
window.addEventListener("pagehide", () => {
  leaving = true;
  stop();
});
