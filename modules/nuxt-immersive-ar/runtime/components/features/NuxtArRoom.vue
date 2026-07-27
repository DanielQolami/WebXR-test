<script setup lang="ts">
import { useRuntimeConfig } from "#imports";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  readonly,
  resolveComponent,
  shallowRef,
  watch,
} from "vue";
import {
  acquireNuxtArResourceLease,
  hasNuxtArModelDimensions,
  releaseNuxtArResourceLease,
  resolveNuxtArModelScale,
} from "../../core";
import type { NuxtArPointerGestureOptions } from "../../composables/useNuxtArGestures";
import type {
  NuxtArCapabilityCheckOptions,
  NuxtArCapabilityResult,
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
} from "../../types/capabilities";
import type {
  NuxtArFeatureController,
  NuxtArFeatureState,
} from "../../types/controller";
import type {
  NuxtArModel,
  NuxtArModelLoadingPhase,
  NuxtArModelLoadingSlotProps,
  NuxtArOrbitControlsOptions,
} from "../../types/model";
import type {
  ArModelSlotProps,
  ArModelState,
  ArSessionState,
} from "../../webxr/roomTypes";
import {
  createArContext,
  provideArContext,
} from "../../webxr/roomController";
import {
  DEFAULT_MODEL_HEIGHT_METRES,
  normalizeModelHeight,
} from "../../webxr/placementMath";
import NuxtArGestureSurface from "../NuxtArGestureSurface.vue";
import NuxtArLoadingIndicator from "../internal/NuxtArLoadingIndicator.vue";
import NuxtArRoomScene from "../room/internal/NuxtArRoomScene.vue";
import NuxtArDevelopmentEngineBadge from "./internal/NuxtArDevelopmentEngineBadge.vue";

interface NuxtArRoomLabels {
  launch: string;
  fallback: string;
  retry: string;
  reposition: string;
  exit: string;
  rotateLeft: string;
  rotateRight: string;
  zoomIn: string;
  zoomOut: string;
  recenter: string;
  resetScale: string;
  loadingPreview: string;
  loadingImmersive: string;
  preparingArModel: string;
}

interface NuxtArRoomProps {
  model: NuxtArModel;
  orbitControls?: boolean | NuxtArOrbitControlsOptions;
  gestures?: NuxtArPointerGestureOptions;
  /** Keeps user yaw mutable after placement when true. */
  allowRotationAfterPlacement?: boolean;
  /** Keeps user scale mutable after placement when true. */
  allowScaleAfterPlacement?: boolean;
  /** Keeps user plane translation mutable after placement when true. */
  allowTranslationAfterPlacement?: boolean;
  engineOrder?: readonly NuxtArEngineId[];
  engineBindings?: Partial<Record<NuxtArEngineId, Readonly<Record<string, unknown>>>>;
  autoCheck?: boolean;
  selectionMode?: "fallback" | "manual";
  disabled?: boolean;
  ui?: boolean;
  /** Overrides descriptor loading when the model slot owns async loading. */
  modelLoading?: boolean;
  labels?: Partial<NuxtArRoomLabels>;
}

interface NuxtArRoomEmits {
  "capabilities": [snapshot: NuxtArCapabilitySnapshot];
  "state-change": [state: NuxtArFeatureState];
  "engine-change": [engine: NuxtArEngineId | null];
  "launched": [engine: NuxtArEngineId, adapter: unknown];
  "stopped": [engine: NuxtArEngineId | null];
  "fallback-ready": [
    failedEngine: NuxtArEngineId,
    fallbackEngine: NuxtArEngineId,
    error: unknown,
  ];
  "error": [error: Error];
  "preview-transform-change": [transformed: boolean];
}

interface StatusContent {
  title: string;
  body: string;
}

type ModelViewerArStatus = "failed" |
  "not-presenting" |
  "object-placed" |
  "session-started";

/** Separates platform AR selection from the model asset's loading lifecycle. */
type ModelViewerCapabilityPhase = "idle" |
  "checking" |
  "available" |
  "unavailable";

type ModelViewerArStatusEvent = CustomEvent<{
  readonly status: ModelViewerArStatus;
}>;

type ModelViewerProgressEvent = CustomEvent<{
  readonly totalProgress?: number;
  readonly reason?: string;
}>;

interface NuxtArModelViewerPublicInstance {
  whenReady(): Promise<NuxtArModelViewerElementLike>;
}

/** Minimal optional-engine surface used by Room without importing model-viewer types. */
interface NuxtArModelViewerElementLike extends HTMLElement {
  readonly canActivateAR: boolean;
  readonly loaded?: boolean;
  scale: string;
  readonly updateComplete?: Promise<unknown>;
  activateAR(): Promise<void>;
  getDimensions(): { x: number; y: number; z: number };
  updateFraming?(): void;
}

interface NuxtArRoomScenePublicInstance {
  recenter(): void;
  recomputeBounds(): void;
  rotatePreviewBy(radians: number): void;
  zoomPreviewBy(factor: number): void;
}

interface RuntimeArConfig {
  engines: {
    webxr: { enabled: boolean };
    modelViewer: { enabled: boolean };
  };
}

const props = withDefaults(defineProps<NuxtArRoomProps>(), {
  orbitControls: true,
  gestures: () => ({}),
  allowRotationAfterPlacement: false,
  allowScaleAfterPlacement: false,
  allowTranslationAfterPlacement: false,
  engineOrder: () => ["webxr", "model-viewer", "inline"],
  engineBindings: () => ({}),
  autoCheck: true,
  selectionMode: "fallback",
  disabled: false,
  ui: true,
  modelLoading: undefined,
  labels: () => ({}),
});
const emit = defineEmits<NuxtArRoomEmits>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const webXrModuleEnabled = runtimeConfig.engines.webxr.enabled;
const modelViewerModuleEnabled = runtimeConfig.engines.modelViewer.enabled;
const modelViewerComponent = modelViewerModuleEnabled ?
    resolveComponent("LazyNuxtArModelViewer") :
  null;

const slots = defineSlots<{
  default?: (props: {
    controller: NuxtArFeatureController;
    state: NuxtArFeatureState;
    capabilities: NuxtArCapabilitySnapshot;
    activeEngine: NuxtArEngineId | null;
    activeAdapter: unknown;
  }) => unknown;
  model?: (props: ArModelSlotProps) => unknown;
  status?: (props: {
    content: StatusContent;
    activeEngine: NuxtArEngineId | null;
  }) => unknown;
  actions?: (props: {
    launch: () => Promise<void>;
    launchFallback: () => Promise<void>;
    stop: () => Promise<void>;
    recenter: () => void;
    isPreviewTransformed: boolean;
  }) => unknown;
  loading?: (props: NuxtArModelLoadingSlotProps & {
    activeEngine: NuxtArEngineId | null;
  }) => unknown;
}>();

const context = createArContext();
provideArContext(context);

const { controller } = context;
const experienceRoot = shallowRef<HTMLElement | null>(null);
const overlayRoot = shallowRef<HTMLElement | null>(null);
const sceneRef = shallowRef<NuxtArRoomScenePublicInstance | null>(null);
const gestureSurfaceRef = shallowRef<{
  reset(): void;
  resetScale(): void;
} | null>(null);
const modelViewerRef = shallowRef<NuxtArModelViewerPublicInstance | null>(null);
const modelViewerElement = shallowRef<NuxtArModelViewerElementLike | null>(null);
const modelViewerRegistered = shallowRef(false);
const modelViewerAssetReady = shallowRef(false);
const modelViewerCapabilityPhase = shallowRef<ModelViewerCapabilityPhase>(
  modelViewerModuleEnabled &&
  props.engineOrder.includes("model-viewer") &&
  props.autoCheck ?
    "checking" :
    "idle",
);
const modelViewerActivationInFlight = shallowRef(false);
const modelViewerMayBePresenting = shallowRef(false);
const modelViewerError = shallowRef<Error | null>(null);
const modelViewerProgress = shallowRef<number | null>(null);
const modelViewerProgressReason = shallowRef<string | null>(null);
const modelViewerResolvedScale = shallowRef("1 1 1");
const automaticTresModelLoading = shallowRef(
  !slots.model && Boolean(props.model.src),
);
const failedLaunchEngine = shallowRef<NuxtArEngineId | null>(null);
const failedLaunchError = shallowRef<Error | null>(null);
const activeEngine = shallowRef<NuxtArEngineId | null>("inline");
const activeAdapter = shallowRef<unknown>(null);
const featureState = shallowRef<NuxtArFeatureState>({ status: "checking" });
const capabilities = shallowRef<NuxtArCapabilitySnapshot>({
  engines: Object.freeze({}),
  checkedAt: null,
  checking: true,
  revision: 0,
});
const previewVisible = shallowRef(true);
const isPreviewTransformed = shallowRef(false);
const readonlyPreviewTransformed = readonly(isPreviewTransformed);
const webXrCapabilityKnown = shallowRef(props.autoCheck);

