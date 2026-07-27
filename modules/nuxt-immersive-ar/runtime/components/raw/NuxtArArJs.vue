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
import { loadArJs } from "../../loaders/arJs";
import type { NuxtArArJsModule } from "../../loaders/arJs";
import { loadThree } from "../../loaders/three";
import { nuxtArArJsContextKey } from "./adapterContracts";
import type {
  NuxtArArJsContext,
  NuxtArArJsContextOptions,
  NuxtArArJsInstance,
  NuxtArArJsMarkerControls,
  NuxtArArJsSource,
  NuxtArArJsSourceOptions,
  NuxtArCameraLike,
  NuxtArObject3DLike,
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
  sourceOptions?: NuxtArArJsSourceOptions;
  contextOptions?: NuxtArArJsContextOptions;
  rendererOptions?: Readonly<Record<string, unknown>>;
  listeners?: NuxtArRawEventListeners;
  configure?: NuxtArRawConfigure<NuxtArArJsInstance, NuxtArArJsModule>;
  autoStart?: boolean;
  renderLoop?: NuxtArRenderLoopMode;
  container?: HTMLElement | null;
  videoElement?: HTMLVideoElement | null;
  source?: NuxtArArJsSource | null;
  context?: NuxtArArJsContext | null;
  renderer?: NuxtArRendererLike | null;
  scene?: NuxtArObject3DLike | null;
  camera?: NuxtArCameraLike | null;
}

