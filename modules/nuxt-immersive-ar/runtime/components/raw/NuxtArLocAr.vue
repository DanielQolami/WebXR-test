<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  provide,
  shallowRef,
  watch,
} from "vue";
import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import { loadLocAr } from "../../loaders/locAr";
import type { NuxtArLocArModule } from "../../loaders/locAr";
import { loadThree } from "../../loaders/three";
import { nuxtArLocArContextKey } from "./adapterContracts";
import type {
  NuxtArCameraLike,
  NuxtArLocArInstance,
  NuxtArLocArManager,
  NuxtArLocArOptions,
  NuxtArObject3DLike,
  NuxtArRawAdapterSlotProps,
  NuxtArRawConfigure,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
  NuxtArRendererLike,
  NuxtArRenderLoopMode,
} from "./adapterContracts";
import {
  dispatchRawListeners,
  readContainerSize,
  removeOwnedElement,
  stopVideoStream,
} from "./rawUtilities";
import {
  doesTresOwnRender,
  resolveNuxtArThreeContext,
  useNuxtArTresFrameLoop,
  useOptionalNuxtArTresContext,
} from "./tresIntegration";
import { useNuxtArRawAdapter } from "./useRawAdapter";

defineOptions({ inheritAttrs: false });

interface Props {
  options?: NuxtArLocArOptions;
  listeners?: NuxtArRawEventListeners;
  configure?: NuxtArRawConfigure<NuxtArLocArInstance, NuxtArLocArModule>;
  autoStart?: boolean;
  renderLoop?: NuxtArRenderLoopMode;
  startGpsOnStart?: boolean;
  container?: HTMLElement | null;
  videoElement?: HTMLVideoElement | null;
  renderer?: NuxtArRendererLike | null;
  scene?: NuxtArObject3DLike | null;
  camera?: NuxtArCameraLike | null;
}

interface Emits {
  "ready": [instance: NuxtArLocArInstance];
  "start": [instance: NuxtArLocArInstance];
  "stop": [instance: NuxtArLocArInstance];
  "disposed": [];
  "gps-update": [payload: unknown];
  "gps-error": [payload: unknown];
  "device-orientation-granted": [payload: unknown];
  "device-orientation-error": [payload: unknown];
  "error": [error: Error];
  "restart-required": [instance: NuxtArLocArInstance | null];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  options: () => ({}),
  listeners: () => ({}),
  autoStart: false,
  renderLoop: "auto",
  startGpsOnStart: false,
  container: null,
  videoElement: null,
  renderer: null,
  scene: null,
  camera: null,
});
const emit = defineEmits<Emits>();

const ownedContainer = shallowRef<HTMLElement | null>(null);
const tresContext = useOptionalNuxtArTresContext();
const hasInjectedTresContext = Boolean(tresContext);

/** Explicit raw props override renderer objects inherited from TresCanvas. */
function externalContext() {
  return resolveNuxtArThreeContext(tresContext, {
    container: props.container ?? ownedContainer.value,
    videoElement: props.videoElement,
    renderer: props.renderer,
    scene: props.scene,
    camera: props.camera,
  });
}

/** Keeps exact upstream listeners removable even though LocAR accepts arbitrary names. */
const upstreamListeners = new Map<string, (payload: unknown) => void>();

/** Keeps orientation event wrappers removable across repeated start/stop cycles. */
const orientationListeners = new Map<string, (payload: unknown) => void>();

/**
 * Tracks only permission modals created while this adapter invokes LocAR.
 * Pre-existing application or independently managed LocAR modals stay untouched.
 */
const ownedOrientationPermissionModals = new Set<HTMLElement>();

/** Lets route teardown settle an iOS permission-dialog start that is still pending. */
let cancelOrientationStart: ((cause?: unknown) => void) | null = null;

const orientationPermissionModalSelector =
  ".locar-device-orientation-permission-modal";

