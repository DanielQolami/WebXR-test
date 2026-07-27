<script setup lang="ts">
import {
  computed,
  markRaw,
  onBeforeUnmount,
  onMounted,
  readonly,
  shallowRef,
  watch,
} from "vue";
import {
  acquireNuxtArResourceLease,
  releaseNuxtArResourceLease,
} from "../../core/resourceLease";
import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import type {
  NuxtArCameraLike,
  NuxtArObject3DLike,
  NuxtArRawAdapterState,
  NuxtArRawConfigure,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import type {
  NuxtArExtendedXrSession,
  NuxtArWebXrInstance,
  NuxtArWebXrRendererLike,
  NuxtArWebXrSessionInit,
} from "./webXrContracts";
import {
  dispatchRawListeners,
  normalizeRawAdapterError,
} from "./rawUtilities";
import {
  resolveNuxtArThreeContext,
  useOptionalNuxtArTresContext,
} from "./tresIntegration";

interface Props {
  container?: HTMLElement | null;
  videoElement?: HTMLVideoElement | null;
  renderer?: NuxtArWebXrRendererLike | null;
  scene?: NuxtArObject3DLike | null;
  camera?: NuxtArCameraLike | null;
  sessionMode?: XRSessionMode;
  sessionInit?: NuxtArWebXrSessionInit;
  requiredFeatures?: readonly string[];
  optionalFeatures?: readonly string[];
  depthSensing?: XRDepthStateInit;
  referenceSpaceType?: XRReferenceSpaceType;
  hitTest?: boolean;
  hitTestOptions?: Omit<XRHitTestOptionsInit, "space">;
  domOverlayRoot?: HTMLElement | null;
  lightProbeOptions?: Readonly<Record<string, unknown>>;
  listeners?: NuxtArRawEventListeners;
  configure?: NuxtArRawConfigure<NuxtArWebXrInstance, XRSystem>;
  autoStart?: boolean;
}

interface Emits {
  "ready": [instance: NuxtArWebXrInstance];
  "start": [session: XRSession];
  "stop": [session: XRSession | null];
  "frame": [frame: XRFrame];
  "hit-test": [results: readonly XRHitTestResult[]];
  "session-end": [session: XRSession];
  "error": [error: Error];
  "restart-required": [instance: NuxtArWebXrInstance];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  container: null,
  videoElement: null,
  renderer: null,
  scene: null,
  camera: null,
  sessionMode: "immersive-ar",
  sessionInit: () => ({}),
  requiredFeatures: () => ["hit-test"],
  optionalFeatures: () => [
    "anchors",
    "plane-detection",
    "light-estimation",
    "depth-sensing",
  ],
  referenceSpaceType: "local",
  hitTest: true,
  hitTestOptions: () => ({}),
  domOverlayRoot: null,
  lightProbeOptions: () => ({}),
  listeners: () => ({}),
  autoStart: false,
});
const emit = defineEmits<Emits>();

/** WebXR state changes are reactive, while XRFrame data remains on the raw instance. */
const state = shallowRef<NuxtArRawAdapterState>({
  status: "idle",
  needsRestart: false,
  error: null,
});
const instance = shallowRef<NuxtArWebXrInstance | null>(null);
const namespace = shallowRef<XRSystem | null>(null);
const leaseOwner = Symbol("native-webxr");
const tresContext = useOptionalNuxtArTresContext();

let startTask: Promise<void> | null = null;
let stopTask: Promise<void> | null = null;
let readyTask: Promise<NuxtArWebXrInstance> | null = null;
let frameRequest: number | null = null;
let ownsLease = false;
let disposed = false;
let stopRequested = false;

/** Explicit objects take precedence over the nearest optional TresCanvas context. */
function externalContext() {
  return resolveNuxtArThreeContext(tresContext, {
    container: props.container,
    videoElement: props.videoElement,
    renderer: props.renderer,
    scene: props.scene,
    camera: props.camera,
  });
}

/** Updates low-frequency lifecycle state without proxying raw browser objects. */
function setState(
  status: NuxtArRawAdapterState["status"],
  error: Error | null = null,
): void {
  state.value = {
    status,
    needsRestart: state.value.needsRestart,
    error,
  };
}

