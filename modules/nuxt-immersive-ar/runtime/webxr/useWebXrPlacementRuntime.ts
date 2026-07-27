import type { Group, Mesh } from "three";
import {
  MathUtils,
  Matrix4,
  Quaternion,
  Vector3,
  WebGLRenderer,
} from "three";
import type { ComputedRef, ShallowRef } from "vue";
import { onBeforeUnmount, onMounted } from "vue";
import type {
  NuxtArModelPlacementOffset,
  NuxtArStartupPreview,
} from "../types/model";
import {
  acquireNuxtArResourceLease,
  releaseNuxtArResourceLease,
} from "../core/resourceLease";
import type {
  ArAnchorState,
  ArRuntimeCommands,
  ArSessionState,
  ArSupportIssue,
} from "./roomTypes";
import { useArContext } from "./roomController";
import {
  copyXrMatrix,
  normalizeAngle,
  normalizeHorizontalSurfacePose,
  writeStartupPreview,
} from "./placementMath";

/** Supplies the Three.js objects whose transforms are owned by WebXR. */
interface WebXrPlacementRuntimeOptions {
  enabled: ComputedRef<boolean>;
  autoCheck: ComputedRef<boolean>;
  webXrBindings: ComputedRef<Readonly<Record<string, unknown>>>;
  modelHeight: ComputedRef<number>;
  placementOffset: ComputedRef<Required<NuxtArModelPlacementOffset>>;
  startupPreview: ComputedRef<Required<NuxtArStartupPreview>>;
  allowRotationAfterPlacement: ComputedRef<boolean>;
  allowScaleAfterPlacement: ComputedRef<boolean>;
  allowTranslationAfterPlacement: ComputedRef<boolean>;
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
  let uniformScale = 1;
  let translationX = 0;
  let translationZ = 0;
  let anchorRequestGeneration = 0;
  let supportCheckGeneration = 0;
  let lifecycleGeneration = 0;
  let xrRenderLoopActive = false;
  let tresLoopPausedForXr = false;
  let componentMounted = false;
  let disposed = false;
  let ownsResourceLease = false;

  const resourceLeaseOwner = Symbol("NuxtArRoom WebXR");

  const hitMatrix = new Matrix4();
  const anchorMatrix = new Matrix4();
  const reticleMatrix = new Matrix4();
  const placementMatrix = new Matrix4();
  const placementOffsetMatrix = new Matrix4();
  const scanningPreviewMatrix = new Matrix4();
  const reticleGeometryCorrection = new Matrix4().makeRotationX(-Math.PI / 2);
  const desktopPreviewMatrix = new Matrix4();
  const surfaceQuaternion = new Quaternion();
  const surfaceNormal = new Vector3();
  const viewerMatrix = new Matrix4();
  const viewerPosition = new Vector3();
  const viewerQuaternion = new Quaternion();
  const viewerScale = new Vector3();
  const viewerForward = new Vector3();
  const viewerRight = new Vector3();
  const viewerUp = new Vector3();
  const startupPreviewScratch = {
    viewerMatrix,
    viewerPosition,
    viewerQuaternion,
    viewerScale,
    viewerForward,
    viewerRight,
    viewerUp,
  };
  const surfacePoseScratch = {
    surfaceQuaternion,
    surfaceNormal,
  };

  /** Narrows an open engine binding object before spreading it into session init. */
  function readRecord(value: unknown): Readonly<Record<string, unknown>> {
    if (typeof value === "object" && value !== null) {
      return value as Readonly<Record<string, unknown>>;
    }

    return {};
  }

  /** Uses a developer-supplied feature list when present, otherwise a safe default. */
  function readFeatures(value: unknown, fallback: readonly string[]): string[] {
    if (Array.isArray(value) && value.every(feature => typeof feature === "string")) {
      return [...value];
    }

    return [...fallback];
  }

  /** Reads the reference-space override supported by Three's WebXR manager. */
  function readReferenceSpaceType(): XRReferenceSpaceType {
    const value = options.webXrBindings.value.referenceSpaceType;
    return typeof value === "string" ? value as XRReferenceSpaceType : "local";
  }

