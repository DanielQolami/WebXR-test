<script setup lang="ts">
import type { Group, Mesh } from "three";
import { DoubleSide, Matrix4, Quaternion, Vector3, WebGLRenderer } from "three";
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import { useArController } from "~/composables/useArController";
import DemoProduct from "./DemoProduct.vue";
import GlbModel from "./GlbModel.vue";

const props = withDefaults(
  defineProps<{
    modelSrc?: string;
    modelHeight?: number;
  }>(),
  {
    modelSrc: "",
    modelHeight: 0.35,
  },
);

const controller = useArController();
const { renderer, scene, camera } = useTres();
const { onBeforeRender, start: startTresLoop, stop: stopTresLoop } = useLoop();

// WebXRManager is exposed only by Three's WebGLRenderer. This example rejects
// a custom WebGPU renderer explicitly rather than failing later with a vague error.
const webglRenderer = renderer instanceof WebGLRenderer ? renderer : null;

const placementRoot = shallowRef<Group | null>(null);
const rotationRoot = shallowRef<Group | null>(null);
const reticle = shallowRef<Mesh | null>(null);

const modelLoadFailed = shallowRef(false);

const isPreviewing = computed(
  () =>
    ["scanning", "previewing"].includes(controller.phase.value)
    && !controller.placed.value,
);

let session: XRSession | null = null;
let hitTestSource: XRHitTestSource | null = null;
let anchor: XRAnchor | null = null;
let placementRequested = false;
let anchorRequestGeneration = 0;
let xrRenderLoopActive = false;
let tresLoopPausedForXr = false;
let componentMounted = false;

const hitMatrix = new Matrix4();
const anchorMatrix = new Matrix4();
const reticleMatrix = new Matrix4();
const reticleGeometryCorrection = new Matrix4().makeRotationX(-Math.PI / 2);
const invertedSurfaceCorrection = new Matrix4().makeRotationX(Math.PI);
const surfaceLift = new Matrix4().makeTranslation(0, 0.004, 0);
const desktopPreviewMatrix = new Matrix4().makeTranslation(0, -0.17, -0.85);
const surfaceQuaternion = new Quaternion();
const surfaceNormal = new Vector3();
const localUp = new Vector3(0, 1, 0);
const worldUp = new Vector3(0, 1, 0);
const cameraPosition = new Vector3(0, 0, 5);
const directionalLightPosition = new Vector3(1.5, 2.4, 1.2);
const viewerMatrix = new Matrix4();
const scanningPreviewMatrix = new Matrix4();
const viewerPosition = new Vector3();
const viewerQuaternion = new Quaternion();
const viewerScale = new Vector3();
const viewerForward = new Vector3();
const localForward = new Vector3(0, 0, -1);

const MINIMUM_UP_ALIGNMENT = 0.85;
const ROTATION_RADIANS_PER_PIXEL = 0.01;

function describeError(error: unknown): string {
  if (error instanceof DOMException) {
    return `${error.name}: ${error.message}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "The browser could not start the AR session.";
}

interface PermissionsPolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

interface DocumentWithPermissionsPolicy extends Document {
  permissionsPolicy?: PermissionsPolicyLike;
  featurePolicy?: PermissionsPolicyLike;
}

function isEmbeddedDocument(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

function isXrAllowedByPermissionsPolicy(): boolean {
  const policyDocument = document as DocumentWithPermissionsPolicy;
  const policy =
    policyDocument.permissionsPolicy ?? policyDocument.featurePolicy;

  if (typeof policy?.allowsFeature !== "function") {
    return true;
  }

  try {
    return policy.allowsFeature("xr-spatial-tracking");
  } catch {
    // Older implementations may throw for unknown policy names. In that case,
    // let isSessionSupported() provide the authoritative browser result.
    return true;
  }
}

function setUnsupported(
  issue: Exclude<typeof controller.supportIssue.value, null>,
  message: string,
): void {
  controller.supported.value = false;
  controller.supportIssue.value = issue;
  controller.errorMessage.value = message;
  controller.phase.value = "unsupported";
}

function validateSynchronousEnvironment(): boolean {
  if (!window.isSecureContext) {
    setUnsupported(
      "insecure-context",
      `This page is loaded from ${window.location.origin}, which is not a secure context. On a phone, http://<LAN-IP> is not trusted. Use HTTPS, an HTTPS tunnel, or USB port forwarding and open http://localhost:<port>.`,
    );

    return false;
  }

  if (!isXrAllowedByPermissionsPolicy()) {
    const iframeHint = isEmbeddedDocument()
      ? ' The parent iframe must include allow="xr-spatial-tracking".'
      : "";

    setUnsupported(
      "permissions-policy",
      `The document permissions policy blocks xr-spatial-tracking.${iframeHint}`,
    );

    return false;
  }

  if (!("xr" in navigator) || !navigator.xr) {
    setUnsupported(
      "api-unavailable",
      "navigator.xr is missing. Use Chrome on an ARCore-supported Android device, outside an in-app browser or WebView, with Google Play Services for AR installed and enabled.",
    );

    return false;
  }

  return true;
}

