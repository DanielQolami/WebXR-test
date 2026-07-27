<script setup lang="ts">
import { useRuntimeConfig } from "#imports";
import { computed, resolveComponent, shallowRef } from "vue";
import {
  createCapabilityResult,
  createNuxtArBrowserCapabilityProbe,
} from "../../core";
import { defineNuxtArProfile } from "../../composables/defineNuxtArProfile";
import type {
  NuxtArCapabilityProbeContext,
  NuxtArCapabilityProbeResult,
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

type MarkerType = "pattern" | "barcode" | "unknown" | "nft";

interface Props extends NuxtArFeatureComponentProps {
  autoRefresh?: boolean;
  markerType?: MarkerType;
  patternUrl?: string;
  barcodeValue?: number;
  descriptorsUrl?: string;
  markerBindings?: Readonly<Record<string, unknown>>;
}

interface RuntimeArConfig {
  engines: {
    arJs: { enabled: boolean };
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
  markerType: "unknown",
  patternUrl: undefined,
  barcodeValue: undefined,
  descriptorsUrl: undefined,
  markerBindings: () => ({}),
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
  arjs?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  marker?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  fallback?: (props: NuxtArFacadeSlotProps) => unknown;
}>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const arJsEnabled = runtimeConfig.engines.arJs.enabled;
const arJsComponent = arJsEnabled ?
    resolveComponent("LazyNuxtArArJs") :
  null;
const arJsMarkerComponent = arJsEnabled ?
    resolveComponent("LazyNuxtArArJsMarker") :
  null;
const arJsNftComponent = arJsEnabled ?
    resolveComponent("LazyNuxtArArJsNft") :
  null;
const arJsRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const providerRef = shallowRef<NuxtArFeatureController | null>(null);
const arJsProbe = createNuxtArBrowserCapabilityProbe("arjs", arJsEnabled);
const resolvedEngineOrder = computed<readonly NuxtArEngineId[]>(() =>
  props.engineOrder ?? [
    ...(arJsEnabled ? ["arjs"] : []),
    "fallback",
  ],
);
const arJsBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "arjs"),
);
const resolvedPatternUrl = computed(() => {
  const value = props.markerBindings.patternUrl;
  return props.patternUrl ?? (typeof value === "string" ? value : undefined);
});
const resolvedBarcodeValue = computed(() => {
  const value = props.markerBindings.barcodeValue;
  return props.barcodeValue ?? (typeof value === "number" ? value : undefined);
});
const resolvedDescriptorsUrl = computed(() => {
  const value = props.markerBindings.descriptorsUrl;
  return props.descriptorsUrl ?? (typeof value === "string" ? value : undefined);
});

/** Reports target configuration errors before a camera launch can be offered. */
function checkArJs(
  context: NuxtArCapabilityProbeContext,
): NuxtArCapabilityProbeResult | Promise<NuxtArCapabilityProbeResult> {
  if (props.markerType === "pattern" && !resolvedPatternUrl.value) {
    return createCapabilityResult(
      "arjs",
      "misconfigured",
      "invalid-configuration",
      "Pattern marker tracking requires patternUrl or markerBindings.patternUrl.",
    );
  }

  if (props.markerType === "barcode" && resolvedBarcodeValue.value === undefined) {
    return createCapabilityResult(
      "arjs",
      "misconfigured",
      "invalid-configuration",
      "Barcode marker tracking requires barcodeValue or markerBindings.barcodeValue.",
    );
  }

  if (props.markerType === "nft" && !resolvedDescriptorsUrl.value) {
    return createCapabilityResult(
      "arjs",
      "misconfigured",
      "invalid-configuration",
      "NFT marker tracking requires descriptorsUrl or markerBindings.descriptorsUrl.",
    );
  }

  return arJsProbe(context);
}

const profile = computed(() => defineNuxtArProfile({
  id: "marker-tracking",
  engineOrder: resolvedEngineOrder.value,
  engines: {
    arjs: createFacadeAdapterStrategy(
      "arjs",
      arJsRef,
      arJsEnabled,
      checkArJs,
    ),
    fallback: createFallbackStrategy(),
  },
}));
const profileKey = computed(() => JSON.stringify({
  order: resolvedEngineOrder.value,
  type: props.markerType,
  pattern: resolvedPatternUrl.value,
  barcode: resolvedBarcodeValue.value,
  nft: resolvedDescriptorsUrl.value,
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: props.disabled,
}));
const exposedController = createFacadeControllerProxy(providerRef);
const pendingEngines = computed<readonly NuxtArEngineId[]>(() =>
  arJsEnabled && !isFacadeAdapterReady(arJsRef.value) ?
      ["arjs"] :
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
            v-if="arJsEnabled"
            :class="[
              $style.engine,
              provider.activeEngine === 'arjs' ? $style.active : $style.inactive,
            ]"
          >
            <component
              :is="arJsComponent"
              ref="arJsRef"
              v-bind="arJsBindings"
              :auto-start="false"
            >
              <template v-slot:default="adapter">
                <slot
                  name="arjs"
                  v-bind="{ ...adapter, controller: provider.controller }"
                />

                <component
                  :is="arJsNftComponent"
                  v-if="arJsNftComponent && props.markerType === 'nft' && resolvedDescriptorsUrl"
                  v-bind="props.markerBindings"
                  :descriptors-url="resolvedDescriptorsUrl"
                >
                  <template v-slot:default="marker">
                    <slot
                      name="marker"
                      v-bind="{ ...marker, controller: provider.controller }"
                    />
                  </template>
                </component>

                <component
                  :is="arJsMarkerComponent"
                  v-else-if="arJsMarkerComponent && props.markerType !== 'nft'"
                  v-bind="props.markerBindings"
                  :type="props.markerType"
                  :pattern-url="resolvedPatternUrl"
                  :barcode-value="resolvedBarcodeValue"
                >
                  <template v-slot:default="marker">
                    <slot
                      name="marker"
                      v-bind="{ ...marker, controller: provider.controller }"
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
                Marker tracking is unavailable. Show marker setup help or a non-AR view here.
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
