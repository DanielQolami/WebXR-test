<script setup lang="ts">
import {
  nextTick,
  onBeforeUnmount,
  onMounted,
  readonly,
  shallowRef,
  useAttrs,
  useSlots,
} from "vue";
import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import { loadModelViewer } from "../../loaders/modelViewer";
import type {
  ModelViewerElement,
  NuxtArModelViewerConstructor,
} from "../../loaders/modelViewer";
import { ModelViewerRoot } from "./modelViewerRoot";

defineOptions({ inheritAttrs: false });

// Fixed names improve Volar discoverability while the index signature keeps
// dynamic hotspots and future upstream slots lossless.
defineSlots<{
  "default"?: () => unknown;
  "ar-button"?: () => unknown;
  "canvas"?: () => unknown;
  "exit-webxr-ar-button"?: () => unknown;
  "finger0"?: () => unknown;
  "finger1"?: () => unknown;
  "interaction-prompt"?: () => unknown;
  "pan-target"?: () => unknown;
  "poster"?: () => unknown;
  "progress-bar"?: () => unknown;
  [name: string]: (() => unknown) | undefined;
}>();

const attrs = useAttrs();
const slots = useSlots();

/** Holds the exact custom element so consumers can access all current and future APIs. */
const element = shallowRef<ModelViewerElement | null>(null);

/** Holds the registered constructor for static APIs and advanced integrations. */
const constructor = shallowRef<NuxtArModelViewerConstructor | null>(null);

/** Exposes registration failures without declaring emits that could filter element listeners. */
const error = shallowRef<Error | null>(null);

let loadTask: Promise<ModelViewerElement> | null = null;

/** Receives the real DOM root from the private lossless render bridge. */
function setElement(value: HTMLElement | null): void {
  element.value = value as ModelViewerElement | null;
}

/** Loads and registers model-viewer without consuming or translating element bindings. */
async function whenReady(): Promise<ModelViewerElement> {
  if (element.value && constructor.value) {
    return element.value;
  }

  if (loadTask) {
    return loadTask;
  }

  loadTask = (async () => {
    const loaded = await loadModelViewer();
    constructor.value = loaded.constructor;
    error.value = null;
    await nextTick();

    const current = element.value;

    if (!current) {
      throw new NuxtArCompatibilityError("@google/model-viewer", [
        "connected model-viewer element",
      ]);
    }

    return current;
  })().finally(() => {
    loadTask = null;
  });

  return loadTask;
}

onMounted(() => {
  void whenReady().catch((cause) => {
    if (cause instanceof Error) {
      error.value = cause;
    }
    else {
      error.value = new Error("model-viewer failed to register.");
    }
  });
});

onBeforeUnmount(() => {
  element.value = null;
  constructor.value = null;
  error.value = null;
});

defineExpose({
  element: readonly(element),
  constructor: readonly(constructor),
  error: readonly(error),
  whenReady,
});
</script>

<template>
  <ModelViewerRoot
    v-bind="attrs"
    :source-slots="slots"
    :on-element="setElement"
  />
</template>