/** Copy an XRRigidTransform matrix without allocating a new array per frame. */
function copyXrMatrix(target: Matrix4, source: Float32Array): Matrix4 {
  const elements = target.elements;

  for (let index = 0; index < 16; index += 1) {
    elements[index] = source[index] ?? 0;
  }

  return target;
}

function markMatrixDirty(object: Group | Mesh): void {
  object.matrixWorldNeedsUpdate = true;
}

function normaliseAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * Validate a table-like hit pose and normalise it so local +Y always points up.
 *
 * Some XR runtimes return the same horizontal plane with the normal facing
 * downward. Rejecting negative alignment made valid surfaces—and therefore the
 * model—disappear completely on those devices.
 */
function normaliseHorizontalSurfacePose(matrix: Matrix4): boolean {
  surfaceQuaternion.setFromRotationMatrix(matrix);
  surfaceNormal.copy(localUp).applyQuaternion(surfaceQuaternion).normalize();

  const upAlignment = surfaceNormal.dot(worldUp);

  if (Math.abs(upAlignment) < MINIMUM_UP_ALIGNMENT) {
    return false;
  }

  if (upAlignment < 0) {
    matrix.multiply(invertedSurfaceCorrection);
  }

  // Lift the model a few millimetres to avoid intersecting the detected plane.
  matrix.multiply(surfaceLift);

  return true;
}

function setSurfaceAvailable(available: boolean): void {
  if (controller.hasSurface.value !== available) {
    controller.hasSurface.value = available;
  }

  if (!controller.placed.value) {
    controller.phase.value = available ? "previewing" : "scanning";
  }
}

function showScanningPreview(
  frame: XRFrame,
  referenceSpace: XRReferenceSpace,
): void {
  const root = placementRoot.value;
  const viewerPose = frame.getViewerPose(referenceSpace);

  if (!root || !viewerPose) {
    if (root) {
      root.visible = false;
    }

    return;
  }

  copyXrMatrix(viewerMatrix, viewerPose.transform.matrix);
  viewerMatrix.decompose(viewerPosition, viewerQuaternion, viewerScale);

  // Keep the temporary preview upright while moving it in front of the user.
  // Using the full viewer quaternion would make the product pitch and roll with
  // the phone, which is disorienting while the user scans for a table.
  viewerForward.copy(localForward).applyQuaternion(viewerQuaternion);
  viewerForward.y = 0;

  if (viewerForward.lengthSq() < Number.EPSILON) {
    viewerForward.copy(localForward);
  } else {
    viewerForward.normalize();
  }

  viewerPosition.addScaledVector(viewerForward, 0.8);
  viewerPosition.y -= 0.18;

  scanningPreviewMatrix.makeTranslation(
    viewerPosition.x,
    viewerPosition.y,
    viewerPosition.z,
  );

  root.matrix.copy(scanningPreviewMatrix);
  root.visible = true;
  markMatrixDirty(root);
}

function hideHitPreview(
  frame?: XRFrame,
  referenceSpace?: XRReferenceSpace,
): void {
  if (reticle.value) {
    reticle.value.visible = false;
  }

  if (frame && referenceSpace) {
    // A head-relative ghost proves rendering is working immediately after the
    // camera opens. It is replaced by the real surface pose once hit testing
    // finds a suitable horizontal surface.
    showScanningPreview(frame, referenceSpace);
  } else if (placementRoot.value) {
    placementRoot.value.visible = false;
  }

  setSurfaceAvailable(false);
}