/** Gives the model-viewer fallback the same exclusive lease as native WebXR. */
const modelViewerLeaseOwner = Symbol("NuxtArRoom model-viewer");

let visibilityObserver: IntersectionObserver | null = null;
let capabilityRevision = 0;
let modelViewerLeaseHeld = false;
let modelViewerPageWasHidden = false;
let modelViewerPreparationRevision = 0;
let modelViewerCapabilityRevision = 0;
let modelViewerLaunchRevision = 0;
let modelViewerLaunchTerminalError: Error | null = null;
let modelViewerCapabilityTimer: ReturnType<typeof setTimeout> | null = null;
let modelViewerSizingRevision = 0;

const labels = computed<NuxtArRoomLabels>(() => ({
  launch: props.labels.launch ?? "View in your space",
  fallback: props.labels.fallback ?? "Continue with AR fallback",
  retry: props.labels.retry ?? "Check again",
  reposition: props.labels.reposition ?? "Reposition",
  exit: props.labels.exit ?? "Exit AR",
  rotateLeft: props.labels.rotateLeft ?? "Rotate preview left",
  rotateRight: props.labels.rotateRight ?? "Rotate preview right",
  zoomIn: props.labels.zoomIn ?? "Zoom preview in",
  zoomOut: props.labels.zoomOut ?? "Zoom preview out",
  recenter: props.labels.recenter ?? "Recenter preview",
  resetScale: props.labels.resetScale ?? "Reset size",
  loadingPreview: props.labels.loadingPreview ?? "Loading 3D preview…",
  loadingImmersive: props.labels.loadingImmersive ?? "Loading model in AR…",
  preparingArModel: props.labels.preparingArModel ?? "Preparing AR model…",
}));
const hasCustomModel = computed(() => Boolean(slots.model));
const webXrEnabled = computed(() =>
  webXrModuleEnabled && props.engineOrder.includes("webxr"),
);
const modelViewerEnabled = computed(() =>
  modelViewerModuleEnabled && props.engineOrder.includes("model-viewer"),
);
const immersiveEngineIds = computed<NuxtArEngineId[]>(() => {
  const engines: NuxtArEngineId[] = [];

  if (webXrEnabled.value) {
    engines.push("webxr");
  }

  if (modelViewerEnabled.value) {
    engines.push("model-viewer");
  }

  return engines;
});
const allImmersiveEnginesUnavailable = computed(() =>
  immersiveEngineIds.value.length > 0 &&
  immersiveEngineIds.value.every((engine) => {
    const status = capabilities.value.engines[engine]?.status;
    return status === "unavailable" || status === "misconfigured";
  }),
);
const hasAvailableImmersiveEngine = computed(() =>
  immersiveEngineIds.value.some(
    engine => capabilities.value.engines[engine]?.status === "available",
  ),
);
const capabilityCheckInFlight = computed(() =>
  props.autoCheck &&
  (
    controller.state.value.phase === "checking" ||
    modelViewerCapabilityPhase.value === "checking"
  ),
);
const canRetryCapabilityCheck = computed(() =>
  webXrEnabled.value &&
  controller.state.value.phase === "error" &&
  controller.state.value.recovery === "check-support",
);
const fallbackEngine = computed(() =>
  findRoomEngineAfter(failedLaunchEngine.value ?? "webxr"),
);
const fallbackReady = computed(() =>
  fallbackEngine.value !== null &&
  isRoomEngineReady(fallbackEngine.value) &&
  (
    controller.state.value.phase === "unsupported" ||
    failedLaunchEngine.value !== null ||
    !webXrEnabled.value
  ),
);
const selectedLaunchEngine = computed(() =>
  failedLaunchEngine.value ?
    fallbackEngine.value :
      findRoomEngineAfter(null),
);
const canLaunchPreferred = computed(() => {
  if (props.disabled) {
    return false;
  }

  const engine = selectedLaunchEngine.value;
  if (engine === null || engine === "inline" || !isRoomEngineReady(engine)) {
    return false;
  }

  return !props.autoCheck ||
    capabilities.value.engines[engine]?.status === "available";
});
const modelViewerBindings = computed(() =>
  props.engineBindings["model-viewer"] ?? {},
);
const modelViewerBaseScale = computed(() =>
  normalizeModelViewerScale(modelViewerBindings.value.scale),
);
const modelViewerArScale = computed(() => {
  const binding = modelViewerBindings.value.arScale ??
    modelViewerBindings.value["ar-scale"];
  return typeof binding === "string" && binding.length > 0 ?
    binding :
    undefined;
});
const webXrBindings = computed(() =>
  props.engineBindings.webxr ?? {},
);
const previewRenderMode = computed(() =>
  previewVisible.value || controller.isSessionActive.value ? "always" : "manual",
);
const tresModelLoading = computed(() =>
  props.modelLoading ??
  (!hasCustomModel.value && automaticTresModelLoading.value),
);
const modelViewerNeeded = computed(() =>
  modelViewerEnabled.value &&
  (
    activeEngine.value === "model-viewer" ||
    !webXrEnabled.value ||
    controller.state.value.phase === "unsupported" ||
    failedLaunchEngine.value === "webxr"
  ),
);
const modelViewerLoading = computed(() =>
  modelViewerNeeded.value &&
  modelViewerCapabilityPhase.value === "available" &&
  !modelViewerError.value &&
  !modelViewerAssetReady.value,
);
const isModelLoading = computed(() =>
  tresModelLoading.value ||
  modelViewerLoading.value ||
  modelViewerActivationInFlight.value,
);
const modelLoadingPhase = computed<NuxtArModelLoadingPhase>(() => {
  if (modelViewerActivationInFlight.value || modelViewerLoading.value) {
    return "model-viewer";
  }

  return controller.isSessionActive.value ? "immersive" : "preview";
});
const modelLoadingLabel = computed(() => {
  switch (modelLoadingPhase.value) {
    case "model-viewer": {
      return labels.value.preparingArModel;
    }
    case "immersive": {
      return labels.value.loadingImmersive;
    }
    case "preview": {
      return labels.value.loadingPreview;
    }
  }

  return labels.value.loadingPreview;
});
const loadingSlotProps = computed<NuxtArModelLoadingSlotProps>(() => ({
  phase: modelLoadingPhase.value,
  label: modelLoadingLabel.value,
  progress: modelLoadingPhase.value === "model-viewer" ?
    modelViewerProgress.value :
    null,
}));
const previewOrbitEnabled = computed(() =>
  props.orbitControls !== false &&
  !controller.isSessionActive.value &&
  !isModelLoading.value,
);
const placedTransformsLocked = computed(() =>
  controller.placed.value &&
  !props.allowRotationAfterPlacement &&
  !props.allowScaleAfterPlacement &&
  !props.allowTranslationAfterPlacement,
);
const gestureSurfaceDisabled = computed(() =>
  props.disabled || isModelLoading.value || placedTransformsLocked.value,
);
const canResetScale = computed(() =>
  controller.isSessionActive.value &&
  controller.scaleModified.value &&
  (!controller.placed.value || props.allowScaleAfterPlacement),
);
const statusContent = computed<StatusContent>(() => {
  if (controller.modelState.value.status === "error") {
    return getStatusContent(controller.state.value, controller.modelState.value);
  }

  if (allImmersiveEnginesUnavailable.value) {
    return {
      title: "AR is not available on this device",
      body: "Open this page in Chrome on a supported Android phone, or Safari on a supported iPhone, to experience it in AR.",
    };
  }

  if (failedLaunchEngine.value && failedLaunchError.value) {
    const hasImmersiveFallback = fallbackEngine.value !== null &&
      fallbackEngine.value !== "inline" &&
      fallbackReady.value;

    return {
      title: "AR could not start",
      body: hasImmersiveFallback ?
        `${failedLaunchError.value.message} Choose the fallback action to continue.` :
        failedLaunchError.value.message,
    };
  }

  if (isModelLoading.value) {
    return {
      title: modelLoadingLabel.value.replace(/…$/u, ""),
      body: modelLoadingPhase.value === "model-viewer" ?
        "The iPhone-compatible AR asset is being prepared before View in your space is enabled." :
        "The model is downloading and its real-world dimensions are being normalized.",
    };
  }

  if (activeEngine.value === "model-viewer") {
    return {
      title: "AR viewer active",
      body: "Placement and gestures are controlled by the device's native AR viewer.",
    };
  }

  if (capabilityCheckInFlight.value && !hasAvailableImmersiveEngine.value) {
    return {
      title: "Checking AR support",
      body: "The browser is checking for an available augmented-reality mode.",
    };
  }

  if (
    controller.state.value.phase === "unsupported" &&
    isRoomEngineReady("model-viewer")
  ) {
    return {
      title: "AR is available on this device",
      body: "View in your space will use the device's model-viewer AR mode because native WebXR is unavailable.",
    };
  }

  return getStatusContent(controller.state.value, controller.modelState.value);
});
const statusIsError = computed(() =>
  allImmersiveEnginesUnavailable.value ||
  failedLaunchEngine.value !== null ||
  (
    activeEngine.value !== "model-viewer" &&
    controller.phase.value === "error"
  ) ||
  (
    activeEngine.value !== "model-viewer" &&
    controller.phase.value === "unsupported" &&
    modelViewerCapabilityPhase.value !== "checking" &&
    modelViewerCapabilityPhase.value !== "available" &&
    !isRoomEngineReady("model-viewer")
  ),
);
const gestureAriaLabel = computed(() => {
  if (controller.placed.value) {
    return getPlacedTransformGuidance();
  }

  const twoPointerAction = props.gestures.twoPointerPan === "rotate" ?
    "slide two pointers to rotate" :
    "use two pointers to move";

  return `Drag to rotate, pinch to scale, ${twoPointerAction}, or tap to place`;
});

