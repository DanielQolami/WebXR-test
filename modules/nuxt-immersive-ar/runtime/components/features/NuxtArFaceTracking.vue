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
  landmarkIndex?: number | null;
  faceMesh?: boolean;
  anchorBindings?: Readonly<Record<string, unknown>>;
  meshBindings?: Readonly<Record<string, unknown>>;
}

interface RuntimeArConfig {
  engines: {
    mindAr: { enabled: boolean };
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
  landmarkIndex: 1,
  faceMesh: false,
  anchorBindings: () => ({}),
  meshBindings: () => ({}),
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
  mindar?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  anchor?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  mesh?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  fallback?: (props: NuxtArFacadeSlotProps) => unknown;
}>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const mindArEnabled = runtimeConfig.engines.mindAr.enabled;
const mindArComponent = mindArEnabled ?
    resolveComponent("LazyNuxtArMindArFace") :
  null;
const mindArAnchorComponent = mindArEnabled ?
    resolveComponent("LazyNuxtArMindArFaceAnchor") :
  null;
const mindArMeshComponent = mindArEnabled ?
    resolveComponent("LazyNuxtArMindArFaceMesh") :
  null;
const mindArRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const providerRef = shallowRef<NuxtArFeatureController | null>(null);
const resolvedEngineOrder = computed<readonly NuxtArEngineId[]>(() =>
  props.engineOrder ?? [
    ...(mindArEnabled ? ["mindar"] : []),
    "fallback",
  ],
);
const mindArBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "mindar"),
);
const profile = computed(() => defineNuxtArProfile({
  id: "face-tracking",
  engineOrder: resolvedEngineOrder.value,
  engines: {
    mindar: createFacadeAdapterStrategy(
      "mindar",
      mindArRef,
      mindArEnabled,
    ),
    fallback: createFallbackStrategy(),
  },
}));
const profileKey = computed(() => JSON.stringify({
  order: resolvedEngineOrder.value,
  landmarkIndex: props.landmarkIndex,
  faceMesh: props.faceMesh,
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: props.disabled,
}));
const exposedController = createFacadeControllerProxy(providerRef);
const pendingEngines = computed<readonly NuxtArEngineId[]>(() =>
  mindArEnabled && !isFacadeAdapterReady(mindArRef.value) ?
      ["mindar"] :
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
            v-if="mindArEnabled"
            :class="[
              $style.engine,
              provider.activeEngine === 'mindar' ? $style.active : $style.inactive,
            ]"
          >
            <component
              :is="mindArComponent"
              ref="mindArRef"
              v-bind="mindArBindings"
              :auto-start="false"
            >
              <template v-slot:default="adapter">
                <slot
                  name="mindar"
                  v-bind="{ ...adapter, controller: provider.controller }"
                />

                <component
                  :is="mindArAnchorComponent"
                  v-if="mindArAnchorComponent && props.landmarkIndex !== null"
                  v-bind="props.anchorBindings"
                  :landmark-index="props.landmarkIndex"
                >
                  <template v-slot:default="anchor">
                    <slot
                      name="anchor"
                      v-bind="{ ...anchor, controller: provider.controller }"
                    />
                  </template>
                </component>

                <component
                  :is="mindArMeshComponent"
                  v-if="mindArMeshComponent && props.faceMesh"
                  v-bind="props.meshBindings"
                >
                  <template v-slot:default="mesh">
                    <slot
                      name="mesh"
                      v-bind="{ ...mesh, controller: provider.controller }"
                    />
                  </template>
                </component>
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
                Face tracking is unavailable. Show a standard camera or non-AR effect here.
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