function showDesktopPreview(): void {
  if (!placementRoot.value) {
    return;
  }

  // Keep the Three.js base camera at the XR origin. The non-XR preview is
  // positioned by moving the model instead of offsetting the camera.
  placementRoot.value.matrix.copy(desktopPreviewMatrix);
  placementRoot.value.visible = true;
  markMatrixDirty(placementRoot.value);
}

function safeDeleteAnchor(candidate: XRAnchor | null): void {
  if (!candidate) {
    return;
  }

  try {
    candidate.delete();
  } catch {
    // The runtime may already have invalidated it while ending the session.
  }
}

function deleteAnchor(): void {
  anchorRequestGeneration += 1;
  safeDeleteAnchor(anchor);
  anchor = null;
  controller.anchorState.value = "idle";
}

function resetPlacementState(showDesktopModel: boolean): void {
  deleteAnchor();
  placementRequested = false;

  controller.hasSurface.value = false;
  controller.placed.value = false;
  controller.yaw.value = 0;

  if (rotationRoot.value) {
    rotationRoot.value.rotation.y = 0;
  }

  if (reticle.value) {
    reticle.value.visible = false;
  }

  if (placementRoot.value) {
    if (showDesktopModel) {
      placementRoot.value.matrix.copy(desktopPreviewMatrix);
    } else {
      placementRoot.value.matrix.identity();
    }

    placementRoot.value.visible = showDesktopModel;
    markMatrixDirty(placementRoot.value);
  }
}

function restoreTresRenderLoop(): void {
  if (webglRenderer && xrRenderLoopActive) {
    webglRenderer.setAnimationLoop(null);
  }

  xrRenderLoopActive = false;

  if (!tresLoopPausedForXr) {
    return;
  }

  tresLoopPausedForXr = false;

  if (componentMounted) {
    startTresLoop();
  }
}

function cleanupRuntime(
  nextPhase: "ready" | "unsupported" | "error",
  showDesktopModel = true,
): void {
  if (hitTestSource) {
    try {
      hitTestSource.cancel();
    } catch {
      // An ended XR session can make an already-inactive source reject cancel().
    }

    hitTestSource = null;
  }

  if (session) {
    session.removeEventListener("end", handleSessionEnd);
  }

  session = null;
  placementRequested = false;
  restoreTresRenderLoop();

  controller.domOverlayActive.value = false;
  controller.hasSurface.value = false;
  controller.placed.value = false;
  controller.yaw.value = 0;

  // Leave WebXRManager enabled. Three.js clears its ended session internally,
  // and normal non-XR rendering continues safely with xr.enabled === true.
  resetPlacementState(showDesktopModel);
  controller.phase.value = nextPhase;
}

function handleSessionEnd(): void {
  cleanupRuntime(controller.supported.value ? "ready" : "unsupported", true);
}

async function checkSupport(): Promise<void> {
  controller.phase.value = "checking";
  controller.supportIssue.value = null;
  controller.errorMessage.value = null;

  if (!webglRenderer) {
    controller.supported.value = false;
    controller.supportIssue.value = "renderer-unavailable";
    controller.phase.value = "error";
    controller.errorMessage.value =
      "This scene is not using a Three.js WebGLRenderer.";
    return;
  }

  if (!validateSynchronousEnvironment()) {
    return;
  }

  const xr = navigator.xr;

  if (!xr) {
    setUnsupported(
      "api-unavailable",
      "navigator.xr disappeared before the support check completed. Reload the page in Chrome and try again.",
    );
    return;
  }

  try {
    const supported = await xr.isSessionSupported("immersive-ar");

    if (!supported) {
      setUnsupported(
        "immersive-ar-unsupported",
        "The browser exposes WebXR, but currently reports that immersive-ar is unavailable. WebXR support alone may mean inline or VR support only. On Android, verify Chrome, an ARCore-supported device, and Google Play Services for AR.",
      );
      return;
    }

    controller.supported.value = true;
    controller.supportIssue.value = null;
    controller.errorMessage.value = null;
    controller.phase.value = "ready";
  } catch (error) {
    const message = describeError(error);

    if (error instanceof DOMException && error.name === "SecurityError") {
      setUnsupported(
        "permissions-policy",
        `WebXR access was rejected by the browser security policy: ${message}`,
      );
      return;
    }

    controller.supported.value = false;
    controller.supportIssue.value = "check-failed";
    controller.phase.value = "error";
    controller.errorMessage.value = message;
  }
}

