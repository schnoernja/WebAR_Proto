import { ARLaunchMode } from "./ArCapabilityDetector.js?v=web-tracking-android";

export class ArLauncher {
  constructor({ capabilityDetector }) {
    this.capabilityDetector = capabilityDetector;
  }

  detectCapabilities() {
    return this.capabilityDetector.detect();
  }

  async launch({ startWebXR, startWebTracking }) {
    const capability = this.capabilityDetector.getLastResult();

    if (!capability) {
      return {
        mode: ARLaunchMode.UNSUPPORTED,
        started: false,
        reason: "capabilities-not-checked"
      };
    }

    if (capability.mode === ARLaunchMode.WEBXR) {
      console.info("[AR] Immersive AR verfügbar: Standardpfad wird gestartet.");
      return {
        mode: capability.mode,
        started: await startWebXR()
      };
    }

    if (
      capability.mode === ARLaunchMode.WEB_TRACKING &&
      typeof startWebTracking === "function"
    ) {
      console.info("[AR] Browserbasierter Trackingpfad wird gestartet.");
      return {
        mode: capability.mode,
        started: await startWebTracking()
      };
    }

    return {
      mode: ARLaunchMode.UNSUPPORTED,
      started: false,
      reason: "unsupported"
    };
  }
}