/** Joins short interaction phrases without introducing a formatting dependency. */
function joinInteractionPhrases(phrases: readonly string[]): string {
  if (phrases.length <= 1) {
    return phrases[0] ?? "";
  }

  if (phrases.length === 2) {
    return `${phrases[0]} and ${phrases[1]}`;
  }

  return `${phrases.slice(0, -1).join(", ")}, and ${phrases.at(-1)}`;
}

/** Describes the exact transform policy used by pointer and keyboard commands. */
function getPlacedTransformGuidance(): string {
  const interactions: string[] = [];

  if (props.allowRotationAfterPlacement) {
    interactions.push("drag to rotate");
  }

  if (props.allowScaleAfterPlacement) {
    interactions.push("pinch to resize");
  }

  if (props.allowTranslationAfterPlacement) {
    interactions.push("use two pointers to move");
  }

  if (interactions.length === 0) {
    return "Object transforms are locked after placement. Use Reposition to choose another surface and adjust the model again.";
  }

  return `After placement, ${joinInteractionPhrases(interactions)}. Use Reposition to choose another surface.`;
}

/** Keeps the inline/model-viewer path ready without mounting native WebXR. */
watch(
  webXrEnabled,
  (enabled) => {
    if (enabled) {
      return;
    }

    if (controller.isSessionActive.value) {
      void endAr();
      return;
    }

    context.runtime.setState({ phase: "ready" });
  },
  { immediate: true },
);

watch(
  () => [
    props.model.realWorldWidth,
    props.model.realWorldHeight,
    props.model.realWorldDepth,
  ] as const,
  (dimensions) => {
    if (!import.meta.dev) {
      return;
    }

    const dimensionNames = ["realWorldWidth", "realWorldHeight", "realWorldDepth"];

    dimensions.forEach((dimension, index) => {
      if (
        dimension !== undefined &&
        (
          typeof dimension !== "number" ||
          !Number.isFinite(dimension) ||
          dimension <= 0
        )
      ) {
        console.warn(
          `[NuxtArRoom] model.${dimensionNames[index]} must be a finite positive metre value. Invalid values are ignored.`,
        );
      }
    });

    if (
      props.model.realWorldHeight !== undefined &&
      normalizeModelHeight(props.model.realWorldHeight) !== props.model.realWorldHeight
    ) {
      console.warn(
        `[NuxtArRoom] An invalid height uses ${DEFAULT_MODEL_HEIGHT_METRES} metres until loaded bounds provide the effective height.`,
      );
    }

    if (props.model.iosSrc && hasNuxtArModelDimensions(props.model)) {
      console.warn(
        "[NuxtArRoom] Quick Look uses model.iosSrc at its authored physical scale. Omit iosSrc to let model-viewer generate a dimension-normalized USDZ, or export the USDZ at the requested dimensions.",
      );
    }
  },
  { immediate: true },
);

watch(
  () => props.model.src,
  () => {
    ++modelViewerSizingRevision;
    modelViewerResolvedScale.value = modelViewerBaseScale.value;
    modelViewerAssetReady.value = false;
    modelViewerError.value = null;
    modelViewerProgress.value = null;
    modelViewerProgressReason.value = null;
    automaticTresModelLoading.value = !hasCustomModel.value && Boolean(props.model.src);

    if (failedLaunchEngine.value === "model-viewer") {
      clearLaunchFailure();
    }

    restartModelViewerCapabilityProbe();
  },
);

watch(
  () => [
    props.model.realWorldWidth,
    props.model.realWorldHeight,
    props.model.realWorldDepth,
  ] as const,
  () => {
    if (!hasCustomModel.value && props.model.src) {
      automaticTresModelLoading.value = true;
    }
  },
);

/** A USDZ change reruns AR-mode selection without invalidating the loaded GLB. */
watch(
  () => props.model.iosSrc,
  () => restartModelViewerCapabilityProbe(),
);

/** Reapplies model-viewer normalization when physical dimension inputs change. */
watch(
  () => [
    props.model.realWorldWidth,
    props.model.realWorldHeight,
    props.model.realWorldDepth,
    modelViewerBaseScale.value,
  ] as const,
  () => {
    modelViewerResolvedScale.value = modelViewerBaseScale.value;

    if (modelViewerAssetReady.value) {
      void applyModelViewerDimensions();
    }
  },
  { immediate: true },
);

watch([failedLaunchEngine, fallbackReady], ([failed, ready], [wasFailed, wasReady]) => {
  const nextEngine = fallbackEngine.value;

  if (failed && ready && nextEngine && (!wasFailed || !wasReady)) {
    emit(
      "fallback-ready",
      failed,
      nextEngine,
      failedLaunchError.value ?? new Error(`${failed} could not start.`),
    );
  }
});

/** Returns the first configured advisory-usable room engine after one position. */
function findRoomEngineAfter(
  afterEngine: NuxtArEngineId | null,
): NuxtArEngineId | null {
  const startIndex = afterEngine ?
    props.engineOrder.indexOf(afterEngine) + 1 :
    0;

  for (let index = Math.max(0, startIndex); index < props.engineOrder.length; index += 1) {
    const engine = props.engineOrder[index];

    if (!engine || !["webxr", "model-viewer", "inline"].includes(engine)) {
      continue;
    }

    if (engine === "webxr" && !webXrEnabled.value) {
      continue;
    }

    if (engine === "model-viewer" && !modelViewerEnabled.value) {
      continue;
    }

    const status = capabilities.value.engines[engine]?.status ?? "unknown";

    if (status !== "unavailable" && status !== "misconfigured") {
      return engine;
    }
  }

  return null;
}

/** Checks launch readiness without running a capability promise inside a gesture. */
function isRoomEngineReady(engine: NuxtArEngineId): boolean {
  switch (engine) {
    case "webxr": {
      return controller.canStart.value && failedLaunchEngine.value !== "webxr";
    }
    case "model-viewer": {
      return modelViewerRegistered.value &&
        modelViewerAssetReady.value &&
        modelViewerElement.value?.canActivateAR === true;
    }
    case "inline": {
      return true;
    }
    default: {
      return false;
    }
  }
}

watch(
  controller.state,
  (state) => {
    if (state.phase === "error" && state.recovery === "start-ar") {
      setLaunchFailure("webxr", new Error(state.message));
    }

    publishCapabilities(state);
    synchronizeFeatureState(state);
  },
  { immediate: true },
);

watch(
  [
    modelViewerRegistered,
    modelViewerAssetReady,
    modelViewerError,
  ],
  () => {
    publishCapabilities(controller.state.value);
    synchronizeFeatureState(controller.state.value);
  },
);

