<script setup lang="ts">
import {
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
  NuxtArMindArInstance,
  NuxtArObject3DLike,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import { dispatchRawListeners, normalizeRawAdapterError } from "./rawUtilities";

interface Props {
  addToScene?: boolean;
  listeners?: NuxtArRawEventListeners;
  configure?: (
    mesh: NuxtArObject3DLike,
    instance: NuxtArMindArInstance,
  ) => void | Promise<void>;
}

interface Emits {
  "ready": [mesh: NuxtArObject3DLike];
  "error": [error: Error];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  addToScene: true,
  listeners: () => ({}),
});
const emit = defineEmits<Emits>();

const injectedRoot = inject(nuxtArMindArFaceContextKey);

if (!injectedRoot) {
  throw new NuxtArCompatibilityError("mind-ar/face", ["NuxtArMindArFace parent"]);
}

const root = injectedRoot;

/** Face meshes are external scene objects and therefore remain shallow. */
const mesh = shallowRef<NuxtArObject3DLike | null>(null);
let cancelled = false;
let ownerInstance: NuxtArMindArInstance | null = null;
let operationRevision = 0;
let initializeTask: Promise<NuxtArObject3DLike> | null = null;

/** Removes an adapter-created face mesh from MindAR's public mesh collection. */
function removeFromOwner(created: NuxtArObject3DLike): void {
  const faceMeshes = ownerInstance?.faceMeshes;
  const index = faceMeshes?.indexOf(created) ?? -1;

  if (faceMeshes && index >= 0) {
    faceMeshes.splice(index, 1);
  }
}

/** Creates MindAR's canonical face mesh and optionally attaches it to its scene. */
async function initializeRevision(revision: number): Promise<NuxtArObject3DLike> {
  const instance = await root.adapter.whenReady();

  if (!instance.addFaceMesh) {
    throw new NuxtArCompatibilityError("mind-ar/face", ["addFaceMesh"]);
  }

  const created = instance.addFaceMesh();
  ownerInstance = instance;

  if (cancelled || revision !== operationRevision) {
    removeFromOwner(created);
    ownerInstance = null;
    return created;
  }

  if (props.addToScene) {
    instance.scene?.add?.(created);
  }

  mesh.value = created;
  await props.configure?.(created, instance);
  dispatchRawListeners(props.listeners, "ready", created);
  emit("raw-event", { name: "ready", payload: created });
  emit("ready", created);
  return created;
}

/** Deduplicates callers while allowing a prop change to invalidate stale work. */
function initialize(): Promise<NuxtArObject3DLike> {
  if (mesh.value) {
    return Promise.resolve(mesh.value);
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

/** Detaches the mesh but deliberately leaves geometry/material disposal to its consumer. */
function cleanup(): void {
  cancelled = true;
  operationRevision += 1;
  initializeTask = null;

  const current = mesh.value;

  if (current) {
    current.parent?.remove?.(current);
    removeFromOwner(current);
    ownerInstance = null;
    mesh.value = null;
  }

  ownerInstance = null;
}

/** Recreates the upstream mesh after its attachment/configuration props change. */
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
  () => [props.addToScene, props.configure] as const,
  () => void restart().catch(reportError),
);

defineExpose({
  mesh: readonly(mesh),
  whenReady: initialize,
  restart,
  dispose: cleanup,
});
</script>

<template>
  <slot
    :mesh="mesh"
    :when-ready="initialize"
    :restart="restart"
    :dispose="cleanup"
  />
</template>