interface Emits {
  "ready": [instance: NuxtArArJsInstance];
  "start": [instance: NuxtArArJsInstance];
  "stop": [instance: NuxtArArJsInstance];
  "disposed": [];
  "error": [error: Error];
  "restart-required": [instance: NuxtArArJsInstance | null];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  sourceOptions: () => ({}),
  contextOptions: () => ({}),
  rendererOptions: () => ({}),
  listeners: () => ({}),
  autoStart: false,
  renderLoop: "auto",
  container: null,
  videoElement: null,
  source: null,
  context: null,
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

/** Keeps marker visibility polling in the root frame without publishing per-frame Vue state. */
const frameCallbacks = new Set<(delta: number) => void>();

/** Emits typed lifecycle events and the same payload through the open listener map. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "ready": {
      emit("ready", payload as NuxtArArJsInstance);
      break;
    }
    case "start": {
      emit("start", payload as NuxtArArJsInstance);
      break;
    }
    case "stop": {
      emit("stop", payload as NuxtArArJsInstance);
      break;
    }
    case "disposed": {
      emit("disposed");
      break;
    }
    case "error": {
      emit("error", payload as Error);
      break;
    }
    case "restart-required": {
      emit("restart-required", payload as NuxtArArJsInstance | null);
      break;
    }
  }
}

/** Promisifies AR.js's callback-only source initialization without changing its error. */
function initializeSource(source: NuxtArArJsSource): Promise<void> {
  if (!source.init) {
    throw new NuxtArCompatibilityError("@ar-js-org/ar.js", ["ArToolkitSource.init"]);
  }

  return new Promise((resolve, reject) => {
    source.init?.(resolve, reject);
  });
}

/** Promisifies AR.js's callback-only context initialization. */
function initializeContext(context: NuxtArArJsContext): Promise<void> {
  if (!context.init) {
    throw new NuxtArCompatibilityError("@ar-js-org/ar.js", ["ArToolkitContext.init"]);
  }

  return new Promise((resolve) => {
    context.init?.(resolve);
  });
}

const adapter = useNuxtArRawAdapter<NuxtArArJsInstance, NuxtArArJsModule>({
  engine: "@ar-js-org/ar.js",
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
  load: loadArJs,
  async create(namespace) {
    const external = externalContext();
    const container = external.container;

    if (!container) {
      throw new NuxtArCompatibilityError("@ar-js-org/ar.js", ["container element"]);
    }

    const three = await loadThree();
    const { width, height } = readContainerSize(container);
    const renderer = external.renderer ?? new three.WebGLRenderer({
      alpha: true,
      antialias: true,
      ...props.rendererOptions,
    }) as NuxtArRendererLike;
    const scene = external.scene ?? new three.Scene() as NuxtArObject3DLike;
    const camera = external.camera ?? new three.PerspectiveCamera(
      50,
      width / height,
      0.01,
      1000,
    ) as NuxtArCameraLike;
    const source = props.source ??
      new namespace.ArToolkitSource({
        sourceType: "webcam",
        ...props.sourceOptions,
      } as ConstructorParameters<NuxtArArJsModule["ArToolkitSource"]>[0]) as unknown as NuxtArArJsSource;
    const context = props.context ??
      new namespace.ArToolkitContext(
        props.contextOptions as ConstructorParameters<NuxtArArJsModule["ArToolkitContext"]>[0],
      ) as unknown as NuxtArArJsContext;

    if (external.videoElement) {
      const mutableSource = source as Record<string, unknown>;
      mutableSource.domElement = external.videoElement;
      mutableSource.ready = true;
    }

    renderer.setSize?.(width, height, false);

    if (!external.renderer && renderer.domElement && renderer.domElement.parentElement !== container) {
      container.append(renderer.domElement);
    }

    const root: NuxtArArJsInstance = {
      source,
      context,
      renderer,
      scene,
      camera,
      ownsRenderer: !external.renderer,
      ownsSource: !props.source,
      ownsContext: !props.context,
      borrowsVideoElement: Boolean(external.videoElement),
      contextInitialized: false,
      sourceInitialized: Boolean(external.videoElement),
      container,
      async createGroup() {
        const loadedThree = await loadThree();
        return new loadedThree.Group() as NuxtArObject3DLike;
      },
      createMarkerControls(markerRoot, options) {
        return new namespace.ArMarkerControls(
          context as unknown as ConstructorParameters<NuxtArArJsModule["ArMarkerControls"]>[0],
          markerRoot as unknown as ConstructorParameters<NuxtArArJsModule["ArMarkerControls"]>[1],
          options as ConstructorParameters<NuxtArArJsModule["ArMarkerControls"]>[2],
        ) as unknown as NuxtArArJsMarkerControls;
      },
      registerFrameCallback(callback) {
        frameCallbacks.add(callback);
        return () => frameCallbacks.delete(callback);
      },
    };

    return root;
  },
  async configure(instance, context) {
    await props.configure?.(instance, context);
  },
  async start(instance) {
    if (!instance.sourceInitialized) {
      await initializeSource(instance.source);
      instance.sourceInitialized = true;
    }

    if (!instance.contextInitialized) {
      await initializeContext(instance.context);
      instance.contextInitialized = true;
    }

    adapter.resize();
  },
  async stop(instance) {
    if (!instance.ownsSource || instance.borrowsVideoElement) {
      return;
    }

    const video = instance.source.domElement instanceof HTMLVideoElement ?
      instance.source.domElement :
      null;

    await instance.source.stop?.();
    stopVideoStream(video);
    instance.source.dispose?.();
    video?.remove();
    instance.sourceInitialized = false;
  },
  disposeInstance(instance) {
    if (instance.ownsContext) {
      instance.context.arController?.dispose?.();
    }

    if (instance.ownsRenderer) {
      instance.renderer.dispose?.();
      removeOwnedElement(instance.renderer.domElement, instance.container);
    }

    frameCallbacks.clear();
  },
  resize(instance) {
    const { width, height } = readContainerSize(instance.container);

    instance.source.onResizeElement?.();
    instance.renderer.setSize?.(width, height, false);

    if (instance.renderer.domElement) {
      instance.source.copyElementSizeTo?.(instance.renderer.domElement);
    }

    const controllerCanvas = instance.context.arController?.canvas;

    if (controllerCanvas) {
      instance.source.copyElementSizeTo?.(controllerCanvas);
    }

    instance.camera.aspect = width / height;
    instance.camera.updateProjectionMatrix?.();

    // ARToolkit's calibrated camera projection must be the final matrix write.
    // A regular PerspectiveCamera resize would otherwise replace it and make
    // marker/NFT content drift away from the tracked image.
    const calibratedProjection = instance.context.getProjectionMatrix?.();

    if (calibratedProjection !== undefined) {
      instance.camera.projectionMatrix?.copy?.(calibratedProjection);
    }
  },
  update(instance, delta) {
    const sourceElement = instance.source.domElement;

    if (sourceElement && instance.source.ready !== false) {
      instance.context.update?.(sourceElement);
    }

    for (const callback of frameCallbacks) {
      callback(delta);
    }

    if (!doesTresOwnRender(tresContext, instance.renderer, instance.scene, instance.camera)) {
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

provide(nuxtArArJsContextKey, { adapter });

const slotProps = computed(() => ({
  ...adapter,
  currentState: adapter.state.value,
  currentInstance: adapter.instance.value,
  currentNamespace: adapter.namespace.value,
  source: adapter.instance.value?.source ?? null,
  context: adapter.instance.value?.context ?? null,
  renderer: adapter.instance.value?.renderer ?? null,
  scene: adapter.instance.value?.scene ?? null,
  camera: adapter.instance.value?.camera ?? null,
  upstreamNamespace: adapter.namespace.value?.namespace ?? null,
  THREEx: adapter.namespace.value?.THREEx ?? null,
  ARjs: adapter.namespace.value?.ARjs ?? null,
}));

/** Resizes only the adapter-owned viewport; external renderers remain developer-controlled. */
function onWindowResize(): void {
  if (!externalContext().renderer) {
    adapter.resize();
  }
}

onMounted(() => window.addEventListener("resize", onWindowResize, { passive: true }));
onBeforeUnmount(() => window.removeEventListener("resize", onWindowResize));

watch(
  () => {
    const external = externalContext();
    return [
      props.sourceOptions,
      props.contextOptions,
      props.rendererOptions,
      external.container,
      external.videoElement,
      props.source,
      props.context,
      external.renderer,
      external.scene,
      external.camera,
    ] as const;
  },
  () => adapter.markNeedsRestart(),
);

const upstreamNamespace = computed(() => adapter.namespace.value?.namespace ?? null);
const threeNamespace = computed(() => adapter.namespace.value?.THREEx ?? null);
const arJsNamespace = computed(() => adapter.namespace.value?.ARjs ?? null);
const rawSource = computed(() => adapter.instance.value?.source ?? null);
const rawTrackingContext = computed(() => adapter.instance.value?.context ?? null);
const rawRenderer = computed(() => adapter.instance.value?.renderer ?? null);
const rawScene = computed(() => adapter.instance.value?.scene ?? null);
const rawCamera = computed(() => adapter.instance.value?.camera ?? null);

defineExpose({
  ...adapter,
  ARjs: arJsNamespace,
  THREEx: threeNamespace,
  camera: rawCamera,
  context: rawTrackingContext,
  renderer: rawRenderer,
  scene: rawScene,
  source: rawSource,
  upstreamNamespace,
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