/** Preserves original WebXR payloads in both open listener maps and raw events. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "ready": {
      emit("ready", payload as NuxtArWebXrInstance);
      break;
    }
    case "start": {
      emit("start", payload as XRSession);
      break;
    }
    case "stop": {
      emit("stop", payload as XRSession | null);
      break;
    }
    case "frame": {
      emit("frame", payload as XRFrame);
      break;
    }
    case "hit-test": {
      emit("hit-test", payload as readonly XRHitTestResult[]);
      break;
    }
    case "session-end": {
      emit("session-end", payload as XRSession);
      break;
    }
    case "error": {
      emit("error", payload as Error);
      break;
    }
    case "restart-required": {
      emit("restart-required", payload as NuxtArWebXrInstance);
      break;
    }
  }
}

/** Creates the non-permission-bearing wrapper synchronously after hydration. */
function createInstance(): NuxtArWebXrInstance {
  if (typeof window === "undefined" || !navigator.xr) {
    throw new NuxtArCompatibilityError("WebXR", ["navigator.xr"]);
  }

  if (instance.value) {
    return instance.value;
  }

  const external = externalContext();
  const renderer = external.renderer as NuxtArWebXrRendererLike | null;

  const created: NuxtArWebXrInstance = markRaw({
    container: external.container ?? null,
    videoElement: external.videoElement ?? null,
    renderer,
    scene: external.scene ?? null,
    camera: external.camera ?? null,
    session: null,
    referenceSpace: null,
    viewerSpace: null,
    hitTestSource: null,
    frame: null,
    hitTestResults: [],
    anchors: new Set<XRAnchor>(),
    planes: null,
    lightProbe: null,
  });

  namespace.value = navigator.xr;
  instance.value = created;
  return created;
}

/** Configures the permission-free wrapper and resolves only after it is ready for start(). */
function whenReady(): Promise<NuxtArWebXrInstance> {
  if (readyTask) {
    return readyTask;
  }

  if (instance.value && state.value.status !== "idle" && state.value.status !== "error") {
    return Promise.resolve(instance.value);
  }

  let created: NuxtArWebXrInstance;
  let configuration: void | Promise<void>;

  try {
    setState("loading");
    created = createInstance();
    const xrSystem = namespace.value;

    if (!xrSystem) {
      throw new NuxtArCompatibilityError("WebXR", ["navigator.xr"]);
    }

    configuration = props.configure?.(created, {
      engine: "WebXR",
      namespace: xrSystem,
      container: created.container,
      videoElement: created.videoElement,
      renderer: created.renderer,
      scene: created.scene,
      camera: created.camera,
    });
  }
  catch (cause) {
    const error = normalizeRawAdapterError(cause);
    instance.value = null;
    namespace.value = null;
    setState("error", error);
    forwardEvent("error", error);
    return Promise.reject(error);
  }

  const task = Promise.resolve(configuration)
    .then(() => {
      if (state.value.status === "loading" || state.value.status === "error") {
        setState("ready");
      }

      forwardEvent("ready", created);
      return created;
    })
    .catch((cause) => {
      const error = normalizeRawAdapterError(cause);

      if (instance.value === created) {
        instance.value = null;
        namespace.value = null;
      }

      setState("error", error);
      forwardEvent("error", error);
      throw error;
    })
    .finally(() => {
      if (readyTask === task) {
        readyTask = null;
      }
    });

  readyTask = task;
  return task;
}

/** Builds session options with explicit adapter props overriding the open passthrough bag. */
function createSessionInit(): XRSessionInit {
  const optionalFeatures = [...props.optionalFeatures];
  const init: NuxtArWebXrSessionInit = {
    ...props.sessionInit,
    requiredFeatures: [...props.requiredFeatures],
    optionalFeatures,
  };
  const requestsDepthSensing = [
    ...props.requiredFeatures,
    ...optionalFeatures,
  ].includes("depth-sensing");

  if (requestsDepthSensing) {
    init.depthSensing = {
      usagePreference: ["gpu-optimized", "cpu-optimized"],
      dataFormatPreference: ["float32", "luminance-alpha", "unsigned-short"],
      ...props.sessionInit.depthSensing as XRDepthStateInit | undefined,
      ...props.depthSensing,
    };
  }

  if (props.domOverlayRoot) {
    if (!optionalFeatures.includes("dom-overlay")) {
      optionalFeatures.push("dom-overlay");
    }

    init.domOverlay = { root: props.domOverlayRoot };
  }

  return init;
}

