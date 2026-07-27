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

interface Props extends NuxtArFeatureComponentProps {
  autoRefresh?: boolean;
  imageTargetSrc?: string;
  targetIndex?: number;
  anchorBindings?: Readonly<Record<string, unknown>>;
  nftDescriptorsUrl?: string;
  nftBindings?: Readonly<Record<string, unknown>>;
}

interface RuntimeArConfig {
  engines: {
    mindAr: { enabled: boolean };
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
  imageTargetSrc: undefined,
  targetIndex: 0,
  anchorBindings: () => ({}),
  nftDescriptorsUrl: undefined,
  nftBindings: () => ({}),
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
  arjs?: (props: Record<string, unknown> & {
    controller: NuxtArFeatureController;
  }) => unknown;
  fallback?: (props: NuxtArFacadeSlotProps) => unknown;
}>();

const runtimeConfig = useRuntimeConfig().public.nuxtImmersiveAr as unknown as RuntimeArConfig;
const mindArEnabled = runtimeConfig.engines.mindAr.enabled;
const arJsEnabled = runtimeConfig.engines.arJs.enabled;
const mindArComponent = mindArEnabled ?
    resolveComponent("LazyNuxtArMindArImage") :
  null;
const mindArAnchorComponent = mindArEnabled ?
    resolveComponent("LazyNuxtArMindArImageAnchor") :
  null;
const arJsComponent = arJsEnabled ?
    resolveComponent("LazyNuxtArArJs") :
  null;
const arJsNftComponent = arJsEnabled ?
    resolveComponent("LazyNuxtArArJsNft") :
  null;
const mindArRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const arJsRef = shallowRef<NuxtArFacadeAdapter | null>(null);
const providerRef = shallowRef<NuxtArFeatureController | null>(null);
const mindArProbe = createNuxtArBrowserCapabilityProbe("mindar", mindArEnabled);
const arJsProbe = createNuxtArBrowserCapabilityProbe("arjs", arJsEnabled);

const resolvedEngineOrder = computed<readonly NuxtArEngineId[]>(() =>
  props.engineOrder ?? [
    ...(mindArEnabled ? ["mindar"] : []),
    ...(arJsEnabled ? ["arjs"] : []),
    "fallback",
  ],
);
const mindArBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "mindar"),
);
const arJsBindings = computed(() =>
  getFacadeEngineBinding(props.engineBindings, "arjs"),
);
const resolvedImageTargetSrc = computed(() => {
  const directBinding = mindArBindings.value.imageTargetSrc;
  const options = mindArBindings.value.options;
  const optionTarget = typeof options === "object" && options !== null ?
      Reflect.get(options, "imageTargetSrc") :
    undefined;

  return props.imageTargetSrc ??
    (typeof directBinding === "string" ? directBinding : undefined) ??
    (typeof optionTarget === "string" ? optionTarget : undefined);
});
const resolvedNftDescriptorsUrl = computed(() => {
  const bindingValue = props.nftBindings.descriptorsUrl;
  return props.nftDescriptorsUrl ??
    (typeof bindingValue === "string" ? bindingValue : undefined);
});

/** Validates target configuration before reporting MindAR as advisory-available. */
function checkMindAr(
  context: NuxtArCapabilityProbeContext,
): NuxtArCapabilityProbeResult | Promise<NuxtArCapabilityProbeResult> {
  if (!resolvedImageTargetSrc.value) {
    return createCapabilityResult(
      "mindar",
      "misconfigured",
      "invalid-configuration",
      "MindAR image tracking requires imageTargetSrc or an equivalent engine binding.",
    );
  }

  return mindArProbe(context);
}

/** Validates the three-file NFT descriptor base path before selecting AR.js. */
function checkArJs(
  context: NuxtArCapabilityProbeContext,
): NuxtArCapabilityProbeResult | Promise<NuxtArCapabilityProbeResult> {
  if (!resolvedNftDescriptorsUrl.value) {
    return createCapabilityResult(
      "arjs",
      "misconfigured",
      "invalid-configuration",
      "AR.js image tracking requires nftDescriptorsUrl or nftBindings.descriptorsUrl.",
    );
  }

  return arJsProbe(context);
}

const profile = computed(() => defineNuxtArProfile({
  id: "image-tracking",
  engineOrder: resolvedEngineOrder.value,
  engines: {
    mindar: createFacadeAdapterStrategy(
      "mindar",
      mindArRef,
      mindArEnabled,
      checkMindAr,
    ),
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
  imageTarget: resolvedImageTargetSrc.value,
  nftTarget: resolvedNftDescriptorsUrl.value,
  autoCheck: props.autoCheck,
  autoRefresh: props.autoRefresh,
  disabled: props.disabled,
}));
const exposedController = createFacadeControllerProxy(providerRef);
const pendingEngines = computed<readonly NuxtArEngineId[]>(() => [
  ...(
    mindArEnabled && !isFacadeAdapterReady(mindArRef.value) ?
        ["mindar" as const] :
        []
  ),
  ...(
    arJsEnabled && !isFacadeAdapterReady(arJsRef.value) ?
        ["arjs" as const] :
        []
  ),
]);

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
              :image-target-src="resolvedImageTargetSrc"
              :auto-start="false"
            >
              <template v-slot:default="adapter">
                <component
                  :is="mindArAnchorComponent"
                  v-if="mindArAnchorComponent && resolvedImageTargetSrc"
                  v-bind="props.anchorBindings"
                  :target-index="props.targetIndex"
                >
                  <template v-slot:default="anchor">
                    <slot
                      name="mindar"
                      v-bind="{
                        ...adapter,
                        ...anchor,
                        controller: provider.controller,
                      }"
                    />
                  </template>
                </component>
                <slot
                  v-else
                  name="mindar"
                  v-bind="{ ...adapter, controller: provider.controller }"
                />
              </template>
            </component>
          </div>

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
                <component
                  :is="arJsNftComponent"
                  v-if="arJsNftComponent && resolvedNftDescriptorsUrl"
                  v-bind="props.nftBindings"
                  :descriptors-url="resolvedNftDescriptorsUrl"
                >
                  <template v-slot:default="target">
                    <slot
                      name="arjs"
                      v-bind="{
                        ...adapter,
                        ...target,
                        controller: provider.controller,
                      }"
                    />
                  </template>
                </component>
                <slot
                  v-else
                  name="arjs"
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
                Image tracking is unavailable. Show a non-AR image or instructions here.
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
