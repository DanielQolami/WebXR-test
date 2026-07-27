<script setup lang="ts">
import { useRuntimeConfig } from "#imports";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  resolveComponent,
  shallowRef,
  watch,
} from "vue";
import {
  acquireNuxtArResourceLease,
  NuxtArControllerError,
  releaseNuxtArResourceLease,
} from "../../core";
import { defineNuxtArProfile } from "../../composables/defineNuxtArProfile";
import type {
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
  NuxtArEngineStrategy,
  NuxtArFeatureComponentProps,
  NuxtArFeatureController,
  NuxtArFeatureState,
} from "../../types";
import NuxtArProvider from "../NuxtArProvider.vue";
import NuxtArFeaturePresentation from "./internal/NuxtArFeaturePresentation.vue";
import {
  createFacadeAdapterStrategy,
  createFacadeControllerProxy,
  createFallbackStrategy,
  getFacadeEngineBinding,
  selectFacadeEngine,
} from "./internal/featureFacadeUtilities";
import type {
  NuxtArFacadeAdapter,
  NuxtArFacadeModelViewer,
  NuxtArFacadeModelViewerElement,
  NuxtArFacadeSlotProps,
} from "./internal/featureFacadeUtilities";

interface Props extends NuxtArFeatureComponentProps {
  autoRefresh?: boolean;
}

interface RuntimeEngineState {
  enabled: boolean;
}

interface RuntimeArConfig {
  engines: {
    webxr: RuntimeEngineState;
    modelViewer: RuntimeEngineState;
  };
}

type ModelViewerArStatus = "failed" |
  "not-presenting" |
  "object-placed" |
  "session-started";

type ModelViewerArStatusEvent = CustomEvent<{
  readonly status: ModelViewerArStatus;
}>;

const props = withDefaults(defineProps<Props>(), {
  engineOrder: undefined,
  engineBindings: () => ({}),
  autoCheck: true,
  autoRefresh: true,
  selectionMode: "fallback",
  disabled: false,
  ui: false,
  labels: () => ({}),
});
const emit = defineEmits<{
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
  "error": [error: unknown];
}>();

defineSlots<{
  "default"?: (props: NuxtArFacadeSlotProps) => unknown;
  "webxr"?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  "model-viewer"?: () => unknown;
  "fallback"?: (props: NuxtArFacadeSlotProps) => unknown;
}>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const webXrEnabled = runtimeConfig.engines.webxr.enabled;
const modelViewerEnabled = runtimeConfig.engines.modelViewer.enabled;
const webXrComponent = webXrEnabled ?
    resolveComponent("LazyNuxtArWebXr") :
  null;
const modelViewerComponent = modelViewerEnabled ?
    resolveComponent("LazyNuxtArModelViewer") :
  null;
const webXrRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const modelViewerRef = shallowRef<NuxtArFacadeModelViewer | null>(null);
const modelViewerElement = shallowRef<NuxtArFacadeModelViewerElement | null>(null);
const modelViewerAssetReady = shallowRef(false);
const modelViewerActivationInFlight = shallowRef(false);
const modelViewerMayBePresenting = shallowRef(false);
const providerRef = shallowRef<NuxtArFeatureController | null>(null);
const providerActiveEngine = shallowRef<NuxtArEngineId | null>(null);

/** Gives managed model-viewer launches the same exclusivity as camera adapters. */
const modelViewerLeaseOwner = Symbol("NuxtArImmersiveAr model-viewer");

let modelViewerLeaseHeld = false;
let modelViewerPageWasHidden = false;
let modelViewerLaunchRevision = 0;
let modelViewerLaunchTerminalError: NuxtArControllerError | null = null;
let modelViewerCapabilityTimer: ReturnType<typeof setTimeout> | null = null;

const resolvedEngineOrder = computed<readonly NuxtArEngineId[]>(() =>
  props.engineOrder ?? [
    ...(webXrEnabled ? ["webxr"] : []),
    ...(modelViewerEnabled ? ["model-viewer"] : []),
    "fallback",
  ],
);
const webXrBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "webxr"),
);
const modelViewerBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "model-viewer"),
);

/** Reads upstream AR readiness only after the current asset has loaded. */
function canModelViewerActivate(
  element: NuxtArFacadeModelViewerElement | null = modelViewerElement.value,
): boolean {
  return Boolean(
    element &&
    modelViewerAssetReady.value &&
    Reflect.get(element, "canActivateAR") === true,
  );
}