/** Reactively prepares lazy model-viewer when engine configuration mounts it. */
watch(
  modelViewerRef,
  (adapter) => {
    const revision = ++modelViewerPreparationRevision;
    ++modelViewerCapabilityRevision;
    clearModelViewerCapabilityTimer();
    modelViewerElement.value = null;
    modelViewerRegistered.value = false;
    modelViewerAssetReady.value = false;
    modelViewerCapabilityPhase.value = adapter && props.autoCheck ?
      "checking" :
      "idle";

    if (!adapter) {
      publishCapabilities(controller.state.value);
      synchronizeFeatureState(controller.state.value);
      return;
    }

    void prepareModelViewer(adapter, revision);
  },
  { flush: "post" },
);

watch(
  () => props.disabled,
  (disabled) => {
    if (
      disabled &&
      (
        controller.isSessionActive.value ||
        activeEngine.value === "model-viewer"
      )
    ) {
      void endAr().catch(error => emit("error", normalizeError(error)));
    }
  },
);

watch(
  () => props.autoCheck,
  (autoCheck, previousAutoCheck) => {
    if (autoCheck && !previousAutoCheck) {
      restartModelViewerCapabilityProbe();
      void checkSupportAgain();
      return;
    }

    if (!autoCheck) {
      restartModelViewerCapabilityProbe();
    }
  },
);

function getUnsupportedTitle(
  state: Extract<ArSessionState, { phase: "unsupported" }>,
): string {
  switch (state.issue) {
    case "insecure-context": {
      return "HTTPS is required";
    }
    case "permissions-policy": {
      return "WebXR is blocked";
    }
    case "api-unavailable": {
      return "WebXR API is unavailable";
    }
    case "immersive-ar-unsupported": {
      return "Immersive AR is unavailable";
    }
  }
}

/** Publishes one immutable, permission-free capability snapshot for headless consumers. */
function publishCapabilities(state: ArSessionState): void {
  const webXrResult: NuxtArCapabilityResult = (() => {
    if (!webXrEnabled.value) {
      return {
        engine: "webxr",
        status: "misconfigured",
        reason: "engine-disabled",
      };
    }

    if (state.phase === "checking" || !webXrCapabilityKnown.value) {
      return {
        engine: "webxr",
        status: "unknown",
        reason: "support-unknown",
      };
    }

    if (state.phase === "unsupported") {
      return {
        engine: "webxr",
        status: "unavailable",
        reason: state.issue,
        message: state.message,
      };
    }

    if (state.phase === "error" && state.recovery === "check-support") {
      return {
        engine: "webxr",
        status: "unknown",
        reason: "probe-error",
        message: state.message,
      };
    }

    return {
      engine: "webxr",
      status: "available",
      reason: "available",
    };
  })();
  const modelViewerResult: NuxtArCapabilityResult = (() => {
    if (!modelViewerEnabled.value) {
      return {
        engine: "model-viewer",
        status: "misconfigured",
        reason: "engine-disabled",
      };
    }

    if (modelViewerError.value) {
      return {
        engine: "model-viewer",
        status: "unavailable",
        reason: "api-unavailable",
        error: modelViewerError.value,
      };
    }

    if (
      !modelViewerRegistered.value ||
      modelViewerCapabilityPhase.value === "idle" ||
      modelViewerCapabilityPhase.value === "checking"
    ) {
      return {
        engine: "model-viewer",
        status: "unknown",
        reason: "support-unknown",
      };
    }

    if (modelViewerCapabilityPhase.value === "unavailable") {
      return {
        engine: "model-viewer",
        status: "unavailable",
        reason: "unsupported-session",
        message: "model-viewer cannot activate an AR mode for this asset and device.",
      };
    }

    if (!modelViewerAssetReady.value) {
      return {
        engine: "model-viewer",
        status: "unknown",
        reason: "support-unknown",
        message: "model-viewer supports AR on this device and is preparing the asset.",
      };
    }

    return {
      engine: "model-viewer",
      status: "available",
      reason: "available",
    };
  })();
  const engines: Record<string, NuxtArCapabilityResult> = {
    "webxr": Object.freeze(webXrResult),
    "model-viewer": Object.freeze(modelViewerResult),
    "inline": Object.freeze({
      engine: "inline",
      status: "available",
      reason: "available",
    }),
  };

  for (const engine of props.engineOrder) {
    engines[engine] ??= Object.freeze({
      engine,
      status: "misconfigured",
      reason: "invalid-configuration",
    });
  }

  const checking = state.phase === "checking" ||
    modelViewerCapabilityPhase.value === "checking";

  capabilities.value = Object.freeze({
    engines: Object.freeze(engines),
    checkedAt: checking ? null : Date.now(),
    checking,
    revision: ++capabilityRevision,
  });
  emit("capabilities", capabilities.value);
}

/** Maps the specialized placement runtime onto the common feature state union. */
function synchronizeFeatureState(state: ArSessionState): void {
  const failedEngine = failedLaunchEngine.value;

  if (failedEngine) {
    const nextEngine = fallbackEngine.value;

    if (nextEngine && fallbackReady.value) {
      setFeatureState({
        status: "fallback-ready",
        failedEngine,
        fallbackEngine: nextEngine,
        error: failedLaunchError.value ?? new Error(`${failedEngine} could not start.`),
      });
    }
    else {
      setFeatureState({
        status: "error",
        code: `${failedEngine}-launch-failed`,
        error: failedLaunchError.value ?? new Error(`${failedEngine} could not start.`),
      });
    }

    return;
  }

  switch (state.phase) {
    case "checking": {
      setFeatureState({ status: "checking" });
      break;
    }
    case "ready": {
      setFeatureState({ status: "ready" });
      break;
    }
    case "starting": {
      setFeatureState({ status: "launching", engine: "webxr" });
      break;
    }
    case "scanning":
    case "previewing":
    case "placed": {
      setFeatureState({ status: "active", engine: "webxr" });
      break;
    }
    case "ending": {
      setFeatureState({ status: "stopping", engine: "webxr" });
      break;
    }
    case "unsupported": {
      if (fallbackReady.value) {
        setFeatureState({ status: "ready" });
      }
      else if (
        modelViewerEnabled.value &&
        (
          modelViewerCapabilityPhase.value === "checking" ||
          (
            modelViewerCapabilityPhase.value === "available" &&
            !modelViewerAssetReady.value
          )
        )
      ) {
        setFeatureState({ status: "checking" });
      }
      else {
        setFeatureState({
          status: "error",
          code: "no-engine-available",
          error: new Error(state.message),
        });
      }

      break;
    }
    case "error": {
      if (state.recovery === "start-ar" && fallbackReady.value) {
        setFeatureState({
          status: "fallback-ready",
          failedEngine: "webxr",
          fallbackEngine: fallbackEngine.value ?? "inline",
          error: new Error(state.message),
        });
      }
      else {
        setFeatureState({
          status: "error",
          code: state.issue,
          error: new Error(state.message),
        });
      }

      break;
    }
  }
}

/** Emits feature state only when the discriminant or payload meaningfully changes. */
function setFeatureState(state: NuxtArFeatureState): void {
  featureState.value = state;
  emit("state-change", state);
}

function getStatusContent(
  state: ArSessionState,
  modelState: ArModelState,
): StatusContent {
  if (modelState.status === "error") {
    return {
      title: "3D model failed to load",
      body: modelState.message,
    };
  }

  switch (state.phase) {
    case "checking": {
      return {
        title: "Checking AR support",
        body: "The browser is checking for an immersive-ar device.",
      };
    }
    case "unsupported": {
      return {
        title: getUnsupportedTitle(state),
        body: state.message,
      };
    }
    case "ready": {
      return {
        title: "Ready to enter AR",
        body:
          "Camera permission is requested only after you choose View in your space.",
      };
    }
    case "starting": {
      return {
        title: "Opening the camera",
        body: "Keep this tab visible while the XR session is created.",
      };
    }
    case "scanning": {
      return {
        title: "Move slowly over a table",
        body:
          "The model uses its configured screen position while you scan. The placement circle appears after a well-lit horizontal surface is detected.",
      };
    }
    case "previewing": {
      return {
        title: "Surface found",
        body: props.gestures.twoPointerPan === "rotate" ?
          "Slide two fingers left or right to rotate. Tap without dragging to place." :
          "Drag left or right to rotate. Tap without dragging to place.",
      };
    }
    case "placed": {
      if (state.anchorState === "pending") {
        return {
          title: "Object placed",
          body: `Placement is fixed while the runtime creates a spatial anchor. ${getPlacedTransformGuidance()}`,
        };
      }

      if (state.anchorState === "fallback") {
        return {
          title: "Object placed",
          body: `Anchors were unavailable, so a fixed local-space pose is being used. ${getPlacedTransformGuidance()}`,
        };
      }

      return {
        title: "Object anchored",
        body: getPlacedTransformGuidance(),
      };
    }
    case "ending": {
      return {
        title: "Closing AR",
        body: "Releasing hit tests, anchors, and the XR session.",
      };
    }
    case "error": {
      return {
        title:
          state.issue === "renderer-unavailable" ?
            "WebGL renderer unavailable" :
            "AR could not start",
        body: state.message,
      };
    }
  }
}

