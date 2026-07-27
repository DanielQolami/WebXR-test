<script setup lang="ts">
import {
  computed,
  inject,
  onBeforeUnmount,
  onMounted,
  readonly,
  shallowRef,
  watch,
} from "vue";
import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import { nuxtArLocArContextKey } from "./adapterContracts";
import type {
  NuxtArLocArManager,
  NuxtArObject3DLike,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import { dispatchRawListeners, normalizeRawAdapterError } from "./rawUtilities";

interface Props {
  object: NuxtArObject3DLike;
  longitude: number;
  latitude: number;
  elevation?: number;
  properties?: Record<string, unknown>;
  listeners?: NuxtArRawEventListeners;
  configure?: (
    object: NuxtArObject3DLike,
    manager: NuxtArLocArManager,
  ) => void | Promise<void>;
}

interface Emits {
  "ready": [object: NuxtArObject3DLike];
  "placed": [object: NuxtArObject3DLike];
  "error": [error: Error];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  elevation: undefined,
  properties: undefined,
  listeners: () => ({}),
});
const emit = defineEmits<Emits>();

const injectedRoot = inject(nuxtArLocArContextKey);

if (!injectedRoot) {
  throw new NuxtArCompatibilityError("locar", ["NuxtArLocAr parent"]);
}

const root = injectedRoot;

/** Tracks only attachment ownership; the developer retains the raw Three.js object. */
const manager = shallowRef<NuxtArLocArManager | null>(null);
const ready = shallowRef(false);
let cancelled = false;
let placedObject: NuxtArObject3DLike | null = null;
let operationRevision = 0;
let initializeTask: Promise<NuxtArObject3DLike> | null = null;
let cancelInitialLocationWait: (() => void) | null = null;

/** Waits for LocAR to establish its world origin without polling or requesting permission. */
function waitForInitialLocation(currentManager: NuxtArLocArManager): Promise<void> {
  if (!currentManager.getLastKnownLocation || !currentManager.on || !currentManager.off) {
    return Promise.reject(new NuxtArCompatibilityError("locar", [
      "LocAR.getLastKnownLocation/on/off",
    ]));
  }

  if (currentManager.getLastKnownLocation()) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false;

    function finish(callback: () => void): void {
      if (settled) {
        return;
      }

      settled = true;
      currentManager.off?.("gpsupdate", handleGpsUpdate);
      currentManager.off?.("gpserror", handleGpsError);
      cancelInitialLocationWait = null;
      callback();
    }

    function handleGpsUpdate(): void {
      finish(resolve);
    }

    function handleGpsError(payload: unknown): void {
      const details = typeof payload === "object" && payload !== null ?
        payload as Readonly<Record<string, unknown>> :
          {};
      const message = typeof details.message === "string" ?
        details.message :
        "LocAR could not establish an initial GPS position.";
      finish(() => reject(new Error(message, { cause: payload })));
    }

    currentManager.on?.("gpsupdate", handleGpsUpdate);
    currentManager.on?.("gpserror", handleGpsError);
    cancelInitialLocationWait = () => finish(resolve);
  });
}

/** Adds the object at geographic coordinates after the parent starts successfully. */
async function initializeRevision(revision: number): Promise<NuxtArObject3DLike> {
  const currentManager = await root.whenManagerReady();

  if (cancelled || revision !== operationRevision) {
    return props.object;
  }

  if (!currentManager.add) {
    throw new NuxtArCompatibilityError("locar", ["LocAR.add"]);
  }

  manager.value = currentManager;
  await waitForInitialLocation(currentManager);

  if (cancelled || revision !== operationRevision) {
    return props.object;
  }

  const object = props.object;
  placedObject = object;
  currentManager.add(
    object,
    props.longitude,
    props.latitude,
    props.elevation,
    props.properties,
  );
  await props.configure?.(object, currentManager);

  if (cancelled || revision !== operationRevision) {
    return object;
  }

  ready.value = true;
  dispatchRawListeners(props.listeners, "ready", object);
  emit("raw-event", { name: "ready", payload: object });
  emit("ready", object);
  dispatchRawListeners(props.listeners, "placed", object);
  emit("raw-event", { name: "placed", payload: object });
  emit("placed", object);
  return object;
}

/** Deduplicates placement callers while invalidating stale coordinate work. */
function initialize(): Promise<NuxtArObject3DLike> {
  if (ready.value) {
    return Promise.resolve(props.object);
  }

  if (initializeTask) {
    return initializeTask;
  }

  const revision = operationRevision;
  const task = initializeRevision(revision).finally(() => {
    if (initializeTask === task) {
      initializeTask = null;
    }
  });
  initializeTask = task;
  return task;
}

/** Detaches the object without disposing developer-owned geometry, material, or texture data. */
function dispose(): void {
  cancelled = true;
  operationRevision += 1;
  cancelInitialLocationWait?.();
  cancelInitialLocationWait = null;
  initializeTask = null;
  placedObject?.parent?.remove?.(placedObject);
  placedObject = null;
  manager.value = null;
  ready.value = false;
}

/** Repositions the same object after its declarative coordinates change. */
async function restart(): Promise<void> {
  dispose();
  cancelled = false;
  await initialize();
}

/** Publishes initialization and reactive replacement failures consistently. */
function reportError(cause: unknown): void {
  const error = normalizeRawAdapterError(cause);
  dispatchRawListeners(props.listeners, "error", error);
  emit("raw-event", { name: "error", payload: error });
  emit("error", error);
}

onMounted(() => {
  cancelled = false;
  void initialize().catch(reportError);
});

onBeforeUnmount(dispose);

watch(
  () => [
    props.object,
    props.longitude,
    props.latitude,
    props.elevation,
    props.properties,
  ] as const,
  () => void restart().catch(reportError),
);

/**
 * Parent restart reconstructs both the raw instance and its LocAR manager.
 * Invalidate placement work immediately so the borrowed object cannot remain
 * attached to the retired scene, then place it again once the new manager exists.
 */
watch(
  () => root.adapter.instance.value,
  (currentInstance, previousInstance) => {
    const currentManager = currentInstance?.locar ?? null;
    const previousManager = previousInstance?.locar ?? null;

    if (currentManager === previousManager || manager.value === currentManager) {
      return;
    }

    if (!currentManager) {
      dispose();
      return;
    }

    void restart().catch(reportError);
  },
  { flush: "sync" },
);

/** Keeps the exposed borrowed object reactive when the declarative prop is replaced. */
const object = computed(() => props.object);

defineExpose({
  object,
  manager: readonly(manager),
  ready: readonly(ready),
  whenReady: initialize,
  restart,
  dispose,
});
</script>

<template>
  <slot
    :object="props.object"
    :manager="manager"
    :ready="ready"
    :when-ready="initialize"
    :restart="restart"
    :dispose="dispose"
  />
</template>