/** Releases only the lease acquired by this mounted managed feature. */
function releaseModelViewerLease(): void {
  if (!modelViewerLeaseHeld) {
    return;
  }

  modelViewerLeaseHeld = false;
  releaseNuxtArResourceLease(modelViewerLeaseOwner);
}

/** Refreshes the provider cache after upstream readiness changes. */
function refreshModelViewerCapability(): void {
  const provider = providerRef.value;

  if (!provider) {
    return;
  }

  void provider.check({ force: true }).catch(error => emit("error", error));
}

/** Rechecks briefly because model-viewer's AR-mode selection is asynchronous. */
function scheduleModelViewerCapabilityRefresh(attempt = 0): void {
  if (modelViewerCapabilityTimer) {
    clearTimeout(modelViewerCapabilityTimer);
    modelViewerCapabilityTimer = null;
  }

  if (!modelViewerAssetReady.value || !modelViewerElement.value) {
    refreshModelViewerCapability();
    return;
  }

  if (attempt === 0 || canModelViewerActivate()) {
    refreshModelViewerCapability();
  }

  if (canModelViewerActivate() || attempt >= 10) {
    return;
  }

  modelViewerCapabilityTimer = setTimeout(() => {
    modelViewerCapabilityTimer = null;
    scheduleModelViewerCapabilityRefresh(attempt + 1);
  }, 120);
}

/** Reports actual element readiness without requesting viewer or camera permission. */
async function checkModelViewerCapability() {
  const engine = "model-viewer" as const;

  if (!modelViewerEnabled) {
    return {
      engine,
      status: "misconfigured" as const,
      reason: "engine-disabled" as const,
    };
  }

  if (typeof window === "undefined") {
    return {
      engine,
      status: "unknown" as const,
      reason: "browser-unavailable" as const,
    };
  }

  const element = modelViewerElement.value;

  if (!element || !modelViewerAssetReady.value) {
    return {
      engine,
      status: "unknown" as const,
      reason: "support-unknown" as const,
      message: "model-viewer AR support is known after registration and model load.",
    };
  }

  try {
    return canModelViewerActivate(element) ?
        {
          engine,
          status: "available" as const,
          reason: "available" as const,
        } :
        {
          engine,
          status: "unavailable" as const,
          reason: "unsupported-session" as const,
          message: "The connected model-viewer element cannot activate an AR mode for this asset and device.",
        };
  }
  catch (error) {
    return {
      engine,
      status: "unknown" as const,
      reason: "probe-error" as const,
      message: "model-viewer AR readiness could not be read.",
      error,
    };
  }
}

/** Clears managed launch state after a synchronous or asynchronous failure. */
function failModelViewerLaunch(
  revision: number,
  cause: unknown,
): never {
  if (revision === modelViewerLaunchRevision) {
    modelViewerActivationInFlight.value = false;
    modelViewerMayBePresenting.value = false;
    releaseModelViewerLease();
  }

  throw cause;
}

/** Activates the already-connected custom element inside the current user gesture. */
function launchModelViewer(): Promise<unknown> {
  const element = modelViewerElement.value;

  if (!element?.activateAR || !canModelViewerActivate(element)) {
    throw new NuxtArControllerError(
      "engine-unavailable",
      "The connected model-viewer element cannot activate an AR mode for the loaded asset.",
      { engine: "model-viewer" },
    );
  }

  const revision = ++modelViewerLaunchRevision;
  modelViewerLaunchTerminalError = null;
  modelViewerPageWasHidden = false;
  acquireNuxtArResourceLease(
    modelViewerLeaseOwner,
    "NuxtArImmersiveAr model-viewer",
  );
  modelViewerLeaseHeld = true;
  modelViewerActivationInFlight.value = true;
  modelViewerMayBePresenting.value = true;

  let activationTask: Promise<void>;

  try {
    // Keep this method call before any await so transient activation is retained.
    activationTask = element.activateAR();
  }
  catch (cause) {
    failModelViewerLaunch(revision, cause);
  }

  return Promise.resolve(activationTask)
    .then(() => {
      if (revision !== modelViewerLaunchRevision) {
        throw new NuxtArControllerError(
          "activation-cancelled",
          "The model-viewer element changed before AR activation completed.",
          { engine: "model-viewer" },
        );
      }

      if (modelViewerLaunchTerminalError) {
        throw modelViewerLaunchTerminalError;
      }

      if (!canModelViewerActivate(element)) {
        throw new NuxtArControllerError(
          "engine-unavailable",
          "model-viewer did not retain an activatable AR mode for this asset.",
          { engine: "model-viewer" },
        );
      }

      modelViewerActivationInFlight.value = false;
      return element;
    })
    .catch(cause => failModelViewerLaunch(revision, cause));
}