function blockXrSelect(event: Event): void {
  // Pointer Events are the overlay's interaction source. Preventing xrselect
  // stops the same physical tap from also becoming a native XR select event.
  event.preventDefault();
}

async function startAr(): Promise<void> {
  if (props.disabled || !webXrEnabled.value) {
    return;
  }

  if (!overlayRoot.value) {
    return;
  }

  try {
    webXrCapabilityKnown.value = true;
    setActiveEngine("webxr");
    await controller.start(overlayRoot.value);

    if (controller.isSessionActive.value) {
      emit("launched", "webxr", controller);
    }
    else {
      setActiveEngine("inline");
    }
  }
  catch (cause) {
    const error = normalizeError(cause);
    setActiveEngine("inline");
    setLaunchFailure("webxr", error);
    synchronizeFeatureState(controller.state.value);
    emit("error", error);
    // The runtime publishes the actionable failure through controller.state.
  }
}

function normalizeError(cause: unknown): Error {
  return cause instanceof Error ? cause : new Error(String(cause));
}

/** Preserves a valid upstream scale string as the feature's authored baseline. */
function normalizeModelViewerScale(value: unknown): string {
  return typeof value === "string" && value.trim().length > 0 ?
    value :
    "1 1 1";
}

/** Multiplies model-viewer's three numeric scale axes by one sizing factor. */
function multiplyModelViewerScale(value: string, factor: number): string {
  const values = value
    .trim()
    .split(/\s+/u)
    .map(part => Number(part));
  const axes = values.length === 1 ?
      [values[0], values[0], values[0]] :
    values;

  if (
    axes.length !== 3 ||
    axes.some(axis => axis === undefined || !Number.isFinite(axis))
  ) {
    return `${factor} ${factor} ${factor}`;
  }

  return axes
    .map(axis => (axis ?? 1) * factor)
    .join(" ");
}

/** Records a failed privileged launch without starting another engine implicitly. */
function setLaunchFailure(engine: NuxtArEngineId, error: Error): void {
  failedLaunchError.value = error;
  failedLaunchEngine.value = engine;
}

/** Clears a handled failure before a fresh explicit launch attempt. */
function clearLaunchFailure(): void {
  failedLaunchEngine.value = null;
  failedLaunchError.value = null;
}

function setActiveEngine(engine: NuxtArEngineId | null): void {
  if (activeEngine.value === engine) {
    return;
  }

  activeEngine.value = engine;
  activeAdapter.value = getActiveAdapter(engine);
  emit("engine-change", engine);
}

function getActiveAdapter(engine: NuxtArEngineId | null): unknown {
  switch (engine) {
    case "model-viewer": {
      return modelViewerElement.value;
    }
    case "webxr": {
      return controller;
    }
    case "inline": {
      return sceneRef.value;
    }
    default: {
      return null;
    }
  }
}

/** Releases only the lease owned by this Room instance's model-viewer launch. */
function releaseModelViewerLease(): void {
  if (!modelViewerLeaseHeld) {
    return;
  }

  modelViewerLeaseHeld = false;
  releaseNuxtArResourceLease(modelViewerLeaseOwner);
}

/** Clears the one owned timer used for asynchronous model-viewer AR selection. */
function clearModelViewerCapabilityTimer(): void {
  if (modelViewerCapabilityTimer) {
    clearTimeout(modelViewerCapabilityTimer);
    modelViewerCapabilityTimer = null;
  }
}

/** Publishes a platform-probe transition without treating it as asset loading. */
function setModelViewerCapabilityPhase(
  phase: ModelViewerCapabilityPhase,
): void {
  modelViewerCapabilityPhase.value = phase;
  publishCapabilities(controller.state.value);
  synchronizeFeatureState(controller.state.value);
}

/** Rechecks briefly because model-viewer's AR-mode selection is asynchronous. */
function pollModelViewerCapability(
  revision: number,
  attempt = 0,
): void {
  if (
    revision !== modelViewerCapabilityRevision ||
    !modelViewerEnabled.value ||
    !modelViewerRegistered.value ||
    !modelViewerElement.value
  ) {
    return;
  }

  if (modelViewerElement.value.canActivateAR === true) {
    setModelViewerCapabilityPhase("available");
    return;
  }

  if (attempt >= 10) {
    setModelViewerCapabilityPhase("unavailable");
    return;
  }

  setModelViewerCapabilityPhase("checking");
  modelViewerCapabilityTimer = setTimeout(() => {
    modelViewerCapabilityTimer = null;
    pollModelViewerCapability(revision, attempt + 1);
  }, 120);
}

/** Invalidates model-viewer's cached platform result after relevant changes. */
function restartModelViewerCapabilityProbe(force = false): void {
  const revision = ++modelViewerCapabilityRevision;
  clearModelViewerCapabilityTimer();

  if (!modelViewerEnabled.value) {
    setModelViewerCapabilityPhase("idle");
    return;
  }

  if (!props.autoCheck && !force) {
    setModelViewerCapabilityPhase("idle");
    return;
  }

  setModelViewerCapabilityPhase("checking");
  const element = modelViewerElement.value;

  if (!modelViewerRegistered.value || !element) {
    return;
  }

  void nextTick()
    .then(() => element.updateComplete)
    .then(() => pollModelViewerCapability(revision))
    .catch((cause: unknown) => {
      if (revision !== modelViewerCapabilityRevision) {
        return;
      }

      const error = normalizeError(cause);
      modelViewerError.value = error;
      setModelViewerCapabilityPhase("unavailable");
      emit("error", error);
    });
}

/**
 * Fits model-viewer's loaded GLB to the same physical dimensions as TresJS.
 * Generated Quick Look USDZ exports retain this transform; explicit iosSrc
 * assets remain author-scaled by the native viewer.
 */
async function applyModelViewerDimensions(): Promise<void> {
  const element = modelViewerElement.value;

  if (!element) {
    return;
  }

  const revision = ++modelViewerSizingRevision;
  const baseScale = modelViewerBaseScale.value;
  element.scale = baseScale;
  modelViewerResolvedScale.value = baseScale;
  await element.updateComplete;

  if (
    revision !== modelViewerSizingRevision ||
    modelViewerElement.value !== element ||
    !hasNuxtArModelDimensions(props.model)
  ) {
    return;
  }

  const adjustment = resolveNuxtArModelScale(element.getDimensions(), props.model);

  if (!Number.isFinite(adjustment) || adjustment <= 0) {
    return;
  }

  const resolvedScale = multiplyModelViewerScale(baseScale, adjustment);
  element.scale = resolvedScale;
  modelViewerResolvedScale.value = resolvedScale;
  await element.updateComplete;

  if (
    revision === modelViewerSizingRevision &&
    modelViewerElement.value === element
  ) {
    element.updateFraming?.();
  }
}

/** Prepares whichever lazy model-viewer instance is currently mounted. */
async function prepareModelViewer(
  adapter: NuxtArModelViewerPublicInstance,
  revision: number,
): Promise<void> {
  await nextTick();

  try {
    const element = await adapter.whenReady();

    if (
      revision !== modelViewerPreparationRevision ||
      modelViewerRef.value !== adapter
    ) {
      return;
    }

    modelViewerElement.value = element;
    modelViewerRegistered.value = true;
    modelViewerAssetReady.value = false;
    modelViewerError.value = null;

    if (element.loaded === true) {
      const preparedSource = props.model.src;
      await applyModelViewerDimensions();

      if (
        modelViewerElement.value === element &&
        props.model.src === preparedSource &&
        element.loaded === true
      ) {
        modelViewerAssetReady.value = true;
      }
    }

    restartModelViewerCapabilityProbe();
  }
  catch (cause) {
    if (revision !== modelViewerPreparationRevision) {
      return;
    }

    const error = normalizeError(cause);
    ++modelViewerCapabilityRevision;
    clearModelViewerCapabilityTimer();
    modelViewerError.value = error;
    setModelViewerCapabilityPhase("unavailable");
    emit("error", error);
  }
}

