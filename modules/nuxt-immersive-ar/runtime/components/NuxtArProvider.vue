<script setup lang="ts">
import { watch } from "vue";
import type {
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
  NuxtArFeatureController,
  NuxtArFeatureState,
  NuxtArProfile,
} from "../types";
import { provideNuxtArController } from "../core";
import { useNuxtArController } from "../composables/useNuxtArController";
import NuxtArDevelopmentEngineBadge from "./features/internal/NuxtArDevelopmentEngineBadge.vue";

interface Props {
  /** A stable profile; remount the provider when replacing its engine strategies. */
  profile: NuxtArProfile;
  autoCheck?: boolean;
  autoRefresh?: boolean;
  disabled?: boolean;
}

interface SlotProps {
  controller: NuxtArFeatureController;
  state: NuxtArFeatureState;
  capabilities: NuxtArCapabilitySnapshot;
  activeEngine: NuxtArEngineId | null;
  activeAdapter: unknown;
}

const props = withDefaults(defineProps<Props>(), {
  autoCheck: true,
  autoRefresh: true,
  disabled: false,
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
  default?: (props: SlotProps) => unknown;
}>();

/** The provider owns one headless controller and all of its browser resources. */
const controller = useNuxtArController(props.profile, {
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: () => props.disabled,
  onCapabilities(snapshot) {
    emit("capabilities", snapshot);
  },
  onStateChange(state) {
    emit("state-change", state);
  },
  onEngineChange(engine) {
    emit("engine-change", engine);
  },
  onLaunched(engine, adapter) {
    emit("launched", engine, adapter);
  },
  onStopped(engine) {
    emit("stopped", engine);
  },
  onFallbackReady(failedEngine, fallbackEngine, error) {
    emit("fallback-ready", failedEngine, fallbackEngine, error);
  },
  onError(error) {
    emit("error", error);
  },
});

provideNuxtArController(controller);

watch(
  () => props.disabled,
  (disabled) => {
    if (disabled) {
      void controller.stop();
    }
  },
);

defineExpose(controller);
</script>

<template>
  <NuxtArDevelopmentEngineBadge :engine="controller.activeEngine.value" />

  <slot
    :controller="controller"
    :state="controller.state.value"
    :capabilities="controller.capabilities.value"
    :active-engine="controller.activeEngine.value"
    :active-adapter="controller.activeAdapter.value"
  />
</template>