async function start(overlayRoot: HTMLElement): Promise<void> {
  if (!webglRenderer || session) {
    return;
  }

  // Keep these checks synchronous so requestSession() still runs in the same
  // trusted click activation. Do not await checkSupport() here.
  if (!validateSynchronousEnvironment()) {
    return;
  }

  const xr = navigator.xr;

  if (!xr) {
    setUnsupported(
      "api-unavailable",
      "navigator.xr disappeared before the AR session could start. Reload the page in Chrome and try again.",
    );
    return;
  }

  controller.phase.value = "starting";
  controller.errorMessage.value = null;
  resetPlacementState(false);

  let createdSession: XRSession | null = null;

  try {
    // This must happen before setSession(). Changing reference-space type during
    // an active session is invalid in Three.js.
    webglRenderer.xr.enabled = true;
    webglRenderer.xr.setReferenceSpaceType("local");

    // requestSession() is intentionally the first awaited browser operation in
    // this function. The caller invokes start() directly from a button click,
    // preserving the required transient user activation.
    createdSession = await xr.requestSession("immersive-ar", {
      requiredFeatures: ["hit-test", "dom-overlay"],
      optionalFeatures: ["anchors"],
      domOverlay: {
        root: overlayRoot,
      },
    });

    session = createdSession;
    createdSession.addEventListener("end", handleSessionEnd, { once: true });

    // TresJS normally renders with a page requestAnimationFrame loop. WebXR
    // requires WebGLRenderer.setAnimationLoop() so the browser can provide the
    // current XRFrame. Pause Tres's loop and temporarily let Three.js own it.
    stopTresLoop();
    tresLoopPausedForXr = true;
    webglRenderer.setAnimationLoop(handleXrAnimationFrame);
    xrRenderLoopActive = true;

    await webglRenderer.xr.setSession(createdSession);

    const viewerSpace = await createdSession.requestReferenceSpace("viewer");
    const requestHitTestSource = createdSession.requestHitTestSource;

    // @types/webxr declares this method as optional because it only exists when
    // the hit-test feature is enabled. We request hit-test as a required
    // feature, but still guard the runtime API to keep strict TypeScript honest.
    if (typeof requestHitTestSource !== "function") {
      throw new Error("The XR runtime does not expose the hit-test API.");
    }

    const source = await requestHitTestSource.call(createdSession, {
      space: viewerSpace,
    });

    if (!source) {
      throw new Error("The XR runtime did not create a hit-test source.");
    }

    if (!createdSession.domOverlayState) {
      throw new Error(
        "The XR runtime started without the required DOM overlay.",
      );
    }

    hitTestSource = source;
    controller.supported.value = true;
    controller.supportIssue.value = null;
    controller.errorMessage.value = null;
    controller.domOverlayActive.value = true;
    controller.phase.value = "scanning";
  } catch (error) {
    const message = describeError(error);

    if (createdSession) {
      createdSession.removeEventListener("end", handleSessionEnd);

      try {
        await createdSession.end();
      } catch {
        // The original startup error is more useful than a secondary end error.
      }
    }

    cleanupRuntime("error", true);

    if (error instanceof DOMException && error.name === "SecurityError") {
      controller.supportIssue.value = "permissions-policy";
    }

    controller.errorMessage.value = message;
    throw error;
  }
}

async function end(): Promise<void> {
  if (!session) {
    return;
  }

  controller.phase.value = "ending";
  const endingSession = session;

  try {
    await endingSession.end();
  } catch (error) {
    cleanupRuntime("error", true);
    controller.errorMessage.value = describeError(error);
  }

  // Defensive fallback for runtimes that resolve end() without dispatching end.
  if (session === endingSession) {
    cleanupRuntime("ready", true);
  }
}

function reset(): void {
  if (!session) {
    return;
  }

  resetPlacementState(false);
  controller.phase.value = "scanning";
}

function requestPlacement(): void {
  if (session && !controller.placed.value && controller.hasSurface.value) {
    // Do not keep XRHitTestResult outside its frame. We consume this boolean in
    // the next active XR frame and create the anchor there.
    placementRequested = true;
  }
}