/** Marks the current asset loaded before reading model-viewer's AR-mode result. */
async function handleModelViewerLoad(): Promise<void> {
  const loadedElement = modelViewerElement.value;
  const loadedSource = props.model.src;
  modelViewerAssetReady.value = false;
  modelViewerError.value = null;
  await applyModelViewerDimensions();

  if (
    loadedElement &&
    modelViewerElement.value === loadedElement &&
    props.model.src === loadedSource &&
    loadedElement.loaded === true
  ) {
    modelViewerAssetReady.value = true;
    modelViewerProgress.value = 1;
  }

  restartModelViewerCapabilityProbe();
}

/** Preserves model-viewer's upstream load/conversion progress without reshaping it. */
function handleModelViewerProgress(event: ModelViewerProgressEvent): void {
  const totalProgress = event.detail?.totalProgress;
  const reason = event.detail?.reason;

  modelViewerProgress.value =
    typeof totalProgress === "number" && Number.isFinite(totalProgress) ?
        Math.min(1, Math.max(0, totalProgress)) :
      null;
  modelViewerProgressReason.value = typeof reason === "string" ? reason : null;
}

/** Invalidates readiness when the connected element reports a source failure. */
function handleModelViewerError(event: Event): void {
  const error = new Error("The model-viewer fallback could not load the model.", {
    cause: event,
  });
  modelViewerAssetReady.value = false;
  ++modelViewerCapabilityRevision;
  clearModelViewerCapabilityTimer();
  modelViewerError.value = error;
  modelViewerProgress.value = null;
  modelViewerProgressReason.value = null;
  setModelViewerCapabilityPhase("unavailable");
  emit("error", error);
}

/** Publishes one explicit failed launch and leaves fallback launch user-initiated. */
function handleModelViewerLaunchFailure(error: Error): void {
  setActiveEngine("inline");
  setLaunchFailure("model-viewer", error);

  const nextEngine = findRoomEngineAfter("model-viewer");

  if (nextEngine && isRoomEngineReady(nextEngine)) {
    setFeatureState({
      status: "fallback-ready",
      failedEngine: "model-viewer",
      fallbackEngine: nextEngine,
      error,
    });
  }
  else {
    setFeatureState({
      status: "error",
      code: "model-viewer-launch-failed",
      error,
    });
  }

  emit("error", error);
}

/** Reconciles a raw upstream terminal signal with Room-owned state and lease. */
function settleModelViewerSession(status: "failed" | "not-presenting"): void {
  const hasManagedLaunch = modelViewerLeaseHeld ||
    modelViewerActivationInFlight.value ||
    modelViewerMayBePresenting.value;

  if (!hasManagedLaunch) {
    if (status === "failed") {
      restartModelViewerCapabilityProbe();
    }

    return;
  }

  const wasLaunching = modelViewerActivationInFlight.value;
  const error = new Error(
    status === "failed" ?
      "model-viewer reported that AR activation failed." :
      "The upstream model-viewer AR presentation ended.",
  );

  modelViewerActivationInFlight.value = false;
  modelViewerMayBePresenting.value = false;
  modelViewerPageWasHidden = false;
  releaseModelViewerLease();

  if (wasLaunching) {
    modelViewerLaunchTerminalError = error;
    return;
  }

  if (status === "failed") {
    handleModelViewerLaunchFailure(error);
    restartModelViewerCapabilityProbe();
    return;
  }

  if (activeEngine.value === "model-viewer") {
    setActiveEngine("inline");
    setFeatureState({ status: "ready" });
    emit("stopped", "model-viewer");
  }
}

/** Observes the original model-viewer lifecycle event and payload. */
function handleModelViewerArStatus(event: ModelViewerArStatusEvent): void {
  const status = event.detail?.status;

  if (status === "session-started" || status === "object-placed") {
    if (modelViewerLeaseHeld) {
      modelViewerMayBePresenting.value = true;
    }

    return;
  }

  if (status === "failed" || status === "not-presenting") {
    settleModelViewerSession(status);
  }
}

/** Releases native-viewer ownership after returning to the document. */
function handleDocumentVisibilityChange(): void {
  if (
    document.visibilityState === "visible" &&
    props.autoCheck &&
    modelViewerEnabled.value &&
    !modelViewerLeaseHeld
  ) {
    restartModelViewerCapabilityProbe();
  }

  if (!modelViewerLeaseHeld) {
    return;
  }

  if (document.visibilityState === "hidden") {
    modelViewerPageWasHidden = true;
    return;
  }

  if (!modelViewerPageWasHidden) {
    return;
  }

  modelViewerPageWasHidden = false;
  const status = modelViewerElement.value?.getAttribute("ar-status");

  if (status !== "session-started" && status !== "object-placed") {
    settleModelViewerSession("not-presenting");
  }
}

/** Covers browser back/forward restoration after native viewer handoff. */
function handlePageShow(): void {
  if (
    props.autoCheck &&
    modelViewerEnabled.value &&
    !modelViewerLeaseHeld
  ) {
    restartModelViewerCapabilityProbe();
  }

  if (!modelViewerLeaseHeld) {
    return;
  }

  const status = modelViewerElement.value?.getAttribute("ar-status");

  if (status !== "session-started" && status !== "object-placed") {
    settleModelViewerSession("not-presenting");
  }
}

async function launchModelViewer(): Promise<void> {
  if (props.disabled || !modelViewerEnabled.value) {
    return;
  }

  const element = modelViewerElement.value;

  if (!element?.activateAR || !isRoomEngineReady("model-viewer")) {
    handleModelViewerLaunchFailure(
      new Error("model-viewer cannot activate an AR mode for the loaded asset."),
    );
    return;
  }

  const revision = ++modelViewerLaunchRevision;
  modelViewerLaunchTerminalError = null;
  modelViewerPageWasHidden = false;

  try {
    clearLaunchFailure();
    acquireNuxtArResourceLease(modelViewerLeaseOwner, "NuxtArRoom model-viewer");
    modelViewerLeaseHeld = true;
    modelViewerActivationInFlight.value = true;
    modelViewerMayBePresenting.value = true;
    setActiveEngine("model-viewer");
    setFeatureState({ status: "launching", engine: "model-viewer" });

    // Keep activateAR() synchronous with this user action; do not await first.
    const activationTask = element.activateAR();
    await activationTask;

    if (revision !== modelViewerLaunchRevision) {
      throw new Error("The model-viewer element changed during AR activation.");
    }

    if (modelViewerLaunchTerminalError) {
      throw modelViewerLaunchTerminalError;
    }

    if (element.canActivateAR !== true) {
      throw new Error("model-viewer no longer has an activatable AR mode.");
    }

    modelViewerActivationInFlight.value = false;
    setFeatureState({ status: "active", engine: "model-viewer" });
    emit("launched", "model-viewer", element);
  }
  catch (cause) {
    if (revision === modelViewerLaunchRevision) {
      modelViewerActivationInFlight.value = false;
      modelViewerMayBePresenting.value = false;
      releaseModelViewerLease();
    }

    handleModelViewerLaunchFailure(normalizeError(cause));
  }
}

/** Launches the best advisory-available engine without awaiting a capability query. */
async function launch(): Promise<void> {
  if (props.disabled) {
    return;
  }

  const engine = selectedLaunchEngine.value;

  if (engine && isRoomEngineReady(engine)) {
    await launchEngine(engine);
  }
}

/** Launches the ordered next engine only from an explicit fresh user action. */
async function launchFallback(): Promise<void> {
  const engine = fallbackEngine.value;

  if (!props.disabled && fallbackReady.value && engine) {
    await launchEngine(engine);
  }
}

/** Runs a permission-free refresh and returns the shared capability snapshot. */
async function check(
  _options: NuxtArCapabilityCheckOptions = {},
): Promise<NuxtArCapabilitySnapshot> {
  if (modelViewerEnabled.value) {
    restartModelViewerCapabilityProbe(true);
  }

  if (webXrEnabled.value) {
    await checkSupportAgain();
  }

  publishCapabilities(controller.state.value);
  return capabilities.value;
}

/** Launches one explicitly supported room engine from the current user action. */
async function launchEngine(engine: NuxtArEngineId): Promise<void> {
  if (props.disabled) {
    return;
  }

  if (!props.engineOrder.includes(engine)) {
    throw new Error(`NuxtArRoom does not configure the "${engine}" engine.`);
  }

  switch (engine) {
    case "webxr": {
      clearLaunchFailure();
      await startAr();
      break;
    }
    case "model-viewer": {
      await launchModelViewer();
      break;
    }
    case "inline": {
      clearLaunchFailure();
      setActiveEngine("inline");
      setFeatureState({ status: "active", engine: "inline" });
      emit("launched", "inline", sceneRef.value);
      break;
    }
    default: {
      throw new Error(`NuxtArRoom does not configure the "${engine}" engine.`);
    }
  }
}