/** Publishes the newest XRFrame and optional module data without Vue per-frame writes. */
function onXrFrame(_time: DOMHighResTimeStamp, frame: XRFrame): void {
  frameRequest = null;

  const current = instance.value;
  const session = current?.session;

  if (!current || !session || state.value.status !== "running") {
    return;
  }

  current.frame = frame;
  current.planes = frame.detectedPlanes ?? null;

  if (frame.trackedAnchors) {
    current.anchors = new Set(frame.trackedAnchors);
  }

  if (current.hitTestSource) {
    current.hitTestResults = frame.getHitTestResults(current.hitTestSource);
    forwardEvent("hit-test", current.hitTestResults);
  }

  forwardEvent("frame", frame);
  frameRequest = session.requestAnimationFrame(onXrFrame);
}

/** Cancels the adapter's observation callback without replacing a TresJS render loop. */
function cancelFrameObservation(session: XRSession | null): void {
  if (session && frameRequest !== null) {
    session.cancelAnimationFrame(frameRequest);
  }

  frameRequest = null;
}

/** Deletes only anchors currently tracked by this adapter. */
function clearAnchors(current: NuxtArWebXrInstance): void {
  for (const anchor of current.anchors) {
    try {
      anchor.delete();
    }
    catch {
      // Some runtimes invalidate anchors before dispatching the session end event.
    }
  }

  current.anchors.clear();
}

/** Clears one ended session while preserving the reusable wrapper instance. */
async function cleanupSession(
  current: NuxtArWebXrInstance,
  endedSession: XRSession | null,
): Promise<void> {
  let cleanupError: Error | null = null;

  try {
    cancelFrameObservation(endedSession);
  }
  catch (cause) {
    cleanupError = normalizeRawAdapterError(cause);
  }

  try {
    current.hitTestSource?.cancel();
  }
  catch (cause) {
    cleanupError ??= normalizeRawAdapterError(cause);
  }

  current.hitTestSource = null;
  clearAnchors(current);
  current.session = null;
  current.referenceSpace = null;
  current.viewerSpace = null;
  current.frame = null;
  current.hitTestResults = [];
  current.planes = null;
  current.lightProbe = null;

  try {
    if (current.renderer?.xr.setSession) {
      await current.renderer.xr.setSession(null);
    }
  }
  catch (cause) {
    cleanupError ??= normalizeRawAdapterError(cause);
  }
  finally {
    if (ownsLease) {
      releaseNuxtArResourceLease(leaseOwner);
      ownsLease = false;
    }
  }

  if (cleanupError) {
    throw cleanupError;
  }
}

/** Handles browser-initiated session termination exactly once. */
function onSessionEnd(_event: Event): void {
  const endedSession = instance.value?.session ?? null;

  if (!instance.value || !endedSession) {
    return;
  }

  const current = instance.value;

  void cleanupSession(current, endedSession)
    .then(() => {
      setState(disposed ? "disposed" : "ready");
    })
    .catch((cause) => {
      const error = normalizeRawAdapterError(cause);
      setState("error", error);
      forwardEvent("error", error);
    })
    .finally(() => {
      forwardEvent("session-end", endedSession);
      forwardEvent("stop", endedSession);
    });
}

/**
 * Requests the session synchronously in the calling user gesture. No capability promise,
 * component initialization, or other await is inserted before requestSession().
 */