/** Snapshots modal identities so cleanup never removes developer-owned DOM. */
function snapshotOrientationPermissionModals(): Set<HTMLElement> {
  return new Set(document.querySelectorAll<HTMLElement>(orientationPermissionModalSelector));
}

/** Records the permission modals synchronously appended by DeviceOrientationControls.init(). */
function captureOrientationPermissionModals(
  existingModals: ReadonlySet<HTMLElement>,
): void {
  for (const modal of document.querySelectorAll<HTMLElement>(orientationPermissionModalSelector)) {
    if (!existingModals.has(modal)) {
      ownedOrientationPermissionModals.add(modal);
    }
  }
}

/** Removes only DOM created for this adapter's current or previous orientation attempt. */
function removeOwnedOrientationPermissionModals(): void {
  for (const modal of ownedOrientationPermissionModals) {
    modal.remove();
  }

  ownedOrientationPermissionModals.clear();
}

/** Emits typed aliases while preserving exact upstream names and payloads. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "ready": {
      emit("ready", payload as NuxtArLocArInstance);
      break;
    }
    case "start": {
      emit("start", payload as NuxtArLocArInstance);
      break;
    }
    case "stop": {
      emit("stop", payload as NuxtArLocArInstance);
      break;
    }
    case "disposed": {
      emit("disposed");
      break;
    }
    case "gpsupdate": {
      emit("gps-update", payload);
      break;
    }
    case "gpserror": {
      emit("gps-error", payload);
      break;
    }
    case "deviceorientationgranted": {
      emit("device-orientation-granted", payload);
      break;
    }
    case "deviceorientationerror": {
      emit("device-orientation-error", payload);
      break;
    }
    case "error": {
      emit("error", payload as Error);
      break;
    }
    case "restart-required": {
      emit("restart-required", payload as NuxtArLocArInstance | null);
      break;
    }
  }
}

/** Attaches every non-lifecycle listener name to the low-level LocAR manager. */
function attachUpstreamListeners(manager: NuxtArLocArManager): void {
  detachUpstreamListeners(manager);

  if (!manager.on) {
    return;
  }

  const lifecycleNames = new Set([
    "ready",
    "start",
    "stop",
    "disposed",
    "error",
    "restart-required",
    "deviceorientationgranted",
    "deviceorientationerror",
  ]);

  const names = new Set([
    "gpsupdate",
    "gpserror",
    ...Object.keys(props.listeners),
  ]);

  for (const name of names) {
    if (lifecycleNames.has(name)) {
      continue;
    }

    const listener = (payload: unknown) => forwardEvent(name, payload);
    upstreamListeners.set(name, listener);
    manager.on(name, listener);
  }
}

/** Detaches only manager listener wrappers registered by this adapter. */
function detachUpstreamListeners(manager: NuxtArLocArManager): void {
  for (const [name, listener] of upstreamListeners) {
    manager.off?.(name, listener);
  }

  upstreamListeners.clear();
}

/** Converts LocAR's object-shaped rejection into an actionable native Error. */
function createOrientationError(payload: unknown): Error {
  const details = typeof payload === "object" && payload !== null ?
    payload as Readonly<Record<string, unknown>> :
      {};
  const message = typeof details.message === "string" ?
    details.message :
    "LocAR could not start device-orientation tracking.";
  const error = new Error(message, { cause: payload });

  if (typeof details.code === "string") {
    error.name = details.code;
  }

  return error;
}

