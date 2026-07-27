<script setup lang="ts">
import {
  computed,
  provide,
  shallowRef,
  watch,
} from "vue";
import type { NuxtArMindArModule } from "../../loaders/mindAr";
import {
  nuxtArMindArImageContextKey,
} from "./adapterContracts";
import type {
  NuxtArCameraLike,
  NuxtArMindArImageOptions,
  NuxtArMindArInstance,
  NuxtArObject3DLike,
  NuxtArRawAdapterSlotProps,
  NuxtArRawConfigure,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
  NuxtArRendererLike,
  NuxtArRenderLoopMode,
} from "./adapterContracts";
import { dispatchRawListeners } from "./rawUtilities";
import {
  doesTresOwnRender,
  resolveNuxtArThreeContext,
  useNuxtArTresFrameLoop,
  useOptionalNuxtArTresContext,
} from "./tresIntegration";
import { useNuxtArMindArAdapter } from "./useMindArAdapter";

defineOptions({ inheritAttrs: false });

interface Props {
  options?: NuxtArMindArImageOptions;
  listeners?: NuxtArRawEventListeners;
  configure?: NuxtArRawConfigure<
    NuxtArMindArInstance,
    NuxtArMindArModule<NuxtArMindArInstance>
  >;
  autoStart?: boolean;
  renderLoop?: NuxtArRenderLoopMode;
  container?: HTMLElement | null;
  videoElement?: HTMLVideoElement | null;
  renderer?: NuxtArRendererLike | null;
  scene?: NuxtArObject3DLike | null;
  camera?: NuxtArCameraLike | null;
  imageTargetSrc?: string;
  maxTrack?: number;
  uiLoading?: boolean | string;
  uiScanning?: boolean | string;
  uiError?: boolean | string;
  filterMinCF?: number;
  filterBeta?: number;
  warmupTolerance?: number;
  missTolerance?: number;
  userDeviceId?: string | null;
  environmentDeviceId?: string | null;
}

interface Emits {
  "ready": [instance: NuxtArMindArInstance];
  "start": [instance: NuxtArMindArInstance];
  "stop": [instance: NuxtArMindArInstance];
  "disposed": [];
  "error": [error: Error];
  "restart-required": [instance: NuxtArMindArInstance | null];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  options: () => ({}),
  listeners: () => ({}),
  autoStart: false,
  renderLoop: "auto",
  container: null,
  videoElement: null,
  renderer: null,
  scene: null,
  camera: null,
  imageTargetSrc: undefined,
  maxTrack: undefined,
  uiLoading: undefined,
  uiScanning: undefined,
  uiError: undefined,
  filterMinCF: undefined,
  filterBeta: undefined,
  warmupTolerance: undefined,
  missTolerance: undefined,
  userDeviceId: undefined,
  environmentDeviceId: undefined,
});
const emit = defineEmits<Emits>();

/** Provides a default container while allowing a completely renderless external one. */
const ownedContainer = shallowRef<HTMLElement | null>(null);
const tresContext = useOptionalNuxtArTresContext();
const hasInjectedTresContext = Boolean(tresContext);

/** Explicit component props override objects inherited from TresCanvas. */
function externalContext() {
  return resolveNuxtArThreeContext(tresContext, {
    container: props.container ?? ownedContainer.value,
    videoElement: props.videoElement,
    renderer: props.renderer,
    scene: props.scene,
    camera: props.camera,
  });
}

/** Maps ergonomic booleans to MindAR's documented yes/no UI option values. */
function normalizeUiOption(value: boolean | string | undefined): string | undefined {
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }

  return value;
}