function start(): Promise<void> {
  if (disposed) {
    return Promise.reject(new Error("WebXR adapter has been disposed."));
  }

  if (state.value.status === "running") {
    return Promise.resolve();
  }

  if (startTask) {
    return startTask;
  }

  if (typeof window === "undefined" || !navigator.xr) {
    return Promise.reject(new NuxtArCompatibilityError("WebXR", ["navigator.xr"]));
  }

  // Calling whenReady() begins configure synchronously but never waits before requestSession().
  const readiness = whenReady();
  const current = instance.value;

  if (!current) {
    return readiness.then(() => start());
  }

  try {
    stopRequested = false;
    acquireNuxtArResourceLease(leaseOwner, "native WebXR");
    ownsLease = true;
    setState("starting");

    // Keep this call synchronous with start(); transient activation can be lost after await.
    const sessionPromise = navigator.xr.requestSession(
      props.sessionMode,
      createSessionInit(),
    );

    startTask = sessionPromise.then(async (sessionValue) => {
      const session = sessionValue as NuxtArExtendedXrSession;
      current.session = session;
      session.addEventListener("end", onSessionEnd, { once: true });
      await readiness;

      if (disposed || stopRequested) {
        throw new Error("WebXR session launch was cancelled.");
      }

      if (current.renderer) {
        current.renderer.xr.enabled = true;
        current.renderer.xr.setReferenceSpaceType?.(props.referenceSpaceType);
        await current.renderer.xr.setSession?.(session);
      }

      current.referenceSpace = await session.requestReferenceSpace(props.referenceSpaceType);

      if (props.hitTest) {
        current.viewerSpace = await session.requestReferenceSpace("viewer");

        if (!session.requestHitTestSource) {
          throw new NuxtArCompatibilityError("WebXR", ["XRSession.requestHitTestSource"]);
        }

        current.hitTestSource = await session.requestHitTestSource({
          ...props.hitTestOptions,
          space: current.viewerSpace,
        }) ?? null;
      }

      if (session.requestLightProbe) {
        try {
          current.lightProbe = await session.requestLightProbe(props.lightProbeOptions);
        }
        catch (cause) {
          forwardEvent("light-probe-error", cause);
        }
      }

      setState("running");
      frameRequest = session.requestAnimationFrame(onXrFrame);
      forwardEvent("start", session);
    }).catch(async (cause) => {
      const error = normalizeRawAdapterError(cause);
      let cleanupError: Error | null = null;

      if (current.session) {
        current.session.removeEventListener("end", onSessionEnd);

        try {
          await current.session.end();
        }
        catch {
          // Cleanup below remains authoritative if a partial session cannot end cleanly.
        }
      }

      try {
        await cleanupSession(current, current.session);
      }
      catch (cleanupCause) {
        cleanupError = normalizeRawAdapterError(cleanupCause);
      }

      if (disposed) {
        setState("disposed", error);
      }
      else {
        setState("error", error);
        forwardEvent("error", error);
      }

      if (cleanupError) {
        forwardEvent("cleanup-error", cleanupError);
      }

      throw error;
    }).finally(() => {
      startTask = null;
    });

    return startTask;
  }
  catch (cause) {
    const error = normalizeRawAdapterError(cause);

    if (ownsLease) {
      releaseNuxtArResourceLease(leaseOwner);
      ownsLease = false;
    }

    setState("error", error);
    forwardEvent("error", error);
    return Promise.reject(error);
  }
}

/** Ends the active session and waits for deterministic local cleanup. */
async function stop(): Promise<void> {
  stopRequested = true;

  if (stopTask) {
    return stopTask;
  }

  if (startTask) {
    try {
      await startTask;
    }
    catch {
      // The launch path ends a granted session and releases its lease on cancellation.
    }
  }

  const current = instance.value;
  const session = current?.session ?? null;

  if (!current || !session) {
    return;
  }

  stopTask = (async () => {
    setState("stopping");
    session.removeEventListener("end", onSessionEnd);
    let stopError: Error | null = null;

    try {
      await session.end();
    }
    catch (cause) {
      stopError = normalizeRawAdapterError(cause);
    }

    try {
      await cleanupSession(current, session);
    }
    catch (cause) {
      stopError ??= normalizeRawAdapterError(cause);
    }

    if (stopError) {
      setState("error", stopError);
      forwardEvent("error", stopError);
      throw stopError;
    }

    setState(disposed ? "disposed" : "ready");
    forwardEvent("stop", session);
  })().finally(() => {
    stopTask = null;
  });

  return stopTask;
}

/**
 * Rebuilds constructor-bound state without requesting a new XR session.
 *
 * Ending an existing session is asynchronous and therefore consumes the original
 * transient-activation window. Call `start()` from a later user gesture after
 * this promise resolves instead of attempting to resume implicitly.
 */
async function restart(): Promise<void> {
  await stop();
  instance.value = null;
  namespace.value = null;
  readyTask = null;
  state.value = {
    status: "idle",
    needsRestart: false,
    error: null,
  };
  await whenReady();
}

/** WebXR rendering is owned by the supplied renderer; manual update is intentionally empty. */
function update(_delta = 0): void {}