/** Wires LocAR orientation events and resolves only after controls are connected. */
function attachOrientationListeners(instance: NuxtArLocArInstance): Promise<void> {
  const controls = instance.orientationControls;

  if (!controls?.on) {
    return Promise.reject(new NuxtArCompatibilityError("locar", [
      "DeviceOrientationControls.on",
    ]));
  }

  detachOrientationListeners(instance);

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    function finish(callback: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      cancelOrientationStart = null;
      removeOwnedOrientationPermissionModals();
      callback();
    }

    const granted = (payload: unknown): void => {
      try {
        controls.connect?.();
        forwardEvent("deviceorientationgranted", payload);
        finish(resolve);
      }
      catch (cause) {
        finish(() => reject(cause));
      }
    };
    const denied = (payload: unknown): void => {
      try {
        forwardEvent("deviceorientationerror", payload);
      }
      finally {
        finish(() => reject(createOrientationError(payload)));
      }
    };

    orientationListeners.set("deviceorientationgranted", granted);
    orientationListeners.set("deviceorientationerror", denied);
    controls.on?.("deviceorientationgranted", granted);
    controls.on?.("deviceorientationerror", denied);
    cancelOrientationStart = (cause = new Error("LocAR device-orientation startup was cancelled.")) => {
      finish(() => reject(cause));
    };
  });
}

/** Removes orientation wrappers before the controls are disposed. */
function detachOrientationListeners(instance: NuxtArLocArInstance): void {
  const controls = instance.orientationControls;

  if (controls?.off) {
    for (const [name, listener] of orientationListeners) {
      controls.off(name, listener);
    }
  }

  orientationListeners.clear();
}

/** Creates an owned, accessible-to-consumers video element only when startup needs one. */
function createOwnedVideo(container: HTMLElement): HTMLVideoElement {
  const video = document.createElement("video");
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.setAttribute("aria-hidden", "true");
  container.prepend(video);
  return video;
}

