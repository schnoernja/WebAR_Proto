export const SDK_URL = "https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/dist/index.js";
export const CAMERA_OPTIONS = Object.freeze({ feedWidth: 640, feedHeight: 480 });
export const TRACKER_OPTIONS = Object.freeze({ ...CAMERA_OPTIONS, captureWidth: 480, captureHeight: 360 });

export async function requestMotionPermission() {
  const motion = window.DeviceMotionEvent;
  const orientation = window.DeviceOrientationEvent;
  if (!motion) return false;
  if (typeof orientation?.requestPermission === "function") {
    orientation.requestPermission().catch(() => undefined);
  }
  if (typeof motion.requestPermission !== "function") return true;
  return await motion.requestPermission() === "granted";
}

