<script setup lang="ts">
import { useRuntimeConfig } from "#imports";
import { computed, resolveComponent, shallowRef } from "vue";
import { defineNuxtArProfile } from "../../composables/defineNuxtArProfile";
import type {
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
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
  isFacadeAdapterReady,
} from "./internal/featureFacadeUtilities";
import type {
  NuxtArFacadeAdapter,
  NuxtArFacadeSlotProps,
} from "./internal/featureFacadeUtilities";

interface Props extends NuxtArFeatureComponentProps {
  autoRefresh?: boolean;
  startGpsOnStart?: boolean;
}

interface RuntimeArConfig {
  engines: {
    locAr: { enabled: boolean };
  };
}

const props = withDefaults(defineProps<Props>(), {
  engineOrder: undefined,
  engineBindings: () => ({}),
  autoCheck: true,
  autoRefresh: true,
  selectionMode: "fallback",
  disabled: false,
  ui: true,
  labels: () => ({}),
  startGpsOnStart: true,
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
  default?: (props: NuxtArFacadeSlotProps) => unknown;
  locar?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  fallback?: (props: NuxtArFacadeSlotProps) => unknown;
}>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const locArEnabled = runtimeConfig.engines.locAr.enabled;
const locArComponent = locArEnabled ?
    resolveComponent("LazyNuxtArLocAr") :
  null;
const locArRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const providerRef = shallowRef<NuxtArFeatureController | null>(null);
const resolvedEngineOrder = computed<readonly NuxtArEngineId[]>(() =>
  props.engineOrder ?? [
    ...(locArEnabled ? ["locar"] : []),
    "fallback",
  ],
);
const locArBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "locar"),
);
const profile = computed(() => defineNuxtArProfile({
  id: "location-ar",
  engineOrder: resolvedEngineOrder.value,
  engines: {
    locar: createFacadeAdapterStrategy(
      "locar",
      locArRef,
      locArEnabled,
    ),
    fallback: createFallbackStrategy(),
  },
}));
const profileKey = computed(() => JSON.stringify({
  order: resolvedEngineOrder.value,
  startGpsOnStart: props.startGpsOnStart,
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: props.disabled,
}));
const exposedController = createFacadeControllerProxy(providerRef);
const pendingEngines = computed<readonly NuxtArEngineId[]>(() =>
  locArEnabled && !isFacadeAdapterReady(locArRef.value) ?
      ["locar"] :
      [],
);

/** Forwards the complete typed fallback event rather than collapsing its payload. */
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
    @engine-change="emit('engine-change', $event)"
    @launched="(engine, adapter) => emit('launched', engine, adapter)"
    @stopped="emit('stopped', $event)"
    @fallback-ready="handleFallbackReady"
    @error="emit('error', $event)"
  >
    <template v-slot:default="provider">
      <section :class="$style.feature">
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
          :launch-disabled="pendingEngines.length > 0"
          :pending-engines="pendingEngines"
          :labels="props.labels"
        />

        <div :class="$style.viewport">
          <div
            v-if="locArEnabled"
            :class="[
              $style.engine,
              provider.activeEngine === 'locar' ? $style.active : $style.inactive,
            ]"
          >
            <component
              :is="locArComponent"
              ref="locArRef"
              v-bind="locArBindings"
              :start-gps-on-start="props.startGpsOnStart"
              :auto-start="false"
            >
              <template v-slot:default="adapter">
                <slot
                  name="locar"
                  v-bind="{ ...adapter, controller: provider.controller }"
                />
              </template>
            </component>
          </div>

          <div
            v-if="provider.activeEngine === 'fallback'"
            :class="[$style.engine, $style.active]"
          >
            <slot
              name="fallback"
              v-bind="provider"
            >
              <p :class="$style.fallback">
                Location AR is unavailable. Show the same places in an accessible list or map here.
              </p>
            </slot>
          </div>
        </div>
      </section>
    </template>
  </NuxtArProvider>
</template>

<style module>
.feature {
  display: grid;
  gap: 0.75rem;
}

.viewport {
  position: relative;
  min-block-size: 18rem;
  overflow: hidden;
}

.engine {
  min-block-size: inherit;
}

.engine > :first-child {
  inline-size: 100%;
  min-block-size: inherit;
}

.active {
  position: relative;
  visibility: visible;
  pointer-events: auto;
}

.inactive {
  position: absolute;
  inset: 0;
  visibility: hidden;
  pointer-events: none;
}

.fallback {
  display: grid;
  min-block-size: inherit;
  margin: 0;
  place-items: center;
  padding: 1rem;
  text-align: center;
}
</style>