const adapter = useNuxtArRawAdapter<NuxtArLocArInstance, NuxtArLocArModule>({
  engine: "locar",
  autoStart: () => props.autoStart,
  renderLoop: () => props.renderLoop,
  hasExternalFrameOwner(instance) {
    return doesTresOwnRender(
      tresContext,
      instance.renderer,
      instance.scene,
      instance.camera,
    );
  },
  externalContext,
  load: loadLocAr,
  async create(namespace) {
    const external = externalContext();
    const container = external.container;

    if (!container) {
      throw new NuxtArCompatibilityError("locar", ["container element"]);
    }

    if (Boolean(external.scene) !== Boolean(external.camera)) {
      throw new NuxtArCompatibilityError("locar", [
        "both scene and camera when either external object is supplied",
      ]);
    }

    const three = await loadThree();
    const { width, height } = readContainerSize(container);
    const cameraOptions = props.options.cameraOptions ?? {};
    const renderer = external.renderer ?? new three.WebGLRenderer({
      alpha: true,
      antialias: true,
      canvas: props.options.canvas,
      ...props.options.rendererOptions,
    }) as NuxtArRendererLike;
    const scene = external.scene ?? new three.Scene() as NuxtArObject3DLike;
    const camera = external.camera ?? new three.PerspectiveCamera(
      cameraOptions.hFov ?? 80,
      width / height,
      cameraOptions.near ?? 0.001,
      cameraOptions.far ?? 1000,
    ) as NuxtArCameraLike;
    const managerValue = new namespace.LocAR(
      scene as unknown as ConstructorParameters<NuxtArLocArModule["LocAR"]>[0],
      camera as unknown as ConstructorParameters<NuxtArLocArModule["LocAR"]>[1],
      props.options.gpsOptions as ConstructorParameters<NuxtArLocArModule["LocAR"]>[2],
      props.options.serverLogger as ConstructorParameters<NuxtArLocArModule["LocAR"]>[3],
      props.options.projection as ConstructorParameters<NuxtArLocArModule["LocAR"]>[4],
    );

    if (typeof managerValue !== "object" || managerValue === null) {
      throw new NuxtArCompatibilityError("locar", ["LocAR instance"]);
    }

    const manager = managerValue as unknown as NuxtArLocArManager;

    renderer.setSize?.(width, height, false);

    if (!props.renderer && renderer.domElement && renderer.domElement.parentElement !== container) {
      container.append(renderer.domElement);
    }

    const instance: NuxtArLocArInstance = {
      app: null,
      locar: manager,
      renderer,
      scene,
      camera,
      video: external.videoElement ?? null,
      mediaStream: null,
      orientationControls: null,
      ownsRenderer: !external.renderer,
      ownsVideoElement: false,
      ownsMediaStream: false,
      container,
    };

    attachUpstreamListeners(manager);
    return instance;
  },
  async configure(instance, context) {
    await props.configure?.(instance, context);
  },
  async start(instance) {
    // A previous interrupted attempt must not leave an actionable permission UI behind.
    removeOwnedOrientationPermissionModals();
    const existingVideo = externalContext().videoElement;
    const video = existingVideo ?? createOwnedVideo(instance.container);
    const existingStream = video.srcObject;

    instance.video = video;
    instance.ownsVideoElement = !existingVideo;

    if (existingStream instanceof MediaStream) {
      instance.mediaStream = existingStream;
      instance.ownsMediaStream = false;
    }
    else {
      const stream = await navigator.mediaDevices.getUserMedia(
        props.options.videoConstraints ?? {
          audio: false,
          video: { facingMode: "environment" },
        },
      );
      video.srcObject = stream;
      instance.mediaStream = stream;
      instance.ownsMediaStream = true;
    }

    await video.play();

    const orientationOptions = props.options.deviceOrientationOptions ?? { enabled: true };

    if (orientationOptions.enabled !== false && instance.camera) {
      if (!adapter.namespace.value?.DeviceOrientationControls) {
        throw new NuxtArCompatibilityError("locar", ["DeviceOrientationControls constructor"]);
      }

      const controlsValue = new adapter.namespace.value.DeviceOrientationControls(
        instance.camera as unknown as ConstructorParameters<
          NuxtArLocArModule["DeviceOrientationControls"]
        >[0],
        orientationOptions as ConstructorParameters<
          NuxtArLocArModule["DeviceOrientationControls"]
        >[1],
      );

      if (typeof controlsValue !== "object" || controlsValue === null) {
        throw new NuxtArCompatibilityError("locar", ["DeviceOrientationControls instance"]);
      }

      const controls = controlsValue as unknown as NonNullable<
        NuxtArLocArInstance["orientationControls"]
      >;
      instance.orientationControls = controls;
      const orientationReady = attachOrientationListeners(instance);
      const existingPermissionModals = snapshotOrientationPermissionModals();

      if (!controls.init) {
        cancelOrientationStart?.(new NuxtArCompatibilityError("locar", [
          "DeviceOrientationControls.init",
        ]));
      }
      else {
        try {
          controls.init();
        }
        catch (cause) {
          cancelOrientationStart?.(cause);
        }
        finally {
          captureOrientationPermissionModals(existingPermissionModals);

          // A synchronous grant/error can settle before the newly created DOM is captured.
          if (!cancelOrientationStart) {
            removeOwnedOrientationPermissionModals();
          }
        }
      }

      await orientationReady;
    }

    if (props.startGpsOnStart) {
      await instance.locar.startGps?.();
    }
  },
  cancelStart() {
    cancelOrientationStart?.();
  },
  async stop(instance) {
    cancelOrientationStart?.();
    cancelOrientationStart = null;
    removeOwnedOrientationPermissionModals();
    detachOrientationListeners(instance);
    instance.orientationControls?.disconnect?.();
    instance.orientationControls?.dispose?.();
    instance.orientationControls = null;
    instance.locar.stopGps?.();

    if (instance.ownsMediaStream) {
      stopVideoStream(instance.video);
    }

    instance.mediaStream = null;
    instance.ownsMediaStream = false;

    if (instance.ownsVideoElement) {
      instance.video?.remove();
    }

    instance.video = externalContext().videoElement ?? null;
    instance.ownsVideoElement = false;
  },
  disposeInstance(instance) {
    removeOwnedOrientationPermissionModals();
    detachUpstreamListeners(instance.locar);

    if (instance.ownsRenderer) {
      instance.renderer?.dispose?.();
      removeOwnedElement(instance.renderer?.domElement, instance.container);
    }
  },
  resize(instance) {
    if (!instance.renderer || !instance.camera) {
      return;
    }

    const { width, height } = readContainerSize(instance.container);
    instance.renderer.setSize?.(width, height, false);
    instance.camera.aspect = width / height;
    instance.camera.updateProjectionMatrix?.();
  },
  update(instance) {
    instance.orientationControls?.update?.();

    if (
      instance.renderer &&
      instance.scene &&
      instance.camera &&
      !doesTresOwnRender(tresContext, instance.renderer, instance.scene, instance.camera)
    ) {
      instance.renderer.render?.(instance.scene, instance.camera);
    }
  },
  onEvent: forwardEvent,
});