const modelViewerStrategy: NuxtArEngineStrategy = {
  id: "model-viewer",
  check: checkModelViewerCapability,
  launch: launchModelViewer,
  async stop() {
    if (
      modelViewerActivationInFlight.value ||
      modelViewerMayBePresenting.value
    ) {
      throw new NuxtArControllerError(
        "engine-stop-unsupported",
        "Exit the upstream model-viewer, Scene Viewer, or Quick Look session in its own interface. model-viewer does not expose a general programmatic stop method.",
        { engine: "model-viewer" },
      );
    }

    releaseModelViewerLease();
  },
  getAdapter() {
    return modelViewerElement.value;
  },
};
const profile = computed(() => defineNuxtArProfile({
  id: "immersive-ar",
  engineOrder: resolvedEngineOrder.value,
  engines: {
    "webxr": createFacadeAdapterStrategy(
      "webxr",
      webXrRef,
      webXrEnabled,
    ),
    "model-viewer": modelViewerStrategy,
    "fallback": createFallbackStrategy(),
  },
}));
const profileKey = computed(() => JSON.stringify({
  order: resolvedEngineOrder.value,
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: props.disabled,
}));
const exposedController = createFacadeControllerProxy(providerRef);
const pendingEngines = computed<readonly NuxtArEngineId[]>(() =>
  modelViewerEnabled && (
    modelViewerElement.value === null ||
    !modelViewerAssetReady.value
  ) ?
      ["model-viewer"] :
      [],
);

/** Prevents the default UI from racing custom-element registration. */
function isLaunchPending(snapshot: NuxtArCapabilitySnapshot): boolean {
  return selectFacadeEngine(resolvedEngineOrder.value, snapshot) === "model-viewer" &&
    (
      modelViewerElement.value === null ||
      !modelViewerAssetReady.value
    );
}

/** Converts a terminal upstream signal into managed lease and controller cleanup. */
function settleModelViewerSession(status: "failed" | "not-presenting"): void {
  const hasManagedLaunch = modelViewerLeaseHeld ||
    modelViewerActivationInFlight.value ||
    modelViewerMayBePresenting.value;

  if (!hasManagedLaunch) {
    if (status === "failed") {
      scheduleModelViewerCapabilityRefresh();
    }

    return;
  }

  const wasLaunching = modelViewerActivationInFlight.value;
  const error = new NuxtArControllerError(
    status === "failed" ?
      "engine-launch-failed" :
      "activation-ended",
    status === "failed" ?
      "model-viewer reported that AR activation failed." :
      "The upstream model-viewer AR presentation ended.",
    { engine: "model-viewer" },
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
    emit("error", error);
    scheduleModelViewerCapabilityRefresh();
  }

  if (providerActiveEngine.value === "model-viewer") {
    void providerRef.value?.stop().catch(stopError => emit("error", stopError));
  }
}

/** Observes the original model-viewer status payload without translating it. */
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

/** Marks model-viewer's current asset loaded before inspecting `canActivateAR`. */
function handleModelViewerLoad(): void {
  modelViewerAssetReady.value = true;
  scheduleModelViewerCapabilityRefresh();
}

/** Keeps a load failure unavailable until a new source emits a fresh load event. */
function handleModelViewerError(event: Event): void {
  modelViewerAssetReady.value = false;
  refreshModelViewerCapability();
  emit("error", new NuxtArControllerError(
    "model-load-failed",
    "The model-viewer asset could not be loaded.",
    { engine: "model-viewer", cause: event },
  ));
}

