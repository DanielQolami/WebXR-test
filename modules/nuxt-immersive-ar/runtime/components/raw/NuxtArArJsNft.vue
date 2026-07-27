<script setup lang="ts">
import {
  computed,
  watch,
} from "vue";
import type {
  NuxtArArJsInstance,
  NuxtArArJsMarkerControls,
  NuxtArArJsMarkerOptions,
  NuxtArObject3DLike,
  NuxtArRawEvent,
  NuxtArRawEventListeners,
} from "./adapterContracts";
import { dispatchRawListeners } from "./rawUtilities";
import { useNuxtArArJsMarkerAdapter } from "./useArJsMarkerAdapter";

interface Props {
  descriptorsUrl: string;
  options?: NuxtArArJsMarkerOptions;
  listeners?: NuxtArRawEventListeners;
  configure?: (
    controls: NuxtArArJsMarkerControls,
    object: NuxtArObject3DLike,
    root: NuxtArArJsInstance,
  ) => void | Promise<void>;
  object?: NuxtArObject3DLike | null;
  addToScene?: boolean;
  size?: number;
  minConfidence?: number;
  changeMatrixMode?: NuxtArArJsMarkerOptions["changeMatrixMode"];
}

interface Emits {
  "ready": [controls: NuxtArArJsMarkerControls];
  "marker-found": [payload: unknown];
  "marker-lost": [payload: unknown];
  "error": [error: Error];
  "raw-event": [event: NuxtArRawEvent];
}

const props = withDefaults(defineProps<Props>(), {
  options: () => ({}),
  listeners: () => ({}),
  object: null,
  addToScene: true,
  size: undefined,
  minConfidence: undefined,
  changeMatrixMode: undefined,
});
const emit = defineEmits<Emits>();

/** Forces NFT mode while retaining every newer marker-control option. */
function createOptions(): NuxtArArJsMarkerOptions {
  const options: NuxtArArJsMarkerOptions = {
    ...props.options,
    type: "nft",
    descriptorsUrl: props.descriptorsUrl,
  };
  const convenience: Readonly<Record<string, unknown>> = {
    size: props.size,
    minConfidence: props.minConfidence,
    changeMatrixMode: props.changeMatrixMode,
  };

  for (const [name, value] of Object.entries(convenience)) {
    if (value !== undefined) {
      options[name] = value;
    }
  }

  return options;
}

/** Preserves AR.js event payloads while exposing standard Vue event spelling. */
function forwardEvent(name: string, payload: unknown): void {
  dispatchRawListeners(props.listeners, name, payload);
  emit("raw-event", { name, payload });

  switch (name) {
    case "ready": {
      emit("ready", payload as NuxtArArJsMarkerControls);
      break;
    }
    case "markerFound": {
      emit("marker-found", payload);
      break;
    }
    case "markerLost": {
      emit("marker-lost", payload);
      break;
    }
    case "error": {
      emit("error", payload as Error);
      break;
    }
  }
}

const marker = useNuxtArArJsMarkerAdapter({
  object: () => props.object,
  options: createOptions,
  addToScene: () => props.addToScene,
  configure: () => props.configure,
  onEvent: forwardEvent,
});

const slotProps = computed(() => ({
  ...marker,
  currentControls: marker.controls.value,
  currentObject: marker.object.value,
  isVisible: marker.visible.value,
  currentError: marker.error.value,
}));

watch(
  () => [
    props.options,
    props.descriptorsUrl,
    props.object,
    props.addToScene,
    props.size,
    props.minConfidence,
    props.changeMatrixMode,
  ] as const,
  () => void marker.restart().catch(() => {
    // The marker error ref and raw error event already expose restart failures.
  }),
);

defineExpose(marker);
</script>

<template>
  <slot v-bind="slotProps" />
</template>