/** Resizing remains the supplied renderer/container owner's responsibility. */
function resize(): void {}

/** Ends the session and releases all raw handles owned by this mounted adapter. */
async function dispose(): Promise<void> {
  disposed = true;
  stopRequested = true;
  let disposalError: Error | null = null;

  try {
    await stop();
  }
  catch (cause) {
    disposalError = normalizeRawAdapterError(cause);
  }

  try {
    if (instance.value) {
      await cleanupSession(instance.value, instance.value.session);
    }
  }
  catch (cause) {
    disposalError ??= normalizeRawAdapterError(cause);
  }
  finally {
    instance.value = null;
    namespace.value = null;
    readyTask = null;
    setState("disposed", disposalError);
  }

  if (disposalError) {
    throw disposalError;
  }
}

/** Performs the advisory support query without requesting a session or permission. */
async function checkSupport(): Promise<boolean> {
  if (typeof window === "undefined" || !navigator.xr) {
    return false;
  }

  return navigator.xr.isSessionSupported(props.sessionMode);
}

/** Creates and tracks an anchor from an unmodified hit-test result. */
async function createAnchor(result: XRHitTestResult): Promise<XRAnchor> {
  if (!result.createAnchor) {
    throw new NuxtArCompatibilityError("WebXR", ["XRHitTestResult.createAnchor"]);
  }

  const anchor = await result.createAnchor();
  instance.value?.anchors.add(anchor);
  return anchor;
}

/** Reads optional depth data for a view without assuming which depth module is active. */
function getDepthInformation(view: XRView): XRCPUDepthInformation | XRWebGLDepthInformation | null {
  const frame = instance.value?.frame as (XRFrame & {
    getDepthInformation?(view: XRView): XRCPUDepthInformation | XRWebGLDepthInformation | null;
  }) | null | undefined;

  return frame?.getDepthInformation?.(view) ?? null;
}

const slotProps = computed(() => ({
  state,
  instance,
  namespace,
  currentState: state.value,
  currentInstance: instance.value,
  currentSession: instance.value?.session ?? null,
  currentReferenceSpace: instance.value?.referenceSpace ?? null,
  start,
  stop,
  restart,
  resize,
  update,
  dispose,
  whenReady,
  checkSupport,
  createAnchor,
  getDepthInformation,
}));

watch(
  () => [
    props.container,
    props.videoElement,
    props.renderer,
    props.scene,
    props.camera,
    props.sessionMode,
    props.sessionInit,
    props.requiredFeatures,
    props.optionalFeatures,
    props.depthSensing,
    props.referenceSpaceType,
    props.hitTest,
    props.hitTestOptions,
    props.domOverlayRoot,
    props.lightProbeOptions,
  ] as const,
  () => {
    if (state.value.status === "idle" || state.value.status === "loading") {
      return;
    }

    if (!state.value.needsRestart && instance.value) {
      state.value = {
        ...state.value,
        needsRestart: true,
      };
      forwardEvent("restart-required", instance.value);
    }
  },
);

onMounted(() => {
  disposed = false;
  stopRequested = false;
  void whenReady()
    .then(async () => {
      if (props.autoStart) {
        await start();
      }
    })
    .catch(() => {
      // Lifecycle methods already publish their typed errors exactly once.
    });
});

onBeforeUnmount(() => {
  void dispose().catch(() => {
    // Cleanup has already released the shared lease and published the failure.
  });
});

defineExpose({
  state: readonly(state),
  instance: readonly(instance),
  namespace: readonly(namespace),
  session: computed(() => instance.value?.session ?? null),
  referenceSpace: computed(() => instance.value?.referenceSpace ?? null),
  viewerSpace: computed(() => instance.value?.viewerSpace ?? null),
  hitTestSource: computed(() => instance.value?.hitTestSource ?? null),
  anchors: computed(() => instance.value?.anchors ?? null),
  planes: computed(() => instance.value?.planes ?? null),
  lightProbe: computed(() => instance.value?.lightProbe ?? null),
  getFrame: () => instance.value?.frame ?? null,
  getHitTestResults: () => instance.value?.hitTestResults ?? [],
  whenReady,
  checkSupport,
  start,
  stop,
  restart,
  resize,
  update,
  dispose,
  createAnchor,
  getDepthInformation,
});
</script>

<template>
  <slot v-bind="slotProps" />
</template>
