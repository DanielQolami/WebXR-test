import type { Group, Mesh } from "three";
import {
  Matrix4,
  Quaternion,
  Vector3,
  WebGLRenderer,
} from "three";
import type { ComputedRef, ShallowRef } from "vue";
import { onBeforeUnmount, onMounted } from "vue";
import type {
  ArAnchorState,
  ArRuntimeCommands,
  ArSessionState,
  ArSupportIssue,
} from "../types";
import { useArContext } from "./arController";
import {
  copyXrMatrix,
  normalizeAngle,
  normalizeHorizontalSurfacePose,
  writeCenteredStartupPreview,
} from "./placementMath";

/** Supplies the Three.js objects whose transforms are owned by WebXR. */
interface WebXrPlacementRuntimeOptions {
  modelHeight: ComputedRef<number>;
  placementRoot: ShallowRef<Group | null>;
  rotationRoot: ShallowRef<Group | null>;
  reticle: ShallowRef<Mesh | null>;
}

interface PermissionsPolicyLike {
  allowsFeature?: (feature: string) => boolean;
}

interface DocumentWithPermissionsPolicy extends Document {
  permissionsPolicy?: PermissionsPolicyLike;
  featurePolicy?: PermissionsPolicyLike;
}

const ROTATION_RADIANS_PER_PIXEL = 0.01;

/**
 * Owns the complete native WebXR lifecycle for one mounted TresJS scene.
 *
 * The composable is intentionally private to the feature. It is the single
 * owner of the session, hit-test source, anchor, XR render loop, and cleanup.
 */
