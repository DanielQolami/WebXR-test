<script setup lang="ts">
import {
  computed,
  provide,
  shallowRef,
  watch,
} from "vue";
import type { NuxtArMindArModule } from "../../loaders/mindAr";
import { nuxtArMindArFaceContextKey } from "./adapterContracts";
import type {
  NuxtArCameraLike,
  NuxtArMindArFaceOptions,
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
  options?: NuxtArMindArFaceOptions;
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
  uiLoading?: boolean | string;
  uiScanning?: boolean | string;
  uiError?: boolean | string;
  filterMinCF?: number;
  filterBeta?: number;
  userDeviceId?: string | null;
  environmentDeviceId?: string | null;
  disableFaceMirror?: boolean;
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
  uiLoading: undefined,
  uiScanning: undefined,
  uiError: undefined,
  filterMinCF: undefined,
  filterBeta: undefined,
  userDeviceId: undefined,
  environmentDeviceId: undefined,
  disableFaceMirror: undefined,
});
const emit = defineEmits<Emits>();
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

/** Applies documented convenience props after the future-compatible options bag. */
function createOptions(): NuxtArMindArFaceOptions {
  const options: NuxtArMindArFaceOptions = { ...props.options };
  const convenience: Readonly<Record<string, unknown>> = {
    uiLoading: normalizeUiOption(props.uiLoading),
    uiScanning: normalizeUiOption(props.uiScanning),
    uiError: normalizeUiOption(props.uiError),
    filterMinCF: props.filterMinCF,
    filterBeta: props.filterBeta,
    userDeviceId: props.userDeviceId,
    environmentDeviceId: props.environmentDeviceId,
    disableFaceMirror: props.disableFaceMirror,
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
  mode: "face",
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

provide(nuxtArMindArFaceContextKey, {
  adapter,
  registerTrackingCallback: adapter.registerTrackingCallback,
});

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
  faceMeshes: adapter.instance.value?.faceMeshes ?? null,
  registerTrackingCallback: adapter.registerTrackingCallback,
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
      props.uiLoading,
      props.uiScanning,
      props.uiError,
      props.filterMinCF,
      props.filterBeta,
      props.userDeviceId,
      props.environmentDeviceId,
      props.disableFaceMirror,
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
const faceMeshes = computed(() => adapter.instance.value?.faceMeshes ?? null);

defineExpose({
  ...adapter,
  anchors,
  camera: rawCamera,
  controller,
  cssRenderer,
  cssScene,
  faceMeshes,
  renderer: rawRenderer,
  registerTrackingCallback: adapter.registerTrackingCallback,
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
