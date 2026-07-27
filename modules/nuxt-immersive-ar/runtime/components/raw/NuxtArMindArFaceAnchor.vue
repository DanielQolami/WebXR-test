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
import { nuxtArMindArFaceContextKey } from "./adapterContracts";
import type {
  NuxtArMindArAnchor,
  NuxtArMindArInstance,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import { dispatchRawListeners, normalizeRawAdapterError } from "./rawUtilities";

interface Props {
  landmarkIndex: number;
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
  listeners: () => ({}),
});
const emit = defineEmits<Emits>();

const injectedRoot = inject(nuxtArMindArFaceContextKey);

if (!injectedRoot) {
  throw new NuxtArCompatibilityError("mind-ar/face", ["NuxtArMindArFace parent"]);
}

const root = injectedRoot;

const anchor = shallowRef<NuxtArMindArAnchor | null>(null);
const group = computed(() => anchor.value?.group ?? null);

let cancelled = false;
let removeTrackingListener: (() => void) | null = null;
let visible = false;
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

/** Preserves exact upstream callback names while exposing idiomatic Vue aliases. */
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

/** Creates a face-landmark anchor and wires MindAR's original callbacks. */
async function initializeRevision(revision: number): Promise<NuxtArMindArAnchor> {
  const instance = await root.adapter.whenReady();

  if (!instance.addAnchor) {
    throw new NuxtArCompatibilityError("mind-ar/face", ["addAnchor"]);
  }

  const created = instance.addAnchor(props.landmarkIndex);
  ownerInstance = instance;

  if (cancelled || revision !== operationRevision) {
    removeFromOwner(created);
    ownerInstance = null;
    created.group?.parent?.remove?.(created.group);
    return created;
  }

  removeTrackingListener = root.registerTrackingCallback((update) => {
    const hasFace = typeof update === "object" &&
      update !== null &&
      "hasFace" in update &&
      update.hasFace === true;

    if (hasFace && !visible) {
      visible = true;
      forwardEvent("targetFound", created);
    }
    else if (!hasFace && visible) {
      visible = false;
      forwardEvent("targetLost", created);
    }

    if (hasFace) {
      forwardEvent("targetUpdate", update);
    }
  });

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

/** Restores upstream callbacks and detaches only the anchor group this child owns. */
function cleanup(): void {
  cancelled = true;
  operationRevision += 1;
  initializeTask = null;

  const current = anchor.value;

  if (!current) {
    ownerInstance = null;
    return;
  }

  removeTrackingListener?.();
  removeTrackingListener = null;
  visible = false;
  current.group?.parent?.remove?.(current.group);
  removeFromOwner(current);
  ownerInstance = null;
  anchor.value = null;
}

/** Recreates only the landmark anchor after its declarative identity changes. */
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
  () => [props.landmarkIndex, props.configure] as const,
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
