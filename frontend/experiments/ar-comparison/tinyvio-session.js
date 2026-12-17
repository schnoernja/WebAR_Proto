import { TRACKER_OPTIONS } from "./camera-preview.js";

const radians = Math.PI / 180;
const screenAngle = () => window.screen.orientation?.angle ?? window.orientation ?? 0;

export function createTinyvioSession({ onCalibration, onFrame, onError }) {
  const { feedWidth, feedHeight, captureWidth, captureHeight } = TRACKER_OPTIONS;
  const events = new AbortController();
  const { signal } = events;
  const video = document.createElement("video");
  video.playsInline = video.muted = true;
  video.classList.add("native-camera-preview");
  video.setAttribute("aria-hidden", "true");
  const motion = [];
  let up;
  let worker;
  let frameId;
  let lastVideoTime = -1;
  let angle;
  let calibration;
  let offscreen;
  let fallback;

  // WebKit reports a different gyro axis order and the opposite gravity sign.
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const sign = apple ? -1 : 1;
  function recordMotion({ accelerationIncludingGravity: a, rotationRate: r }) {
    if (!a || !r || ![a.x, a.y, a.z, r.alpha, r.beta, r.gamma].every(Number.isFinite)) return;
    const [x, y, z] = apple ? [r.alpha, r.beta, r.gamma] : [r.beta, r.gamma, r.alpha];
    if (motion.length >= 256) motion.shift();
    motion.push([performance.now() / 1000, sign * a.x, sign * a.y, sign * a.z,
      x * radians, y * radians, z * radians]);
  }

  function recordUp({ beta, gamma }) {
    if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    const b = beta * radians;
    const g = gamma * radians;
    up = [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
  }

  function stop() {
    events.abort();
    if (frameId !== undefined) {
      if (video.requestVideoFrameCallback) video.cancelVideoFrameCallback(frameId);
      else cancelAnimationFrame(frameId);
    }
    worker?.terminate();
    worker = undefined;
    video.srcObject?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    video.remove();
  }

  function fail(error) {
    if (signal.aborted) return;
    stop();
    onError(error);
  }

  // Only request another image after the previous result. A busy worker cannot queue old frames.
  function schedule() {
    if (signal.aborted) return;
    frameId = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(capture)
      : requestAnimationFrame(capture);
  }

  async function capture() {
    frameId = undefined;
    if (signal.aborted) return;
    if (screenAngle() !== angle) {
      fail(new Error("Die Bildschirmausrichtung hat sich geändert. Bitte starte den Test erneut."));
      return;
    }
    if (video.readyState < 2 || lastVideoTime === video.currentTime) {
      schedule();
      return;
    }
    lastVideoTime = video.currentTime;
    const data = { type: "frame", time: performance.now(), motion: motion.splice(0), up };
    try {
      if (offscreen) {
        try {
          data.bitmap = await createImageBitmap(video);
        } catch (error) {
          // Some mobile browsers expose createImageBitmap but reject live video.
          if (!["NotSupportedError", "InvalidStateError", "TypeError"].includes(error.name)) throw error;
          offscreen = false;
        }
        if (signal.aborted) {
          data.bitmap?.close();
          return;
        }
        if (data.bitmap) {
          worker.postMessage(data, [data.bitmap]);
          return;
        }
      }
      const { w, h } = calibration;
      if (!fallback) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        fallback = canvas.getContext("2d", { willReadFrequently: true });
        if (!fallback) throw new Error("Kamerabilder können nicht ausgelesen werden.");
      }
      fallback.drawImage(video, 0, 0, w, h);
      data.pixels = fallback.getImageData(0, 0, w, h).data;
      worker.postMessage(data, [data.pixels.buffer]);
    } catch (error) {
      fail(error);
    }
  }

  async function start() {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: feedWidth, height: feedHeight }, audio: false
    });
    if (signal.aborted) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    stream.getVideoTracks()[0].addEventListener("ended", () => fail(new Error("Die Kamera wurde beendet.")), { signal });
    video.srcObject = stream;
    document.body.append(video);
    await video.play();
    if (signal.aborted) return;
    const scale = Math.min(1, Math.max(captureWidth, captureHeight) / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    const f = 0.707 * Math.max(w, h);
    calibration = { fx: f, fy: f, cx: w / 2, cy: h / 2, w, h };
    angle = screenAngle();
    onCalibration?.(calibration);
    worker = new Worker(new URL("./tinyvio-worker.js", import.meta.url));
    worker.onerror = (event) => fail(new Error(event.message || "tinyvio konnte nicht gestartet werden."));
    worker.onmessage = ({ data }) => {
      if (signal.aborted) return;
      if (data.type === "error") {
        fail(new Error(data.message));
        return;
      }
      if (data.type === "ready") {
        offscreen = data.offscreen && typeof createImageBitmap === "function";
        window.addEventListener("devicemotion", recordMotion, { signal });
        window.addEventListener("deviceorientation", recordUp, { signal });
      } else {
        onFrame(data);
      }
      schedule();
    };
    worker.postMessage({ type: "init", angle, calibration });
    return video;
  }

  return { start, stop };
}