  /** Keeps future hit-test fields while the room runtime owns viewer space. */
  function readHitTestOptions(): Omit<XRHitTestOptionsInit, "space"> {
    return readRecord(
      options.webXrBindings.value.hitTestOptions,
    ) as Omit<XRHitTestOptionsInit, "space">;
  }

  /** Builds a fresh session request with explicit engine bindings taking precedence. */
  function createSessionInit(overlayRoot: HTMLElement): XRSessionInit {
    const bindings = options.webXrBindings.value;
    const openSessionInit = readRecord(bindings.sessionInit);
    const requiredFeatures = readFeatures(
      bindings.requiredFeatures ?? openSessionInit.requiredFeatures,
      ["hit-test"],
    );
    const optionalFeatures = readFeatures(
      bindings.optionalFeatures ?? openSessionInit.optionalFeatures,
      [
        "dom-overlay",
        "anchors",
        "plane-detection",
        "light-estimation",
        "depth-sensing",
      ],
    );
    const depthSensing = readRecord(
      bindings.depthSensing ?? openSessionInit.depthSensing,
    );

    return {
      ...openSessionInit,
      requiredFeatures,
      optionalFeatures,
      domOverlay: { root: overlayRoot },
      depthSensing: {
        usagePreference: ["gpu-optimized", "cpu-optimized"],
        dataFormatPreference: ["float32", "luminance-alpha"],
        ...depthSensing,
      },
    } as XRSessionInit;
  }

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

  /** Applies the developer offset in the detected surface's local coordinates. */
  function writeOffsetSurfaceMatrix(
    target: Matrix4,
    surfaceMatrix: Matrix4,
  ): Matrix4 {
    const offset = options.placementOffset.value;
    placementOffsetMatrix.makeTranslation(offset.x, offset.y, offset.z);
    return target.copy(surfaceMatrix).multiply(placementOffsetMatrix);
  }

  function isLifecycleStale(generation: number): boolean {
    return disposed || generation !== lifecycleGeneration;
  }

  function isPlaced(): boolean {
    return controller.state.value.phase === "placed";
  }

