<script setup lang="ts">
import { computed } from "vue";
import type {
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
  NuxtArFeatureController,
  NuxtArFeatureLabels,
  NuxtArFeatureState,
} from "../../../types";

interface Props {
  controller: NuxtArFeatureController;
  state: NuxtArFeatureState;
  capabilities: NuxtArCapabilitySnapshot;
  engineOrder: readonly NuxtArEngineId[];
  selectionMode: "fallback" | "manual";
  autoCheck?: boolean;
  disabled: boolean;
  launchDisabled?: boolean;
  pendingEngines?: readonly NuxtArEngineId[];
  labels: NuxtArFeatureLabels;
}

const props = withDefaults(defineProps<Props>(), {
  autoCheck: true,
  launchDisabled: false,
  pendingEngines: () => [],
});

/** Human-readable state remains polite and non-visual-screen-reader friendly. */
const statusMessage = computed(() => {
  switch (props.state.status) {
    case "idle": {
      return "AR is ready to check or launch.";
    }
    case "checking": {
      return props.labels.checking ?? "Checking device support…";
    }
    case "ready": {
      return "Choose an AR action when you are ready.";
    }
    case "launching": {
      return `Starting ${props.state.engine}…`;
    }
    case "active": {
      return `${props.state.engine} is active.`;
    }
    case "stopping": {
      return `Stopping ${props.state.engine}…`;
    }
    case "fallback-ready": {
      return `${props.state.failedEngine} could not start. ${props.state.fallbackEngine} is ready as a fallback.`;
    }
    case "error": {
      return props.labels.error ?? "The AR experience could not start.";
    }
    default: {
      return "AR status changed.";
    }
  }
});

const isBusy = computed(() =>
  ["checking", "launching", "stopping"].includes(props.state.status) ||
  (props.autoCheck && props.capabilities.checkedAt === null),
);

/** Excludes known-invalid engines while retaining unknown advisory results. */
function canLaunchEngine(engine: NuxtArEngineId): boolean {
  const status = props.capabilities.engines[engine]?.status ?? "unknown";
  return status !== "unavailable" && status !== "misconfigured";
}

/** Handles an expected rejected action after the provider has emitted its typed error. */
function runAction(action: () => Promise<void>): void {
  void action().catch(() => {
    // Provider events and state carry the normalized error to the application.
  });
}
</script>

<template>
  <div :class="$style.panel">
    <p
      :class="$style.status"
      role="status"
      aria-live="polite"
    >
      {{ statusMessage }}
    </p>

    <div :class="$style.actions">
      <template v-if="props.state.status === 'active'">
        <button
          type="button"
          :disabled="props.disabled || isBusy"
          @click="runAction(props.controller.stop)"
        >
          {{ props.labels.stop ?? "Stop AR" }}
        </button>
      </template>

      <template v-else-if="props.state.status === 'fallback-ready'">
        <button
          type="button"
          :disabled="props.disabled || isBusy"
          @click="runAction(props.controller.launchFallback)"
        >
          {{ props.labels.fallback ?? `Use ${props.state.fallbackEngine}` }}
        </button>
        <button
          type="button"
          :disabled="props.disabled || isBusy"
          @click="runAction(props.controller.retry)"
        >
          {{ props.labels.retry ?? `Retry ${props.state.failedEngine}` }}
        </button>
      </template>

      <template v-else-if="props.selectionMode === 'manual'">
        <button
          v-for="engine in props.engineOrder"
          :key="engine"
          type="button"
          :disabled="props.disabled || props.pendingEngines.includes(engine) || isBusy || !canLaunchEngine(engine)"
          @click="runAction(() => props.controller.launchEngine(engine))"
        >
          {{ engine === "fallback" ? (props.labels.fallback ?? "Use fallback") : `Start ${engine}` }}
        </button>
      </template>

      <template v-else>
        <button
          type="button"
          :disabled="props.disabled || props.launchDisabled || isBusy"
          @click="runAction(props.controller.launch)"
        >
          {{ props.labels.launch ?? "Start AR" }}
        </button>
      </template>
    </div>
  </div>
</template>

<style module>
.panel {
  display: grid;
  gap: 0.75rem;
  align-content: start;
  padding: 1rem;
  border: 1px solid rgb(127 127 127 / 28%);
  border-radius: 0.75rem;
  background: Canvas;
  color: CanvasText;
}

.status {
  margin: 0;
  line-height: 1.5;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
}

.actions button {
  min-block-size: 2.75rem;
  padding: 0.625rem 0.9rem;
  border: 1px solid currentcolor;
  border-radius: 0.5rem;
  background: ButtonFace;
  color: ButtonText;
  font: inherit;
  cursor: pointer;
}

.actions button:focus-visible {
  outline: 3px solid Highlight;
  outline-offset: 2px;
}

.actions button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
</style>
