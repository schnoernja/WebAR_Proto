export const SDK_URL = "https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/dist/index.js";
export const CAMERA_OPTIONS = Object.freeze({ feedWidth: 640, feedHeight: 480 });
export const TRACKER_OPTIONS = Object.freeze({ ...CAMERA_OPTIONS, captureWidth: 480, captureHeight: 360 });

// Viro 1.5.0 compares only VideoFrame.timestamp on its luma path. Firefox can
// reuse that timestamp for a whole second despite a rising presentedFrames count.
export function useViroFrameCounter(session) {
  const openFrame = session.openLumaFrame;
  if (typeof openFrame !== "function") return;
  let previous = -1;
  session.openLumaFrame = function (video) {
    const frame = openFrame.call(this, video);
    const count = this.presentedFrames;
    if (frame && this.lumaFrames && count >= 0) {
      if (previous >= 0 && count > previous && frame.timestamp === this.lastFrameTime) {
        this.lastFrameTime = -1;
      }
      previous = count;
    }
    return frame;
  };
}

export const screenAngle = () => window.screen.orientation?.angle ?? window.orientation ?? 0;

export function deviceUp({ beta, gamma }) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return undefined;
  const b = beta * Math.PI / 180;
  const g = gamma * Math.PI / 180;
  return [-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g)];
}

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

