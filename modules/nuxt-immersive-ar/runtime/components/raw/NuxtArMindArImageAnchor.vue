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
import { nuxtArMindArImageContextKey } from "./adapterContracts";
import type {
  NuxtArMindArAnchor,
  NuxtArMindArInstance,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import { dispatchRawListeners, normalizeRawAdapterError } from "./rawUtilities";

interface Props {
  targetIndex: number;
  css?: boolean;
  listeners?: NuxtArRawEventListeners;
  configure?: (
    anchor: NuxtArMindArAnchor,
    instance: NuxtArMindArInstance,
  ) => void | Promise<void>;
}

interface Emits {
  "ready": [anchor: NuxtArMindArAnchor];
  "target-found": [anchor: NuxtArMindArAnchor];
  "target-lost": [anchor: NuxtArMindArAnchor];
  "target-update": [matrix: unknown];
  "error": [error: Error];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  css: false,
  listeners: () => ({}),
});
const emit = defineEmits<Emits>();

const injectedRoot = inject(nuxtArMindArImageContextKey);

if (!injectedRoot) {
  throw new NuxtArCompatibilityError("mind-ar/image", ["NuxtArMindArImage parent"]);
}

const root = injectedRoot;

/** Holds the upstream anchor without proxying its Three.js group. */
const anchor = shallowRef<NuxtArMindArAnchor | null>(null);
const group = computed(() => anchor.value?.cssGroup ?? anchor.value?.group ?? null);

let cancelled = false;
let originalFound: (() => void) | undefined;
let originalLost: (() => void) | undefined;
let originalUpdate: ((matrix: unknown) => void) | undefined;
let ownerInstance: NuxtArMindArInstance | null = null;
let operationRevision = 0;
let initializeTask: Promise<NuxtArMindArAnchor> | null = null;

/** Removes an adapter-created anchor from MindAR's public anchor collection. */
function removeFromOwner(created: NuxtArMindArAnchor): void {
  const anchors = ownerInstance?.anchors;
  const index = anchors?.indexOf(created) ?? -1;

  if (anchors && index >= 0) {
    anchors.splice(index, 1);
  }
}

/** Preserves exact MindAR callback names for listeners while offering Vue event aliases. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "targetFound": {
      emit("target-found", payload as NuxtArMindArAnchor);
      break;
    }
    case "targetLost": {
      emit("target-lost", payload as NuxtArMindArAnchor);
      break;
    }
    case "targetUpdate": {
      emit("target-update", payload);
      break;
    }
  }
}

/** Creates the requested CSS or WebGL anchor through MindAR's original method. */
async function initializeRevision(revision: number): Promise<NuxtArMindArAnchor> {
  const instance = await root.adapter.whenReady();
  const factory = props.css ? instance.addCSSAnchor : instance.addAnchor;

  if (!factory) {
    throw new NuxtArCompatibilityError("mind-ar/image", [
      props.css ? "addCSSAnchor" : "addAnchor",
    ]);
  }

  const created = factory.call(instance, props.targetIndex);
  ownerInstance = instance;

  if (cancelled || revision !== operationRevision) {
    removeFromOwner(created);
    ownerInstance = null;
    created.group?.parent?.remove?.(created.group);
    created.cssGroup?.parent?.remove?.(created.cssGroup);
    return created;
  }

  originalFound = created.onTargetFound;
  originalLost = created.onTargetLost;
  originalUpdate = created.onTargetUpdate;

  created.onTargetFound = () => {
    originalFound?.();
    forwardEvent("targetFound", created);
  };
  created.onTargetLost = () => {
    originalLost?.();
    forwardEvent("targetLost", created);
  };
  created.onTargetUpdate = (matrix: unknown) => {
    originalUpdate?.(matrix);
    forwardEvent("targetUpdate", matrix);
  };

  anchor.value = created;
  await props.configure?.(created, instance);
  dispatchRawListeners(props.listeners, "ready", created);
  emit("raw-event", { name: "ready", payload: created });
  emit("ready", created);
  return created;
}

/** Deduplicates callers while allowing a prop change to invalidate stale work. */
function initialize(): Promise<NuxtArMindArAnchor> {
  if (anchor.value) {
    return Promise.resolve(anchor.value);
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

/** Restores callbacks so removing a Vue child does not leave closures in the engine. */
function cleanup(): void {
  cancelled = true;
  operationRevision += 1;
  initializeTask = null;

  const current = anchor.value;

  if (!current) {
    ownerInstance = null;
    return;
  }

  current.onTargetFound = originalFound;
  current.onTargetLost = originalLost;
  current.onTargetUpdate = originalUpdate;
  current.group?.parent?.remove?.(current.group);
  current.cssGroup?.parent?.remove?.(current.cssGroup);
  removeFromOwner(current);
  ownerInstance = null;
  anchor.value = null;
}

/** Recreates only the anchor after a constructor-bound target prop changes. */
async function restart(): Promise<void> {
  cleanup();
  cancelled = false;
  await initialize();
}

/** Publishes asynchronous create/reconfigure failures through the raw contract. */
function reportError(cause: unknown): void {
  const error = normalizeRawAdapterError(cause);
  dispatchRawListeners(props.listeners, "error", error);
  emit("raw-event", { name: "error", payload: error });
  emit("error", error);
}

onMounted(() => {
  void initialize().catch(reportError);
});

onBeforeUnmount(cleanup);

watch(
  () => [props.targetIndex, props.css, props.configure] as const,
  () => void restart().catch(reportError),
);

defineExpose({
  anchor: readonly(anchor),
  group,
  whenReady: initialize,
  restart,
  dispose: cleanup,
});
</script>

<template>
  <slot
    :anchor="anchor"
    :group="group"
    :when-ready="initialize"
    :restart="restart"
    :dispose="cleanup"
  />
</template>
