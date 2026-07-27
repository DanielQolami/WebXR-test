import type {
  NuxtArCapabilityProbe,
  NuxtArCapabilityResult,
  NuxtArEngineId,
} from "../types";

/** Minimal reflection-safe shape supported by old and new policy APIs. */
interface BrowserPolicyApi {
  allowsFeature(feature: string): boolean;
}

/** Minimal WebXR capability surface; requesting a session is deliberately absent. */
interface BrowserXrApi {
  isSessionSupported(mode: string): Promise<boolean>;
}

/** Returns a complete capability result with consistent stable fields. */
function createCapabilityResult(
  engine: NuxtArEngineId,
  status: NuxtArCapabilityResult["status"],
  reason: NuxtArCapabilityResult["reason"],
  message?: string,
  error?: unknown,
): NuxtArCapabilityResult {
  return {
    engine,
    status,
    reason,
    ...(message ? { message } : {}),
    ...(error === undefined ? {} : { error }),
  };
}

/** Narrows policy objects without relying on experimental DOM declarations. */
function isBrowserPolicyApi(value: unknown): value is BrowserPolicyApi {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") {
    return false;
  }

  return typeof Reflect.get(value, "allowsFeature") === "function";
}

/** Narrows `navigator.xr` while keeping the package usable without WebXR types. */
function isBrowserXrApi(value: unknown): value is BrowserXrApi {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") {
    return false;
  }

  return typeof Reflect.get(value, "isSessionSupported") === "function";
}

/** Reads either generation of the Permissions Policy inspection API. */
function getBrowserPolicyApi(): BrowserPolicyApi | null {
  if (typeof document === "undefined") {
    return null;
  }

  const currentPolicy = Reflect.get(document, "permissionsPolicy");

  if (isBrowserPolicyApi(currentPolicy)) {
    return currentPolicy;
  }

  const legacyPolicy = Reflect.get(document, "featurePolicy");
  return isBrowserPolicyApi(legacyPolicy) ? legacyPolicy : null;
}

/** Inspects one Permissions Policy directive without modifying document state. */
function isPolicyFeatureAllowed(feature: string): boolean | null {
  const policy = getBrowserPolicyApi();

  if (!policy) {
    return null;
  }

  try {
    return policy.allowsFeature(feature);
  }
  catch {
    return null;
  }
}

/**
 * Checks immersive WebXR support without calling `requestSession()` or prompting.
 */
async function checkWebXrCapability(): Promise<NuxtArCapabilityResult> {
  const engine = "webxr";

  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return createCapabilityResult(
      engine,
      "unknown",
      "browser-unavailable",
      "WebXR support is checked after client hydration.",
    );
  }

  if (!window.isSecureContext) {
    return createCapabilityResult(
      engine,
      "unavailable",
      "insecure-context",
      "Immersive WebXR requires a secure context.",
    );
  }

  if (isPolicyFeatureAllowed("xr-spatial-tracking") === false) {
    return createCapabilityResult(
      engine,
      "unavailable",
      "permission-policy",
      "Permissions Policy blocks xr-spatial-tracking.",
    );
  }

  const xr = Reflect.get(navigator, "xr");

  if (!isBrowserXrApi(xr)) {
    return createCapabilityResult(
      engine,
      "unavailable",
      "api-unavailable",
      "This browser does not expose navigator.xr.",
    );
  }

  try {
    const supported = await xr.isSessionSupported("immersive-ar");
    return supported ?
        createCapabilityResult(engine, "available", "available") :
        createCapabilityResult(
          engine,
          "unavailable",
          "unsupported-session",
          "The browser cannot create immersive-ar sessions.",
        );
  }
  catch (error) {
    return createCapabilityResult(
      engine,
      "unknown",
      "probe-error",
      "The browser could not complete its WebXR support check.",
      error,
    );
  }
}

/** Detects camera API presence without enumerating devices or requesting access. */
function checkCameraApiCapability(engine: NuxtArEngineId): NuxtArCapabilityResult {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return createCapabilityResult(engine, "unknown", "browser-unavailable");
  }

  if (!window.isSecureContext) {
    return createCapabilityResult(engine, "unavailable", "insecure-context");
  }

  const mediaDevices = Reflect.get(navigator, "mediaDevices");
  const getUserMedia = mediaDevices &&
    (typeof mediaDevices === "object" || typeof mediaDevices === "function") ?
      Reflect.get(mediaDevices, "getUserMedia") :
    undefined;

  if (typeof getUserMedia !== "function") {
    return createCapabilityResult(engine, "unavailable", "api-unavailable");
  }

  if (isPolicyFeatureAllowed("camera") === false) {
    return createCapabilityResult(engine, "unavailable", "permission-policy");
  }

  return createCapabilityResult(engine, "available", "available");
}

/** Detects camera and geolocation API presence for location-based AR. */
function checkLocationArCapability(): NuxtArCapabilityResult {
  const camera = checkCameraApiCapability("locar");

  if (camera.status !== "available") {
    return camera;
  }

  if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
    return createCapabilityResult("locar", "unavailable", "api-unavailable");
  }

  if (isPolicyFeatureAllowed("geolocation") === false) {
    return createCapabilityResult("locar", "unavailable", "permission-policy");
  }

  if (typeof window === "undefined" || Reflect.get(window, "DeviceOrientationEvent") === undefined) {
    return createCapabilityResult(
      "locar",
      "unavailable",
      "api-unavailable",
      "This browser does not expose device-orientation sensors.",
    );
  }

  const blockedSensor = ["accelerometer", "gyroscope", "magnetometer"]
    .find(feature => isPolicyFeatureAllowed(feature) === false);

  if (blockedSensor) {
    return createCapabilityResult(
      "locar",
      "unavailable",
      "permission-policy",
      `Permissions Policy blocks ${blockedSensor}.`,
    );
  }

  return createCapabilityResult("locar", "available", "available");
}

/** Creates a built-in permission-free probe for a configured engine. */
function createNuxtArBrowserCapabilityProbe(
  engine: NuxtArEngineId,
  enabled = true,
): NuxtArCapabilityProbe {
  return async () => {
    if (!enabled) {
      return createCapabilityResult(engine, "misconfigured", "engine-disabled");
    }

    switch (engine) {
      case "webxr": {
        return checkWebXrCapability();
      }
      case "mindar":
      case "arjs": {
        return checkCameraApiCapability(engine);
      }
      case "locar": {
        return checkLocationArCapability();
      }
      case "inline":
      case "fallback": {
        return createCapabilityResult(engine, "available", "available");
      }
      case "model-viewer": {
        if (typeof window === "undefined") {
          return createCapabilityResult(engine, "unknown", "browser-unavailable");
        }

        return createCapabilityResult(
          engine,
          "unknown",
          "support-unknown",
          "model-viewer AR support depends on a connected element and loaded asset.",
        );
      }
      default: {
        return createCapabilityResult(engine, "unknown", "support-unknown");
      }
    }
  };
}

export {
  checkCameraApiCapability,
  checkLocationArCapability,
  checkWebXrCapability,
  createCapabilityResult,
  createNuxtArBrowserCapabilityProbe,
  isPolicyFeatureAllowed,
};