/** Releases native-viewer ownership after the document returns from handoff. */
function handleDocumentVisibilityChange(): void {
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

/** Covers browser back/forward restoration after Scene Viewer or Quick Look. */
function handlePageShow(): void {
  if (!modelViewerLeaseHeld) {
    return;
  }

  const status = modelViewerElement.value?.getAttribute("ar-status");

  if (status !== "session-started" && status !== "object-placed") {
    settleModelViewerSession("not-presenting");
  }
}

/** Tracks the provider engine so terminal element events can reconcile state. */
function handleEngineChange(engine: NuxtArEngineId | null): void {
  providerActiveEngine.value = engine;
  emit("engine-change", engine);
}

/** Captures registration readiness without requesting camera or external-viewer permission. */
watch(
  modelViewerRef,
  (adapter) => {
    ++modelViewerLaunchRevision;
    modelViewerElement.value = null;
    modelViewerAssetReady.value = false;

    if (!adapter) {
      refreshModelViewerCapability();
      return;
    }

    void adapter.whenReady()
      .then((element) => {
        if (modelViewerRef.value === adapter) {
          modelViewerElement.value = element;
          modelViewerAssetReady.value = Reflect.get(element, "loaded") === true;
          scheduleModelViewerCapabilityRefresh();
        }
      })
      .catch(error => emit("error", error));
  },
  { flush: "post" },
);

/** Invalidates stale readiness before changed model-viewer inputs can load. */
watch(
  () => modelViewerBindings.value.src,
  () => {
    modelViewerAssetReady.value = false;
    scheduleModelViewerCapabilityRefresh();
  },
);

/** AR configuration changes reuse the loaded asset but rerun mode selection. */
watch(
  () => [
    modelViewerBindings.value.iosSrc,
    modelViewerBindings.value["ios-src"],
    modelViewerBindings.value.ar,
    modelViewerBindings.value.arModes,
    modelViewerBindings.value["ar-modes"],
  ],
  () => scheduleModelViewerCapabilityRefresh(),
);

onMounted(() => {
  document.addEventListener("visibilitychange", handleDocumentVisibilityChange);
  window.addEventListener("focus", handlePageShow);
  window.addEventListener("pageshow", handlePageShow);
});

onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", handleDocumentVisibilityChange);
  window.removeEventListener("focus", handlePageShow);
  window.removeEventListener("pageshow", handlePageShow);

  if (modelViewerCapabilityTimer) {
    clearTimeout(modelViewerCapabilityTimer);
    modelViewerCapabilityTimer = null;
  }

  ++modelViewerLaunchRevision;
  // Route teardown cannot close an external viewer, but it must not deadlock
  // later managed experiences in this application process.
  releaseModelViewerLease();
});

/** Forwards the complete three-argument fallback notification. */
function handleFallbackReady(
  failedEngine: NuxtArEngineId,
  fallbackEngine: NuxtArEngineId,
  error: unknown,
): void {
  emit("fallback-ready", failedEngine, fallbackEngine, error);
}

defineExpose(exposedController);
</script>

<template>
  <NuxtArProvider
    :key="profileKey"
    ref="providerRef"
    :profile="profile"
    :auto-check="props.autoCheck"
    :auto-refresh="props.autoRefresh"
    :disabled="props.disabled"
    @capabilities="emit('capabilities', $event)"
    @state-change="emit('state-change', $event)"
    @engine-change="handleEngineChange"
    @launched="(engine, adapter) => emit('launched', engine, adapter)"
    @stopped="emit('stopped', $event)"
    @fallback-ready="handleFallbackReady"
    @error="emit('error', $event)"
  >
    <template v-slot:default="provider">
      <slot
        v-if="$slots.default"
        v-bind="provider"
      />
      <NuxtArFeaturePresentation
        v-else-if="props.ui"
        :controller="provider.controller"
        :state="provider.state"
        :capabilities="provider.capabilities"
        :engine-order="resolvedEngineOrder"
        :selection-mode="props.selectionMode"
        :auto-check="props.autoCheck"
        :disabled="props.disabled"
        :launch-disabled="isLaunchPending(provider.capabilities)"
        :pending-engines="pendingEngines"
        :labels="props.labels"
      />

      <component
        :is="webXrComponent"
        v-if="webXrComponent"
        ref="webXrRef"
        v-bind="webXrBindings"
        :auto-start="false"
      >
        <template v-slot:default="adapter">
          <slot
            name="webxr"
            v-bind="{ ...adapter, controller: provider.controller }"
          />
        </template>
      </component>

      <component
        :is="modelViewerComponent"
        v-if="modelViewerComponent"
        ref="modelViewerRef"
        v-bind="modelViewerBindings"
        @ar-status="handleModelViewerArStatus"
        @load="handleModelViewerLoad"
        @error="handleModelViewerError"
      >
        <slot name="model-viewer" />
      </component>

      <slot
        v-if="provider.activeEngine === 'fallback'"
        name="fallback"
        v-bind="provider"
      />
    </template>
  </NuxtArProvider>
</template>
