export const ARLaunchMode = Object.freeze({
  WEBXR: "webxr",
  WEB_TRACKING: "web-tracking",
  UNSUPPORTED: "unsupported"
});

function isIOSDevice(navigatorRef) {
  const userAgent = navigatorRef.userAgent || "";
  const platform = navigatorRef.platform || "";
  const isClassicIOS = /iPad|iPhone|iPod/i.test(userAgent);
  const isIPadDesktopMode = platform === "MacIntel" && navigatorRef.maxTouchPoints > 1;
  return isClassicIOS || isIPadDesktopMode;
}

function isSafariBrowser(navigatorRef) {
  const userAgent = navigatorRef.userAgent || "";
  return /Safari/i.test(userAgent) && !/(CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Chromium)/i.test(userAgent);
}

function supportsWasmSimd(windowRef) {
  if (!windowRef.WebAssembly || typeof windowRef.WebAssembly.validate !== "function") {
    return false;
  }
  const simdProbe = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123,
    3, 2, 1, 0, 10, 8, 1, 6, 0, 65, 0, 253, 15, 11
  ]);
  return windowRef.WebAssembly.validate(simdProbe);
}

function supportsWebTracking(windowRef, navigatorRef, documentRef) {
  return Boolean(
    windowRef.isSecureContext &&
    supportsWasmSimd(windowRef) &&
    windowRef.DeviceOrientationEvent &&
    navigatorRef.mediaDevices &&
    typeof navigatorRef.mediaDevices.getUserMedia === "function" &&
    documentRef.createElement("canvas").getContext("webgl2")
  );
}

export class ArCapabilityDetector {
  constructor({
    navigatorRef = window.navigator,
    documentRef = window.document,
    windowRef = window,
    sessionMode = "immersive-ar",
    checkWebTracking = async () => false
  } = {}) {
    this.navigator = navigatorRef;
    this.document = documentRef;
    this.window = windowRef;
    this.sessionMode = sessionMode;
    this.checkWebTracking = checkWebTracking;
    this.lastResult = null;
  }

  async detect() {
    const isIOS = isIOSDevice(this.navigator);
    const isSafari = isSafariBrowser(this.navigator);
    let webXRSupported = false;
    let webXRError = null;
    let webTrackingSupported = false;

    if (
      this.window.isSecureContext &&
      this.navigator.xr &&
      typeof this.navigator.xr.isSessionSupported === "function"
    ) {
      try {
        webXRSupported = await this.navigator.xr.isSessionSupported(this.sessionMode);
      } catch (error) {
        webXRError = error;
      }
    }

    let mode = ARLaunchMode.UNSUPPORTED;
    let message = "AR wird auf diesem Gerät oder Browser nicht unterstützt.";

    if (webXRSupported) {
      mode = ARLaunchMode.WEBXR;
      message = "AR ist verfügbar.";
    } else if (!webXRError && supportsWebTracking(this.window, this.navigator, this.document)) {
      try {
        webTrackingSupported = await this.checkWebTracking();
        if (webTrackingSupported) {
          mode = ARLaunchMode.WEB_TRACKING;
          message = "AR ist verfügbar.";
        }
      } catch (error) {
        console.warn("[AR] Web-Tracking konnte nicht vorbereitet werden:", error);
        message = error instanceof Error ? error.message : "Die AR-Engine konnte nicht vorbereitet werden.";
      }
    }

    this.lastResult = {
      mode,
      message,
      webXRSupported,
      webTrackingSupported,
      isIOS,
      isSafari,
      webXRError
    };

    return this.lastResult;
  }

  getLastResult() {
    return this.lastResult;
  }
}