/** Applies documented convenience props after the open options bag. */
function createOptions(): NuxtArMindArImageOptions {
  const options: NuxtArMindArImageOptions = { ...props.options };
  const convenience: Readonly<Record<string, unknown>> = {
    imageTargetSrc: props.imageTargetSrc,
    maxTrack: props.maxTrack,
    uiLoading: normalizeUiOption(props.uiLoading),
    uiScanning: normalizeUiOption(props.uiScanning),
    uiError: normalizeUiOption(props.uiError),
    filterMinCF: props.filterMinCF,
    filterBeta: props.filterBeta,
    warmupTolerance: props.warmupTolerance,
    missTolerance: props.missTolerance,
    userDeviceId: props.userDeviceId,
    environmentDeviceId: props.environmentDeviceId,
  };

  for (const [name, value] of Object.entries(convenience)) {
    if (value !== undefined) {
      options[name] = value;
    }
  }

  return options;
}

/** Emits typed lifecycle events and always preserves the original raw payload. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "ready": {
      emit("ready", payload as NuxtArMindArInstance);
      break;
    }
    case "start": {
      emit("start", payload as NuxtArMindArInstance);
      break;
    }
    case "stop": {
      emit("stop", payload as NuxtArMindArInstance);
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
      emit("restart-required", payload as NuxtArMindArInstance | null);
      break;
    }
  }
}

const adapter = useNuxtArMindArAdapter({
  mode: "image",
  autoStart: () => props.autoStart,
  renderLoop: () => props.renderLoop,
  options: createOptions,
  externalContext,
  isTresRenderOwner(instance) {
    return doesTresOwnRender(tresContext, instance.renderer, instance.scene, instance.camera);
  },
  configure: () => props.configure,
  onEvent: forwardEvent,
});

useNuxtArTresFrameLoop(
  tresContext,
  () => props.renderLoop,
  () => adapter.state.value.status === "running",
  adapter.update,
);

provide(nuxtArMindArImageContextKey, { adapter });

/** Slot values include refs for watchers and snapshots for direct template rendering. */
const slotProps = computed<NuxtArRawAdapterSlotProps<
  NuxtArMindArInstance,
  NuxtArMindArModule<NuxtArMindArInstance>
>>(() => ({
  ...adapter,
  currentState: adapter.state.value,
  currentInstance: adapter.instance.value,
  currentNamespace: adapter.namespace.value,
  upstreamNamespace: adapter.namespace.value?.namespace ?? null,
  controller: adapter.instance.value?.controller ?? null,
  renderer: adapter.instance.value?.renderer ?? null,
  cssRenderer: adapter.instance.value?.cssRenderer ?? null,
  scene: adapter.instance.value?.scene ?? null,
  cssScene: adapter.instance.value?.cssScene ?? null,
  camera: adapter.instance.value?.camera ?? null,
  video: adapter.instance.value?.video ?? null,
  anchors: adapter.instance.value?.anchors ?? null,
  switchCamera: adapter.switchCamera,
}));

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
      props.imageTargetSrc,
      props.maxTrack,
      props.uiLoading,
      props.uiScanning,
      props.uiError,
      props.filterMinCF,
      props.filterBeta,
      props.warmupTolerance,
      props.missTolerance,
      props.userDeviceId,
      props.environmentDeviceId,
    ] as const;
  },
  () => adapter.markNeedsRestart(),
);

const upstreamNamespace = computed(() => adapter.namespace.value?.namespace ?? null);
const controller = computed(() => adapter.instance.value?.controller ?? null);
const rawRenderer = computed(() => adapter.instance.value?.renderer ?? null);
const cssRenderer = computed(() => adapter.instance.value?.cssRenderer ?? null);
const rawScene = computed(() => adapter.instance.value?.scene ?? null);
const cssScene = computed(() => adapter.instance.value?.cssScene ?? null);
const rawCamera = computed(() => adapter.instance.value?.camera ?? null);
const video = computed(() => adapter.instance.value?.video ?? null);
const anchors = computed(() => adapter.instance.value?.anchors ?? null);

defineExpose({
  ...adapter,
  anchors,
  camera: rawCamera,
  controller,
  cssRenderer,
  cssScene,
  renderer: rawRenderer,
  scene: rawScene,
  switchCamera: adapter.switchCamera,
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
