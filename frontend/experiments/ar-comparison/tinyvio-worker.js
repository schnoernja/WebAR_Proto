// Only the standalone tinyvio bindings and WASM, without ViroArSession or virocore.
const base = "https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/slam/";
let wasm;
let engine;
let context;
let width;
let height;

async function initialize({ calibration, angle }) {
  importScripts(base + "tinyvio-slam.js");
  wasm = await self.SlamModule({ locateFile: (name) => base + name });
  engine = new wasm.SlamEngine();
  const { fx, fy, cx, cy, w, h } = calibration;
  width = w;
  height = h;
  // Match the pinned SDK's calibration, noise, loss thresholds and rear-camera axes.
  const halfAngle = -angle * Math.PI / 360;
  engine.configure(fx, fy, cx, cy, w, h, 0, 0, 0, 0,
    15, 0.005, 0.05, 0.0005, 0.01, 8, 15, 5,
    Math.cos(halfAngle), Math.sin(halfAngle), 0, 0);
  engine.start();
  if (typeof OffscreenCanvas === "function") {
    context = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  }
  self.postMessage({ type: "ready", offscreen: Boolean(context) });
}

function readFloors() {
  const planes = [];
  const count = engine.fetchPlanes(10);
  for (let i = 0; i < count; i++) {
    if (engine.planeType(i) !== 0) continue; // HorizontalUpward
    const vertices = engine.fetchPlaneBoundary(i);
    if (vertices < 3) continue;
    const offset = engine.boundaryPtr();
    // Copy before fetching the next boundary, which reuses the WASM buffer.
    const boundary = new Float32Array(wasm.HEAPU8.buffer, offset, vertices * 3).slice();
    planes.push({
      id: String(engine.planeId(i)),
      center: [engine.planeCenterX(i), engine.planeCenterY(i), engine.planeCenterZ(i)],
      normal: [engine.planeNormalX(i), engine.planeNormalY(i), engine.planeNormalZ(i)],
      boundary
    });
  }
  return planes;
}

function track({ bitmap, pixels, time, motion, up }) {
  if (bitmap) {
    try {
      context.drawImage(bitmap, 0, 0, width, height);
    } finally {
      bitmap.close();
    }
    pixels = context.getImageData(0, 0, width, height).data;
  }
  for (const sample of motion) engine.feedImu(...sample);
  if (up) engine.setFusedUp(...up);
  const ptr = engine.allocFrameBuffer(width * height);
  const heap = wasm.HEAPU8;
  for (let i = 0, j = ptr; i < pixels.length; i += 4, j++) {
    heap[j] = (77 * pixels[i] + 150 * pixels[i + 1] + 29 * pixels[i + 2]) >> 8;
  }
  const code = engine.processFrame(width, height, width, time / 1000);
  if (code !== 0) throw new Error(`tinyvio konnte das Kamerabild nicht verarbeiten (${code}).`);
  const reason = engine.trackingReason();
  // Running + Full: no placement with just rotation, unknown scale or degraded tracking.
  const confidence = engine.poseConfidence();
  const valid = engine.getStatus() === 2 && confidence === 3 && reason === 0;
  const pose = valid ? {
    position: [engine.posePx(), engine.posePy(), engine.posePz()],
    quaternion: [engine.poseQx(), engine.poseQy(), engine.poseQz(), engine.poseQw()]
  } : undefined;
  self.postMessage({ type: "result", time, reason, confidence, up, pose, planes: valid ? readFloors() : [] });
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === "init") await initialize(data);
    else if (data.type === "frame") track(data);
  } catch (error) {
    self.postMessage({ type: "error", message: error.message || String(error) });
  }
};