  /** Applies one post-placement policy consistently to every command source. */
  function canTransformAfterPlacement(allowed: boolean): boolean {
    return !isPlaced() || allowed;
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

    writeStartupPreview(
      scanningPreviewMatrix,
      viewerPose,
      options.modelHeight.value,
      options.startupPreview.value,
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

    desktopPreviewMatrix.makeTranslation(0, -options.modelHeight.value / 2, 0);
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
    uniformScale = 1;
    runtime.setScale(1);
    translationX = 0;
    translationZ = 0;

    if (options.rotationRoot.value) {
      options.rotationRoot.value.rotation.y = 0;
      options.rotationRoot.value.position.set(0, 0, 0);
      options.rotationRoot.value.scale.setScalar(1);
    }

    if (options.reticle.value) {
      options.reticle.value.visible = false;
    }

    const root = options.placementRoot.value;

    if (!root) {
      return;
    }

    if (showDesktopModel) {
      desktopPreviewMatrix.makeTranslation(0, -options.modelHeight.value / 2, 0);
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

  /** Releases the application lease only after the camera session is finished. */
  function releaseResourceLease(): void {
    if (!ownsResourceLease) {
      return;
    }

    releaseNuxtArResourceLease(resourceLeaseOwner);
    ownsResourceLease = false;
  }

  function cleanupRuntime(
    nextState: ArSessionState,
    showDesktopModel = true,
    publishState = true,
    releaseLease = true,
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

    if (releaseLease) {
      releaseResourceLease();
    }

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

    if (session === candidateSession || ownsResourceLease) {
      cleanupRuntime({ phase: "ready" }, false, false, false);
    }

    await safeEndSession(candidateSession);
    releaseResourceLease();
  }

  function handleSessionEnd(event: XRSessionEvent): void {
    if (event.session !== session) {
      return;
    }

    cleanupRuntime({ phase: "ready" }, true);
  }

  async function checkSupport(): Promise<void> {
    if (!options.enabled.value || disposed || session) {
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
    if (!options.enabled.value || disposed || !webglRenderer || session) {
      return;
    }

    supportCheckGeneration += 1;

    // These checks must stay synchronous so requestSession() remains inside the
    // trusted launch click. Never await checkSupport() from this path.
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
      acquireNuxtArResourceLease(resourceLeaseOwner, "NuxtArRoom WebXR");
      ownsResourceLease = true;
      webglRenderer.xr.enabled = true;
      webglRenderer.xr.setReferenceSpaceType(readReferenceSpaceType());

      // This is intentionally the first awaited browser operation.
      createdSession = await xr.requestSession(
        "immersive-ar",
        createSessionInit(overlayRoot),
      );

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
          ...readHitTestOptions(),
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
    if (
      !session ||
      !Number.isFinite(deltaX) ||
      !canTransformAfterPlacement(options.allowRotationAfterPlacement.value)
    ) {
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

    writeOffsetSurfaceMatrix(placementMatrix, anchorMatrix);
    root.matrix.copy(placementMatrix);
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
      writeOffsetSurfaceMatrix(placementMatrix, hitMatrix);
      root.matrix.copy(placementMatrix);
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

  function scaleBy(factor: number): void {
    if (
      !session ||
      !options.rotationRoot.value ||
      !Number.isFinite(factor) ||
      !canTransformAfterPlacement(options.allowScaleAfterPlacement.value)
    ) {
      return;
    }

    uniformScale = MathUtils.clamp(uniformScale * factor, 0.25, 4);
    options.rotationRoot.value.scale.setScalar(uniformScale);
    runtime.setScale(uniformScale);
  }

  /** Restores the descriptor-authored physical scale without moving the object. */
  function resetScale(): void {
    if (
      !session ||
      !canTransformAfterPlacement(options.allowScaleAfterPlacement.value)
    ) {
      return;
    }

    uniformScale = 1;
    options.rotationRoot.value?.scale.setScalar(1);
    runtime.setScale(1);
  }

  function translateByPixels(deltaX: number, deltaY: number): void {
    if (
      !session ||
      !options.rotationRoot.value ||
      !Number.isFinite(deltaX) ||
      !Number.isFinite(deltaY) ||
      !canTransformAfterPlacement(options.allowTranslationAfterPlacement.value)
    ) {
      return;
    }

    const metresPerPixel = 0.002;
    translationX = MathUtils.clamp(
      translationX + deltaX * metresPerPixel,
      -2,
      2,
    );
    translationZ = MathUtils.clamp(
      translationZ + deltaY * metresPerPixel,
      -2,
      2,
    );
    options.rotationRoot.value.position.set(translationX, 0, translationZ);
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
    if (options.enabled.value && options.autoCheck.value && !session) {
      void checkSupport();
    }
  }

  function handleVisibilityChange(): void {
    if (
      options.autoCheck.value &&
      options.enabled.value &&
      document.visibilityState === "visible" &&
      !session
    ) {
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
    scaleBy,
    resetScale,
    translateByPixels,
  };

  onBeforeRender(() => {
    // Tres owns normal rendering outside XR. During XR, this callback is paused
    // and handleXrAnimationFrame() performs both transforms and rendering.
    updateRotationRoot();
  });

  onMounted(() => {
    componentMounted = true;
    runtime.attachCommands(runtimeCommands);
    showDesktopPreview();

    if (!options.enabled.value) {
      runtime.setState({ phase: "ready" });
      return;
    }

    navigator.xr?.addEventListener("devicechange", handleXrDeviceChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    if (options.autoCheck.value) {
      void checkSupport();
    }
    else {
      runtime.setState({ phase: "ready" });
    }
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

    cleanupRuntime({ phase: "ready" }, false, false, false);

    if (activeSession) {
      void safeEndSession(activeSession).finally(releaseResourceLease);
    }
    else {
      releaseResourceLease();
    }
  });
}

export { useWebXrPlacementRuntime };
export type { WebXrPlacementRuntimeOptions };