useNuxtArTresFrameLoop(
  tresContext,
  () => props.renderLoop,
  () => adapter.state.value.status === "running",
  adapter.update,
);

/** Returns the low-level manager without implicitly starting camera, sensors, or GPS. */
async function whenManagerReady(): Promise<NuxtArLocArManager> {
  return (await adapter.whenReady()).locar;
}

/** Starts real GPS tracking explicitly so it remains developer-controlled. */
async function startGps(): Promise<boolean> {
  const manager = await whenManagerReady();

  if (!manager.startGps) {
    throw new NuxtArCompatibilityError("locar", ["LocAR.startGps"]);
  }

  return await manager.startGps() !== false;
}

/** Stops only LocAR's geolocation watcher, leaving camera and orientation intact. */
async function stopGps(): Promise<void> {
  const manager = await whenManagerReady();
  manager.stopGps?.();
}

/** Supplies a deterministic location for previews, tests, and custom sources. */
async function fakeGps(
  longitude: number,
  latitude: number,
  elevation?: number,
  accuracy?: number,
): Promise<void> {
  const manager = await whenManagerReady();

  if (!manager.fakeGps) {
    throw new NuxtArCompatibilityError("locar", ["LocAR.fakeGps"]);
  }

  manager.fakeGps(longitude, latitude, elevation, accuracy);
}

provide(nuxtArLocArContextKey, { adapter, whenManagerReady });

const slotProps = computed(() => ({
  ...adapter,
  currentState: adapter.state.value,
  currentInstance: adapter.instance.value,
  currentNamespace: adapter.namespace.value,
  app: adapter.instance.value?.app ?? null,
  App: adapter.namespace.value?.App ?? null,
  ClickHandler: adapter.namespace.value?.ClickHandler ?? null,
  LocAR: adapter.namespace.value?.LocAR ?? null,
  EventEmitter: adapter.namespace.value?.EventEmitter ?? null,
  SphMercProjection: adapter.namespace.value?.SphMercProjection ?? null,
  Webcam: adapter.namespace.value?.Webcam ?? null,
  DeviceOrientationControls:
    adapter.namespace.value?.DeviceOrientationControls ?? null,
  manager: adapter.instance.value?.locar ?? null,
  renderer: adapter.instance.value?.renderer ?? null,
  scene: adapter.instance.value?.scene ?? null,
  camera: adapter.instance.value?.camera ?? null,
  video: adapter.instance.value?.video ?? null,
  mediaStream: adapter.instance.value?.mediaStream ?? null,
  orientationControls: adapter.instance.value?.orientationControls ?? null,
  upstreamNamespace: adapter.namespace.value?.namespace ?? null,
  whenManagerReady,
  startGps,
  stopGps,
  fakeGps,
}) satisfies NuxtArRawAdapterSlotProps<NuxtArLocArInstance, NuxtArLocArModule> & {
  app: NuxtArLocArInstance["app"];
  App: NuxtArLocArModule["App"] | null;
  ClickHandler: NuxtArLocArModule["ClickHandler"] | null;
  LocAR: NuxtArLocArModule["LocAR"] | null;
  EventEmitter: NuxtArLocArModule["EventEmitter"] | null;
  SphMercProjection: NuxtArLocArModule["SphMercProjection"] | null;
  Webcam: NuxtArLocArModule["Webcam"] | null;
  DeviceOrientationControls:
    NuxtArLocArModule["DeviceOrientationControls"] | null;
  manager: NuxtArLocArManager | null;
  renderer: NuxtArRendererLike | null;
  scene: NuxtArObject3DLike | null;
  camera: NuxtArCameraLike | null;
  video: HTMLVideoElement | null;
  mediaStream: MediaStream | null;
  orientationControls: NuxtArLocArInstance["orientationControls"];
  upstreamNamespace: NuxtArLocArModule["namespace"] | null;
  whenManagerReady: typeof whenManagerReady;
  startGps: typeof startGps;
  stopGps: typeof stopGps;
  fakeGps: typeof fakeGps;
});