function rotateByPixels(deltaX: number): void {
  if (!session || !Number.isFinite(deltaX)) {
    return;
  }

  controller.yaw.value = normaliseAngle(
    controller.yaw.value + deltaX * ROTATION_RADIANS_PER_PIXEL,
  );
}

function createAnchorFromCurrentHit(result: XRHitTestResult): void {
  type AnchorCapableHit = XRHitTestResult & {
    createAnchor?: () => Promise<XRAnchor>;
  };

  const createAnchor = (result as AnchorCapableHit).createAnchor;

  if (typeof createAnchor !== "function") {
    controller.anchorState.value = "fallback";
    return;
  }

  const requestGeneration = ++anchorRequestGeneration;
  controller.anchorState.value = "pending";

  let anchorPromise: Promise<XRAnchor>;

  try {
    // Critical: invoke createAnchor() synchronously while this XR frame is active.
    anchorPromise = createAnchor.call(result);
  } catch {
    controller.anchorState.value = "fallback";
    return;
  }

  void anchorPromise
    .then((nextAnchor) => {
      if (
        requestGeneration !== anchorRequestGeneration
        || !session
        || !controller.placed.value
      ) {
        safeDeleteAnchor(nextAnchor);
        return;
      }

      safeDeleteAnchor(anchor);
      anchor = nextAnchor;
      controller.anchorState.value = "anchored";
    })
    .catch(() => {
      if (requestGeneration === anchorRequestGeneration) {
        // Placement remains frozen in local reference-space coordinates.
        controller.anchorState.value = "fallback";
      }
    });
}

function commitPlacement(result: XRHitTestResult): void {
  controller.placed.value = true;
  controller.phase.value = "placed";
  controller.anchorState.value = "idle";

  if (reticle.value) {
    reticle.value.visible = false;
  }

  if (placementRoot.value) {
    placementRoot.value.visible = true;
  }

  createAnchorFromCurrentHit(result);
}

function updateAnchorPose(
  frame: XRFrame,
  referenceSpace: XRReferenceSpace,
): void {
  if (!anchor || !placementRoot.value) {
    return;
  }

  const pose = frame.getPose(anchor.anchorSpace, referenceSpace);

  if (!pose) {
    return;
  }

  copyXrMatrix(anchorMatrix, pose.transform.matrix);

  if (!normaliseHorizontalSurfacePose(anchorMatrix)) {
    return;
  }

  placementRoot.value.matrix.copy(anchorMatrix);
  markMatrixDirty(placementRoot.value);
}

function findHorizontalHit(
  frame: XRFrame,
  referenceSpace: XRReferenceSpace,
): XRHitTestResult | null {
  if (!hitTestSource) {
    return null;
  }

  // Do not assume the nearest hit is the table. A wall or feature point can be
  // returned first, while a valid horizontal hit exists later in the result set.
  for (const result of frame.getHitTestResults(hitTestSource)) {
    const pose = result.getPose(referenceSpace);

    if (!pose) {
      continue;
    }

    copyXrMatrix(hitMatrix, pose.transform.matrix);

    if (normaliseHorizontalSurfacePose(hitMatrix)) {
      return result;
    }
  }

  return null;
}

function updateHitTest(frame: XRFrame, referenceSpace: XRReferenceSpace): void {
  // A placement request is valid for this frame only. This prevents a tap made
  // over a disappearing surface from placing the model later somewhere else.
  const shouldPlaceThisFrame = placementRequested;
  placementRequested = false;

  const result = findHorizontalHit(frame, referenceSpace);

  if (!result) {
    hideHitPreview(frame, referenceSpace);
    return;
  }

  if (placementRoot.value) {
    placementRoot.value.matrix.copy(hitMatrix);
    placementRoot.value.visible = true;
    markMatrixDirty(placementRoot.value);
  }

  if (reticle.value) {
    reticleMatrix.copy(hitMatrix).multiply(reticleGeometryCorrection);

    reticle.value.matrix.copy(reticleMatrix);
    reticle.value.visible = true;
    markMatrixDirty(reticle.value);
  }

  setSurfaceAvailable(true);

  if (shouldPlaceThisFrame) {
    commitPlacement(result);
  }
}