/** Retries the failed preferred engine without selecting a fallback implicitly. */
async function retry(): Promise<void> {
  const failedEngine = failedLaunchEngine.value;

  if (failedEngine) {
    await launchEngine(failedEngine);
    return;
  }

  await check();
}

function invalidateCapabilities(): void {
  capabilities.value = {
    ...capabilities.value,
    checkedAt: null,
    revision: ++capabilityRevision,
  };
}

async function checkSupportAgain(): Promise<void> {
  webXrCapabilityKnown.value = true;

  try {
    await controller.checkSupport();
  }
  catch {
    // The runtime publishes the actionable failure through controller.state.
  }
}

async function endAr(): Promise<void> {
  const previousEngine = activeEngine.value;

  if (
    previousEngine === "model-viewer" &&
    (
      modelViewerActivationInFlight.value ||
      modelViewerMayBePresenting.value
    )
  ) {
    throw new Error(
      "Exit the upstream model-viewer, Scene Viewer, or Quick Look session in its own interface. model-viewer does not expose a general programmatic stop method.",
    );
  }

  if (previousEngine === "webxr") {
    await controller.end();
  }

  releaseModelViewerLease();
  clearLaunchFailure();
  setActiveEngine("inline");
  setFeatureState({ status: "ready" });
  emit("stopped", previousEngine);
}

function handleTap(): void {
  if (controller.hasSurface.value && !controller.placed.value) {
    controller.requestPlacement();
  }
}

function handleRotate(deltaX: number): void {
  controller.rotateByPixels(deltaX);
}

function handleScale(factor: number): void {
  controller.scaleBy(factor);
}

/** Mirrors only the descriptor loader's real lifecycle across the Tres boundary. */
function handleTresModelLoading(): void {
  automaticTresModelLoading.value = true;
}

/** Releases pending UI only after the GLB loader reports a usable scene. */
function handleTresModelLoaded(): void {
  automaticTresModelLoading.value = false;
}

/** Releases pending UI so the existing model-error status remains visible. */
function handleTresModelError(): void {
  automaticTresModelLoading.value = false;
}

function handleTranslate(deltaX: number, deltaY: number): void {
  controller.translateByPixels(deltaX, deltaY);
}

/** Mirrors only transformed/home boundaries from the preview OrbitControls. */
function handlePreviewTransformChange(transformed: boolean): void {
  if (isPreviewTransformed.value === transformed) {
    return;
  }

  isPreviewTransformed.value = transformed;
  emit("preview-transform-change", transformed);
}

function recenter(): void {
  sceneRef.value?.recenter();
}

function recomputeBounds(): void {
  sceneRef.value?.recomputeBounds();
}

function rotatePreviewBy(radians: number): void {
  sceneRef.value?.rotatePreviewBy(radians);
}

function zoomPreviewBy(factor: number): void {
  sceneRef.value?.zoomPreviewBy(factor);
}

/** Restores the descriptor-authored physical size during native WebXR. */
function resetScale(): void {
  controller.resetScale();
  gestureSurfaceRef.value?.resetScale();
}

/** Clears placement and the gesture classifier's accumulated transforms. */
function reposition(): void {
  controller.reset();
  gestureSurfaceRef.value?.reset();
}

onMounted(() => {
  document.addEventListener("visibilitychange", handleDocumentVisibilityChange);
  window.addEventListener("focus", handlePageShow);
  window.addEventListener("pageshow", handlePageShow);

  if (typeof IntersectionObserver !== "undefined" && experienceRoot.value) {
    visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        previewVisible.value = entry?.isIntersecting ?? true;
      },
      { rootMargin: "160px" },
    );
    visibilityObserver.observe(experienceRoot.value);
  }
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", handleDocumentVisibilityChange);
  window.removeEventListener("focus", handlePageShow);
  window.removeEventListener("pageshow", handlePageShow);
  visibilityObserver?.disconnect();
  visibilityObserver = null;

  clearModelViewerCapabilityTimer();

  ++modelViewerPreparationRevision;
  ++modelViewerCapabilityRevision;
  ++modelViewerLaunchRevision;
  // Route teardown cannot close an external viewer, but it must not deadlock
  // later managed experiences in this application process.
  releaseModelViewerLease();
});

watch(sceneRef, (scene) => {
  if (activeEngine.value === "inline") {
    activeAdapter.value = scene;
  }
});

const featureController: NuxtArFeatureController = {
  state: featureState,
  capabilities,
  activeEngine,
  activeAdapter,
  check,
  launch,
  launchEngine,
  launchFallback,
  stop: endAr,
  retry,
  invalidateCapabilities,
};

defineExpose({
  controller: featureController,
  webXrController: controller,
  state: featureState,
  capabilities,
  activeEngine,
  activeAdapter,
  isModelLoading,
  isPreviewTransformed: readonlyPreviewTransformed,
  modelViewerError,
  modelViewerProgress,
  modelViewerProgressReason,
  launch,
  launchFallback,
  stop: endAr,
  check,
  launchEngine,
  retry,
  invalidateCapabilities,
  recenter,
  recomputeBounds,
  rotatePreviewBy,
  zoomPreviewBy,
  resetScale,
  reposition,
});
</script>