function useWebXrPlacementRuntime(
  options: WebXrPlacementRuntimeOptions,
): void {
  const { controller, runtime } = useArContext();
  const { renderer, scene, camera } = useTres();
  const {
    onBeforeRender,
    start: startTresLoop,
    stop: stopTresLoop,
  } = useLoop();

  // WebXRManager is available only on Three's WebGL renderer.
  const webglRenderer = renderer instanceof WebGLRenderer ? renderer : null;

  let session: XRSession | null = null;
  let hitTestSource: XRHitTestSource | null = null;
  let anchor: XRAnchor | null = null;
  let placementRequested = false;
  let yaw = 0;
  let anchorRequestGeneration = 0;
  let supportCheckGeneration = 0;
  let lifecycleGeneration = 0;
  let xrRenderLoopActive = false;
  let tresLoopPausedForXr = false;
  let componentMounted = false;
  let disposed = false;

  const hitMatrix = new Matrix4();
  const anchorMatrix = new Matrix4();
  const reticleMatrix = new Matrix4();
  const scanningPreviewMatrix = new Matrix4();
  const reticleGeometryCorrection = new Matrix4().makeRotationX(-Math.PI / 2);
  const desktopPreviewMatrix = new Matrix4().makeTranslation(0, -0.17, -0.85);
  const surfaceQuaternion = new Quaternion();
  const surfaceNormal = new Vector3();
  const viewerMatrix = new Matrix4();
  const viewerPosition = new Vector3();
  const viewerQuaternion = new Quaternion();
  const viewerScale = new Vector3();
  const viewerForward = new Vector3();
  const startupPreviewScratch = {
    viewerMatrix,
    viewerPosition,
    viewerQuaternion,
    viewerScale,
    viewerForward,
  };
  const surfacePoseScratch = {
    surfaceQuaternion,
    surfaceNormal,
  };

  function describeError(error: unknown): string {
    if (error instanceof DOMException) {
      return `${error.name}: ${error.message}`;
    }

    if (error instanceof Error) {
      return error.message;
    }

    return "The browser could not start the AR session.";
  }

  function isEmbeddedDocument(): boolean {
    try {
      return window.top !== window.self;
    }
    catch {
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
    }
    catch {
      // Older implementations may throw for unknown policy names. In that
      // case, isSessionSupported() remains the authoritative browser result.
      return true;
    }
  }

  function setUnsupported(issue: ArSupportIssue, message: string): void {
    runtime.setState({
      phase: "unsupported",
      issue,
      message,
    });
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
      const iframeHint = isEmbeddedDocument() ?
        " The parent iframe must include allow=\"xr-spatial-tracking\"." :
        "";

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

  function markMatrixDirty(object: Group | Mesh): void {
    object.matrixWorldNeedsUpdate = true;
  }

  function isLifecycleStale(generation: number): boolean {
    return disposed || generation !== lifecycleGeneration;
  }

  function isPlaced(): boolean {
    return controller.state.value.phase === "placed";
  }

  function setPlacedAnchorState(anchorState: ArAnchorState): void {
    runtime.setState({
      phase: "placed",
      anchorState,
    });
  }

  function setSurfaceAvailable(available: boolean): void {
    if (isPlaced()) {
      return;
    }

    const phase = available ? "previewing" : "scanning";

    if (controller.state.value.phase !== phase) {
      runtime.setState({ phase });
    }
  }

  function showScanningPreview(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace,
  ): void {
    const root = options.placementRoot.value;
    const viewerPose = frame.getViewerPose(referenceSpace);

    if (!root || !viewerPose) {
      if (root) {
        root.visible = false;
      }

      return;
    }

    writeCenteredStartupPreview(
      scanningPreviewMatrix,
      viewerPose,
      options.modelHeight.value,
      startupPreviewScratch,
    );

    root.matrix.copy(scanningPreviewMatrix);
    root.visible = true;
    markMatrixDirty(root);
  }

  function hideHitPreview(
    frame?: XRFrame,
    referenceSpace?: XRReferenceSpace,
  ): void {
    if (options.reticle.value) {
      options.reticle.value.visible = false;
    }

    if (frame && referenceSpace) {
      // The gaze-relative ghost confirms rendering immediately after camera
      // startup and is replaced by a real hit pose as soon as one is available.
      showScanningPreview(frame, referenceSpace);
    }
    else if (options.placementRoot.value) {
      options.placementRoot.value.visible = false;
    }

    setSurfaceAvailable(false);
  }

  function showDesktopPreview(): void {
    const root = options.placementRoot.value;

    if (!root) {
      return;
    }

    root.matrix.copy(desktopPreviewMatrix);
    root.visible = true;
    markMatrixDirty(root);
  }

  function safeCancelHitTestSource(
    candidate: XRHitTestSource | null,
  ): void {
    if (!candidate) {
      return;
    }

    try {
      candidate.cancel();
    }
    catch {
      // An ended runtime may already have invalidated the hit-test source.
    }
  }

  function safeDeleteAnchor(candidate: XRAnchor | null): void {
    if (!candidate) {
      return;
    }

    try {
      candidate.delete();
    }
    catch {
      // The runtime may already have invalidated it while ending the session.
    }
  }

  async function safeEndSession(candidate: XRSession | null): Promise<void> {
    if (!candidate) {
      return;
    }

    try {
      await candidate.end();
    }
    catch {
      // Cleanup is best-effort when the runtime has already ended the session.
    }
  }

  function deleteAnchor(): void {
    anchorRequestGeneration += 1;
    safeDeleteAnchor(anchor);
    anchor = null;
  }

  function resetPlacementState(showDesktopModel: boolean): void {
    deleteAnchor();
    placementRequested = false;
    yaw = 0;

    if (options.rotationRoot.value) {
      options.rotationRoot.value.rotation.y = 0;
    }

    if (options.reticle.value) {
      options.reticle.value.visible = false;
    }

    const root = options.placementRoot.value;

    if (!root) {
      return;
    }

    if (showDesktopModel) {
      root.matrix.copy(desktopPreviewMatrix);
    }
    else {
      root.matrix.identity();
    }

    root.visible = showDesktopModel;
    markMatrixDirty(root);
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

    if (componentMounted && !disposed) {
      startTresLoop();
    }
  }

  function cleanupRuntime(
    nextState: ArSessionState,
    showDesktopModel = true,
    publishState = true,
  ): void {
    lifecycleGeneration += 1;

    safeCancelHitTestSource(hitTestSource);
    hitTestSource = null;

    if (session) {
      session.removeEventListener("end", handleSessionEnd);
    }

    session = null;
    placementRequested = false;
    restoreTresRenderLoop();
    resetPlacementState(showDesktopModel);

    if (publishState && !disposed) {
      runtime.setState(nextState);
    }
  }

  async function abandonSession(
    candidateSession: XRSession | null,
    candidateHitTestSource: XRHitTestSource | null = null,
  ): Promise<void> {
    safeCancelHitTestSource(candidateHitTestSource);

    if (candidateSession) {
      candidateSession.removeEventListener("end", handleSessionEnd);
    }

    if (session === candidateSession) {
      cleanupRuntime({ phase: "ready" }, false, false);
    }

    await safeEndSession(candidateSession);
  }

  function handleSessionEnd(event: XRSessionEvent): void {
    if (event.session !== session) {
      return;
    }

    cleanupRuntime({ phase: "ready" }, true);
  }

  async function checkSupport(): Promise<void> {
    if (disposed || session) {
      return;
    }

    const generation = ++supportCheckGeneration;
    runtime.setState({ phase: "checking" });

    if (!webglRenderer) {
      runtime.setState({
        phase: "error",
        issue: "renderer-unavailable",
        message: "This scene is not using a Three.js WebGLRenderer.",
        recovery: "check-support",
      });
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

      if (
        disposed ||
        generation !== supportCheckGeneration ||
        session
      ) {
        return;
      }

      if (!supported) {
        setUnsupported(
          "immersive-ar-unsupported",
          "The browser exposes WebXR, but currently reports that immersive-ar is unavailable. On Android, verify Chrome, an ARCore-supported device, and Google Play Services for AR.",
        );
        return;
      }

      runtime.setState({ phase: "ready" });
    }
    catch (error) {
      if (disposed || generation !== supportCheckGeneration) {
        return;
      }

      const message = describeError(error);

      if (error instanceof DOMException && error.name === "SecurityError") {
        setUnsupported(
          "permissions-policy",
          `WebXR access was rejected by the browser security policy: ${message}`,
        );
        return;
      }

      runtime.setState({
        phase: "error",
        issue: "support-check-failed",
        message,
        recovery: "check-support",
      });
    }
  }

  async function start(overlayRoot: HTMLElement): Promise<void> {
    if (disposed || !webglRenderer || session) {
      return;
    }

    supportCheckGeneration += 1;

    // These checks must stay synchronous so requestSession() remains inside the
    // trusted Start AR click. Never await checkSupport() from this path.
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

    const generation = ++lifecycleGeneration;
    runtime.setState({ phase: "starting" });
    resetPlacementState(false);

    let createdSession: XRSession | null = null;
    let createdHitTestSource: XRHitTestSource | null = null;

    try {
      webglRenderer.xr.enabled = true;
      webglRenderer.xr.setReferenceSpaceType("local");

      // This is intentionally the first awaited browser operation.
      createdSession = await xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test", "dom-overlay"],
        optionalFeatures: ["anchors"],
        domOverlay: {
          root: overlayRoot,
        },
      });

      if (isLifecycleStale(generation)) {
        await abandonSession(createdSession);
        return;
      }

      session = createdSession;
      createdSession.addEventListener("end", handleSessionEnd, { once: true });

      stopTresLoop();
      tresLoopPausedForXr = true;
      webglRenderer.setAnimationLoop(handleXrAnimationFrame);
      xrRenderLoopActive = true;

      await webglRenderer.xr.setSession(createdSession);

      if (isLifecycleStale(generation)) {
        await abandonSession(createdSession);
        return;
      }

      const viewerSpace =
        await createdSession.requestReferenceSpace("viewer");

      if (isLifecycleStale(generation)) {
        await abandonSession(createdSession);
        return;
      }

      const requestHitTestSource = createdSession.requestHitTestSource;

      if (typeof requestHitTestSource !== "function") {
        throw new Error("The XR runtime does not expose the hit-test API.");
      }

      createdHitTestSource =
        (await requestHitTestSource.call(createdSession, {
          space: viewerSpace,
        })) ?? null;

      if (isLifecycleStale(generation)) {
        await abandonSession(createdSession, createdHitTestSource);
        return;
      }

      if (!createdHitTestSource) {
        throw new Error("The XR runtime did not create a hit-test source.");
      }

      if (!createdSession.domOverlayState) {
        throw new Error(
          "The XR runtime started without the required DOM overlay.",
        );
      }

      hitTestSource = createdHitTestSource;
      runtime.setState({ phase: "scanning" });
    }
    catch (error) {
      if (isLifecycleStale(generation)) {
        await abandonSession(createdSession, createdHitTestSource);
        return;
      }

      const message = describeError(error);

      if (createdSession) {
        createdSession.removeEventListener("end", handleSessionEnd);
        await safeEndSession(createdSession);
      }

      cleanupRuntime(
        {
          phase: "error",
          issue: "session-start-failed",
          message,
          recovery: "start-ar",
        },
        true,
      );

      throw error;
    }
  }

  async function end(): Promise<void> {
    if (!session) {
      return;
    }

    runtime.setState({ phase: "ending" });
    const endingSession = session;

    try {
      await endingSession.end();
    }
    catch (error) {
      if (session === endingSession) {
        cleanupRuntime(
          {
            phase: "error",
            issue: "session-end-failed",
            message: describeError(error),
            recovery: "start-ar",
          },
          true,
        );
      }
      return;
    }

    // Defensive fallback for runtimes that resolve end() without an end event.
    if (session === endingSession) {
      cleanupRuntime({ phase: "ready" }, true);
    }
  }

  function reset(): void {
    if (!session) {
      return;
    }

    resetPlacementState(false);
    runtime.setState({ phase: "scanning" });
  }

  function requestPlacement(): void {
    if (session && !isPlaced() && controller.hasSurface.value) {
      // The next active XR frame consumes this flag with a fresh hit result.
      placementRequested = true;
    }
  }

  function rotateByPixels(deltaX: number): void {
    if (!session || !Number.isFinite(deltaX)) {
      return;
    }

    yaw = normalizeAngle(yaw + deltaX * ROTATION_RADIANS_PER_PIXEL);
  }

  function createAnchorFromCurrentHit(result: XRHitTestResult): void {
    const createAnchor = result.createAnchor;

    if (typeof createAnchor !== "function") {
      setPlacedAnchorState("fallback");
      return;
    }

    const requestGeneration = ++anchorRequestGeneration;
    setPlacedAnchorState("pending");

    let anchorPromise: Promise<XRAnchor>;

    try {
      // createAnchor() must be invoked while this XR frame remains active.
      anchorPromise = createAnchor.call(result);
    }
    catch {
      setPlacedAnchorState("fallback");
      return;
    }

    void anchorPromise
      .then((nextAnchor) => {
        if (
          requestGeneration !== anchorRequestGeneration ||
          !session ||
          !isPlaced()
        ) {
          safeDeleteAnchor(nextAnchor);
          return;
        }

        safeDeleteAnchor(anchor);
        anchor = nextAnchor;
        setPlacedAnchorState("anchored");
      })
      .catch(() => {
        if (
          requestGeneration === anchorRequestGeneration &&
          isPlaced()
        ) {
          setPlacedAnchorState("fallback");
        }
      });
  }

  function commitPlacement(result: XRHitTestResult): void {
    if (options.reticle.value) {
      options.reticle.value.visible = false;
    }

    if (options.placementRoot.value) {
      options.placementRoot.value.visible = true;
    }

    setPlacedAnchorState("pending");
    createAnchorFromCurrentHit(result);
  }

  function updateAnchorPose(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace,
  ): void {
    const root = options.placementRoot.value;

    if (!anchor || !root) {
      return;
    }

    const pose = frame.getPose(anchor.anchorSpace, referenceSpace);

    if (!pose) {
      return;
    }

    copyXrMatrix(anchorMatrix, pose.transform.matrix);

    if (!normalizeHorizontalSurfacePose(anchorMatrix, surfacePoseScratch)) {
      return;
    }

    root.matrix.copy(anchorMatrix);
    markMatrixDirty(root);
  }

  function findHorizontalHit(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace,
  ): XRHitTestResult | null {
    if (!hitTestSource) {
      return null;
    }

    // A wall may be returned before a valid table, so inspect every result.
    for (const result of frame.getHitTestResults(hitTestSource)) {
      const pose = result.getPose(referenceSpace);

      if (!pose) {
        continue;
      }

      copyXrMatrix(hitMatrix, pose.transform.matrix);

      if (normalizeHorizontalSurfacePose(hitMatrix, surfacePoseScratch)) {
        return result;
      }
    }

    return null;
  }

  function updateHitTest(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace,
  ): void {
    const shouldPlaceThisFrame = placementRequested;
    placementRequested = false;

    const result = findHorizontalHit(frame, referenceSpace);

    if (!result) {
      hideHitPreview(frame, referenceSpace);
      return;
    }

    const root = options.placementRoot.value;

    if (root) {
      root.matrix.copy(hitMatrix);
      root.visible = true;
      markMatrixDirty(root);
    }

    if (options.reticle.value) {
      reticleMatrix.copy(hitMatrix).multiply(reticleGeometryCorrection);
      options.reticle.value.matrix.copy(reticleMatrix);
      options.reticle.value.visible = true;
      markMatrixDirty(options.reticle.value);
    }

    setSurfaceAvailable(true);

    if (shouldPlaceThisFrame) {
      commitPlacement(result);
    }
  }

  function updateRotationRoot(): void {
    if (options.rotationRoot.value) {
      options.rotationRoot.value.rotation.y = yaw;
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

    if (isPlaced()) {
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

  const runtimeCommands: ArRuntimeCommands = {
    checkSupport,
    start,
    end,
    reset,
    requestPlacement,
    rotateByPixels,
  };

  onBeforeRender(() => {
    // Tres owns normal rendering outside XR. During XR, this callback is paused
    // and handleXrAnimationFrame() performs both transforms and rendering.
    updateRotationRoot();
  });

  onMounted(() => {
    componentMounted = true;
    runtime.attachCommands(runtimeCommands);

    navigator.xr?.addEventListener("devicechange", handleXrDeviceChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    showDesktopPreview();
    void checkSupport();
  });

  onBeforeUnmount(() => {
    componentMounted = false;
    disposed = true;
    supportCheckGeneration += 1;
    lifecycleGeneration += 1;
    runtime.detachCommands(runtimeCommands);

    navigator.xr?.removeEventListener("devicechange", handleXrDeviceChange);
    document.removeEventListener("visibilitychange", handleVisibilityChange);

    const activeSession = session;
    activeSession?.removeEventListener("end", handleSessionEnd);

    cleanupRuntime({ phase: "ready" }, false, false);
    void safeEndSession(activeSession);
  });
}

export { useWebXrPlacementRuntime };