function updateRotationRoot(): void {
  if (rotationRoot.value) {
    rotationRoot.value.rotation.y = controller.yaw.value;
  }
}

function updateXrFrame(frame: XRFrame): void {
  if (!webglRenderer || !session) {
    return;
  }

  const referenceSpace = webglRenderer.xr.getReferenceSpace();

  if (!referenceSpace) {
    return;
  }

  if (controller.placed.value) {
    updateAnchorPose(frame, referenceSpace);
    return;
  }

  updateHitTest(frame, referenceSpace);
}

function renderActiveScene(): void {
  const activeCamera = camera.value;

  if (!webglRenderer || !activeCamera) {
    return;
  }

  webglRenderer.render(scene.value, activeCamera);
}

function handleXrAnimationFrame(
  _timestamp: DOMHighResTimeStamp,
  frame?: XRFrame,
): void {
  updateRotationRoot();

  if (frame) {
    updateXrFrame(frame);
  }

  renderActiveScene();
}

function handleModelLoaded(): void {
  modelLoadFailed.value = false;
  controller.modelState.value = "ready";
  controller.modelError.value = null;
}

function handleModelError(error: unknown): void {
  modelLoadFailed.value = true;
  controller.modelState.value = "error";
  controller.modelError.value = `The GLB model could not be loaded: ${describeError(error)}`;
}

watch(
  () => props.modelSrc,
  (modelSrc) => {
    modelLoadFailed.value = false;
    controller.modelError.value = null;
    controller.modelState.value = modelSrc ? "loading" : "ready";
  },
  { immediate: true },
);

onBeforeRender(() => {
  // Outside XR, TresJS keeps ownership of the normal page render loop. During
  // XR this callback is paused and handleXrAnimationFrame() performs updates.
  updateRotationRoot();
});

function handleXrDeviceChange(): void {
  if (!session) {
    void checkSupport();
  }
}

function handleVisibilityChange(): void {
  if (document.visibilityState === "visible" && !session) {
    void checkSupport();
  }
}

onMounted(() => {
  componentMounted = true;

  controller.registerRuntime({
    checkSupport,
    start,
    end,
    reset,
    requestPlacement,
    rotateByPixels,
  });

  navigator.xr?.addEventListener("devicechange", handleXrDeviceChange);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  showDesktopPreview();
  void checkSupport();
});

onBeforeUnmount(() => {
  componentMounted = false;

  navigator.xr?.removeEventListener("devicechange", handleXrDeviceChange);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  controller.registerRuntime(null);

  const activeSession = session;
  activeSession?.removeEventListener("end", handleSessionEnd);

  if (activeSession) {
    void activeSession.end().catch(() => undefined);
  }

  cleanupRuntime("ready", false);
});
</script>

<template>
  <TresPerspectiveCamera
    :position="cameraPosition"
    :fov="42"
    :near="0.01"
    :far="20"
  />

  <TresHemisphereLight :args="['#ffffff', '#25344d', 1.65]" />
  <TresDirectionalLight :position="directionalLightPosition" :intensity="2.2" />

  <!--
    PlacementRoot receives the hit/anchor matrix.
    RotationRoot receives only the user's yaw gesture.
    Keeping them separate prevents WebXR pose updates from erasing rotation.
  -->
  <TresGroup ref="placementRoot" :matrix-auto-update="false">
    <TresGroup ref="rotationRoot">
      <GlbModel
        v-if="props.modelSrc && !modelLoadFailed"
        :src="props.modelSrc"
        :target-height="props.modelHeight"
        @loaded="handleModelLoaded"
        @error="handleModelError"
      />

      <!--
        Keep a visible procedural fallback when a custom GLB fails. This makes
        asset-loading failures distinguishable from WebXR placement failures.
      -->
      <DemoProduct v-else :preview="isPreviewing" />
    </TresGroup>
  </TresGroup>

  <TresMesh
    ref="reticle"
    :matrix-auto-update="false"
    :visible="false"
    :render-order="10"
  >
    <TresRingGeometry :args="[0.065, 0.09, 48]" />
    <TresMeshBasicMaterial
      color="#75f3c8"
      :side="DoubleSide"
      :transparent="true"
      :opacity="0.92"
      :depth-test="false"
      :depth-write="false"
    />
  </TresMesh>
</template>