<template>
  <section
    ref="experienceRoot"
    :class="$style.experience"
    :aria-label="props.model.alt"
    :aria-busy="isModelLoading"
  >
    <div :class="$style.canvas">
      <TresCanvas
        alpha
        :clear-alpha="0"
        :antialias="true"
        :dpr="[1, 1.5]"
        :enable-provide-bridge="true"
        :render-mode="previewRenderMode"
      >
        <NuxtArRoomScene
          ref="sceneRef"
          :model="props.model"
          :has-custom-model="hasCustomModel"
          :orbit-controls="props.orbitControls"
          :web-xr-enabled="webXrEnabled"
          :auto-check="props.autoCheck && webXrEnabled"
          :allow-rotation-after-placement="props.allowRotationAfterPlacement"
          :allow-scale-after-placement="props.allowScaleAfterPlacement"
          :allow-translation-after-placement="props.allowTranslationAfterPlacement"
          :web-xr-bindings="webXrBindings"
          @loading="handleTresModelLoading"
          @loaded="handleTresModelLoaded"
          @error="handleTresModelError"
          @preview-transform-change="handlePreviewTransformChange"
        >
          <template v-slot:model="modelSlotProps">
            <slot
              name="model"
              v-bind="modelSlotProps"
            />
          </template>
        </NuxtArRoomScene>
      </TresCanvas>
    </div>

    <!--
      The real element stays connected and loaded before the fallback button is
      enabled so activateAR() remains inside the click's activation window.
    -->
    <div
      v-if="modelViewerEnabled"
      :class="$style.modelViewerFallback"
      aria-hidden="true"
    >
      <component
        :is="modelViewerComponent"
        ref="modelViewerRef"
        v-bind="modelViewerBindings"
        :src="props.model.src"
        :ios-src="props.model.iosSrc"
        :alt="props.model.alt"
        :scale="modelViewerResolvedScale"
        :ar="true"
        :ar-scale="modelViewerArScale"
        ar-modes="webxr scene-viewer quick-look"
        @ar-status="handleModelViewerArStatus"
        @progress="handleModelViewerProgress"
        @load="handleModelViewerLoad"
        @error="handleModelViewerError"
      />
    </div>

    <!-- This exact element becomes XRSessionInit.domOverlay.root. -->
    <div
      ref="overlayRoot"
      :class="[
        $style.overlay,
        {
          [$style.fullscreenOverlay]: controller.isSessionActive.value,
        },
      ]"
    >
      <NuxtArDevelopmentEngineBadge
        :engine="activeEngine"
        contained
      />

      <slot
        v-if="isModelLoading"
        name="loading"
        v-bind="loadingSlotProps"
        :active-engine="activeEngine"
      >
        <NuxtArLoadingIndicator
          v-if="props.ui"
          :label="loadingSlotProps.label"
          :announce="false"
        />
      </slot>

      <NuxtArGestureSurface
        v-if="controller.gestureEnabled.value"
        ref="gestureSurfaceRef"
        :class="$style.gestureSurface"
        :disabled="gestureSurfaceDisabled"
        :options="props.gestures"
        :aria-label="gestureAriaLabel"
        @tap="handleTap"
        @rotate="handleRotate"
        @scale="handleScale"
        @translate="handleTranslate"
      />

      <div
        v-if="props.ui"
        :class="$style.status"
        role="status"
        aria-live="polite"
      >
        <span
          :class="[
            $style.statusDot,
            {
              [$style.statusDotReady]:
                controller.hasSurface.value || controller.placed.value,
              [$style.statusDotError]:
                statusIsError,
            },
          ]"
          aria-hidden="true"
        />

        <slot
          name="status"
          :content="statusContent"
          :active-engine="activeEngine"
        >
          <div>
            <strong>{{ statusContent.title }}</strong>
            <p>{{ statusContent.body }}</p>
          </div>
        </slot>
      </div>

      <div
        v-if="props.ui"
        :class="$style.controls"
      >
        <slot
          name="actions"
          :launch="launch"
          :launch-fallback="launchFallback"
          :stop="endAr"
          :recenter="recenter"
          :is-preview-transformed="isPreviewTransformed"
        >
          <template v-if="props.selectionMode === 'manual'">
            <button
              v-if="webXrEnabled"
              :class="[$style.button, $style.primaryButton]"
              :disabled="props.disabled || !controller.canStart.value"
              type="button"
              @beforexrselect="blockXrSelect"
              @click="launchEngine('webxr')"
            >
              Launch WebXR
            </button>

            <button
              v-if="modelViewerEnabled"
              :class="$style.button"
              :disabled="
                props.disabled
                  || !isRoomEngineReady('model-viewer')
              "
              type="button"
              @click="launchEngine('model-viewer')"
            >
              Launch model-viewer
            </button>
          </template>

          <button
            v-else-if="canLaunchPreferred"
            :class="[$style.button, $style.primaryButton]"
            :disabled="props.disabled"
            type="button"
            @beforexrselect="blockXrSelect"
            @click="launch"
          >
            {{ failedLaunchEngine ? labels.fallback : labels.launch }}
          </button>

          <button
            v-if="canRetryCapabilityCheck"
            :class="$style.button"
            :disabled="props.disabled"
            type="button"
            @click="checkSupportAgain"
          >
            {{ labels.retry }}
          </button>

          <button
            v-if="controller.placed.value"
            :class="$style.button"
            :disabled="props.disabled"
            type="button"
            @beforexrselect="blockXrSelect"
            @click="reposition"
          >
            {{ labels.reposition }}
          </button>

          <button
            v-if="canResetScale"
            :class="$style.button"
            :disabled="props.disabled"
            type="button"
            @beforexrselect="blockXrSelect"
            @click="resetScale"
          >
            {{ labels.resetScale }}
          </button>

          <button
            v-if="
              controller.isSessionActive.value
                && !['starting', 'ending'].includes(controller.phase.value)
            "
            :class="$style.button"
            type="button"
            @beforexrselect="blockXrSelect"
            @click="endAr"
          >
            {{ labels.exit }}
          </button>

          <div
            v-if="previewOrbitEnabled"
            :class="$style.previewControls"
            aria-label="3D preview controls"
            role="group"
          >
            <button
              v-if="isPreviewTransformed"
              :class="$style.button"
              type="button"
              :aria-label="labels.rotateLeft"
              :title="labels.rotateLeft"
              @click="rotatePreviewBy(-Math.PI / 18)"
            >
              ↶
            </button>
            <button
              :class="$style.button"
              type="button"
              :aria-label="labels.rotateRight"
              :title="labels.rotateRight"
              @click="rotatePreviewBy(Math.PI / 18)"
            >
              ↷
            </button>
            <button
              :class="$style.button"
              type="button"
              :aria-label="labels.zoomIn"
              :title="labels.zoomIn"
              @click="zoomPreviewBy(0.88)"
            >
              +
            </button>
            <button
              :class="$style.button"
              type="button"
              :aria-label="labels.zoomOut"
              :title="labels.zoomOut"
              @click="zoomPreviewBy(1.12)"
            >
              −
            </button>
            <button
              :class="$style.button"
              type="button"
              @click="recenter"
            >
              {{ labels.recenter }}
            </button>
          </div>
        </slot>
      </div>
    </div>

    <slot
      :controller="featureController"
      :state="featureState"
      :capabilities="capabilities"
      :active-engine="activeEngine"
      :active-adapter="activeAdapter"
    />
  </section>
</template>

<style module>
.experience {
  position: relative;
  min-height: var(--nuxt-ar-preview-min-height, min(72vh, 760px));
  overflow: hidden;
  border:
    var(--nuxt-ar-preview-border-width, 1px)
    var(--nuxt-ar-preview-border-style, solid)
    var(--nuxt-ar-preview-border-color, rgb(255 255 255 / 11%));
  border-radius: var(--nuxt-ar-preview-border-radius, 1.5rem);
  background: var(
    --nuxt-ar-preview-background,
    radial-gradient(circle at 50% 42%, rgb(42 91 117 / 34%), transparent 32rem),
    linear-gradient(145deg, #0a1524, #060b13 66%)
  );
  box-shadow: var(
    --nuxt-ar-preview-box-shadow,
    0 38px 100px rgb(0 0 0 / 45%), inset 0 1px rgb(255 255 255 / 6%)
  );
  isolation: isolate;
}

.canvas,
.canvas > :global(div),
.canvas :global(canvas) {
  position: absolute !important;
  inset: 0;
  width: 100% !important;
  height: 100% !important;
}

.modelViewerFallback {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.modelViewerFallback :global(model-viewer) {
  display: block;
  width: 1px;
  height: 1px;
}

.overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1rem;
  padding:
    max(1rem, env(safe-area-inset-top))
    max(1rem, env(safe-area-inset-right))
    max(1rem, env(safe-area-inset-bottom))
    max(1rem, env(safe-area-inset-left));
  pointer-events: none;
}

.fullscreenOverlay {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  border-radius: 0;
}

.gestureSurface {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.gestureSurface[aria-disabled="true"] {
  pointer-events: none;
  touch-action: auto;
  user-select: auto;
  -webkit-user-select: auto;
}

.status,
.controls {
  position: relative;
  z-index: 2;
}

.previewControls {
  display: contents;
}

.status {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: start;
  gap: 0.75rem;
  width: min(440px, 100%);
  padding: 0.9rem 1rem;
  border: 1px solid rgb(255 255 255 / 13%);
  border-radius: 1rem;
  background: rgb(4 10 18 / 72%);
  box-shadow: 0 14px 40px rgb(0 0 0 / 24%);
  pointer-events: none;
  backdrop-filter: blur(18px) saturate(125%);
  -webkit-backdrop-filter: blur(18px) saturate(125%);
}

.status strong {
  display: block;
  margin-bottom: 0.22rem;
  font-size: 0.92rem;
}

.status p {
  margin: 0;
  color: #aab8cb;
  font-size: 0.78rem;
  line-height: 1.48;
}

.statusDot {
  width: 0.65rem;
  height: 0.65rem;
  margin-top: 0.28rem;
  border-radius: 999px;
  background: #f1b75e;
  box-shadow: 0 0 0 0.28rem rgb(241 183 94 / 13%);
}

.statusDotReady {
  background: #75f3c8;
  box-shadow: 0 0 0 0.28rem rgb(117 243 200 / 13%);
}

.statusDotError {
  background: #ff7d91;
  box-shadow: 0 0 0 0.28rem rgb(255 125 145 / 13%);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.65rem;
  align-self: flex-end;
  pointer-events: auto;
}

.button {
  display: grid;
  place-content: center;
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0.72rem 1rem;
  border: 1px solid rgb(255 255 255 / 16%);
  border-radius: 999px;
  color: #edf4ff;
  background: rgb(7 17 31 / 78%);
  box-shadow: 0 10px 28px rgb(0 0 0 / 22%);
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.button:hover {
  border-color: rgb(255 255 255 / 30%);
  background: rgb(16 30 49 / 90%);
}

.button:focus-visible {
  outline: 3px solid rgb(117 243 200 / 45%);
  outline-offset: 3px;
}

.primaryButton {
  border-color: transparent;
  color: #03150f;
  background: #75f3c8;
  font-weight: 760;
}

.primaryButton:hover {
  background: #9af8d9;
}

@media (max-width: 760px) {
  .experience {
    min-height: var(--nuxt-ar-preview-min-height, 68vh);
    border-radius: var(--nuxt-ar-preview-border-radius, 1rem);
  }
}
</style>