/** Rebinds listener maps without restarting camera, sensors, or GPS. */
watch(
  () => props.listeners,
  () => {
    const manager = adapter.instance.value?.locar;

    if (manager) {
      attachUpstreamListeners(manager);
    }
  },
);

watch(
  () => {
    const external = externalContext();
    return [
      props.options,
      external.container,
      external.videoElement,
      external.renderer,
      external.scene,
      external.camera,
    ] as const;
  },
  () => adapter.markNeedsRestart(),
);

/** Resizes only an owned renderer; external TresJS sizing stays with its canvas owner. */
function onWindowResize(): void {
  if (!externalContext().renderer) {
    adapter.resize();
  }
}

onMounted(() => window.addEventListener("resize", onWindowResize, { passive: true }));
onBeforeUnmount(() => window.removeEventListener("resize", onWindowResize));

const manager = computed(() => adapter.instance.value?.locar ?? null);
const app = computed(() => adapter.instance.value?.app ?? null);
const App = computed(() => adapter.namespace.value?.App ?? null);
const ClickHandler = computed(() => adapter.namespace.value?.ClickHandler ?? null);
const LocAR = computed(() => adapter.namespace.value?.LocAR ?? null);
const EventEmitter = computed(() => adapter.namespace.value?.EventEmitter ?? null);
const SphMercProjection = computed(
  () => adapter.namespace.value?.SphMercProjection ?? null,
);
const Webcam = computed(() => adapter.namespace.value?.Webcam ?? null);
const DeviceOrientationControls = computed(
  () => adapter.namespace.value?.DeviceOrientationControls ?? null,
);
const upstreamNamespace = computed(() => adapter.namespace.value?.namespace ?? null);
const rawRenderer = computed(() => adapter.instance.value?.renderer ?? null);
const rawScene = computed(() => adapter.instance.value?.scene ?? null);
const rawCamera = computed(() => adapter.instance.value?.camera ?? null);
const video = computed(() => adapter.instance.value?.video ?? null);
const mediaStream = computed(() => adapter.instance.value?.mediaStream ?? null);
const orientationControls = computed(
  () => adapter.instance.value?.orientationControls ?? null,
);

defineExpose({
  ...adapter,
  App,
  ClickHandler,
  DeviceOrientationControls,
  EventEmitter,
  LocAR,
  SphMercProjection,
  Webcam,
  app,
  camera: rawCamera,
  whenManagerReady,
  manager,
  mediaStream,
  orientationControls,
  renderer: rawRenderer,
  scene: rawScene,
  startGps,
  stopGps,
  fakeGps,
  upstreamNamespace,
  video,
});
</script>

<template>
  <div
    v-if="!props.container && !hasInjectedTresContext"
    ref="ownedContainer"
    v-bind="$attrs"
  >
    <slot v-bind="slotProps" />
  </div>
  <slot
    v-else
    v-bind="slotProps"
  />
</template>
