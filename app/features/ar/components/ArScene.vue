<script setup lang="ts">
import type { Group, Mesh } from "three";
import { DoubleSide, Vector3 } from "three";
import { computed, shallowRef, watch } from "vue";
import type { ArModelSlotProps } from "../types";
import { useArContext } from "../runtime/arController";
import { useWebXrPlacementRuntime } from "../runtime/useWebXrPlacementRuntime";
import DemoProduct from "./DemoProduct.vue";
import GlbModel from "./GlbModel.vue";

interface Props {
  modelSrc: string;
  modelHeight: number;
  hasCustomModel: boolean;
}

const props = defineProps<Props>();

defineSlots<{
  model?: (props: ArModelSlotProps) => unknown;
}>();

const { controller, runtime } = useArContext();
const placementRoot = shallowRef<Group | null>(null);
const rotationRoot = shallowRef<Group | null>(null);
const reticle = shallowRef<Mesh | null>(null);
const modelLoadFailed = shallowRef(false);

const desktopCameraPosition = new Vector3(0, 0, 5);
const directionalLightPosition = new Vector3(1.5, 2.4, 1.2);
const normalizedModelHeight = computed(() => props.modelHeight);
const isPreviewing = computed(() =>
  ["scanning", "previewing"].includes(controller.state.value.phase),
);

useWebXrPlacementRuntime({
  modelHeight: normalizedModelHeight,
  placementRoot,
  rotationRoot,
  reticle,
});

function describeModelError(error: unknown): string {
  if (error instanceof DOMException) {
    return `${error.name}: ${error.message}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown model-loading failure.";
}

function handleModelLoaded(): void {
  modelLoadFailed.value = false;
  runtime.setModelState({ status: "ready" });
}

function handleModelError(error: unknown): void {
  modelLoadFailed.value = true;
  runtime.setModelState({
    status: "error",
    message: `The GLB model could not be loaded: ${describeModelError(error)}`,
  });
}

watch(
  () => [props.modelSrc, props.hasCustomModel] as const,
  ([modelSrc, hasCustomModel]) => {
    modelLoadFailed.value = false;

    if (hasCustomModel || !modelSrc) {
      runtime.setModelState({ status: "ready" });
      return;
    }

    runtime.setModelState({ status: "loading" });
  },
  { immediate: true },
);
</script>

<template>
  <TresPerspectiveCamera
    :position="desktopCameraPosition"
    :fov="42"
    :near="0.01"
    :far="20"
  />

  <TresHemisphereLight :args="['#ffffff', '#25344d', 1.65]" />
  <TresDirectionalLight
    :position="directionalLightPosition"
    :intensity="2.2"
  />

  <!--
    PlacementRoot receives only hit/anchor matrices.
    RotationRoot receives only user yaw.
    The separation prevents XR pose updates from erasing user rotation.
  -->
  <TresGroup
    ref="placementRoot"
    :matrix-auto-update="false"
  >
    <TresGroup ref="rotationRoot">
      <slot
        v-if="props.hasCustomModel"
        name="model"
        :preview="isPreviewing"
        :target-height="props.modelHeight"
      />

      <GlbModel
        v-else-if="props.modelSrc && !modelLoadFailed"
        :src="props.modelSrc"
        :target-height="props.modelHeight"
        @loaded="handleModelLoaded"
        @error="handleModelError"
      />

      <!-- A procedural fallback distinguishes asset errors from XR failures. -->
      <DemoProduct
        v-else
        :preview="isPreviewing"
      />
    </TresGroup>
  </TresGroup>

  <TresMesh
    ref="reticle"
    :matrix-auto-update="false"
    :visible="false"
    :render-order="10"
  >
    <TresRingGeometry :args="[0.065, 0.09, 48]" />
    <TresMeshBasicMaterial
      color="#75f3c8"
      :side="DoubleSide"
      :transparent="true"
      :opacity="0.92"
      :depth-test="false"
      :depth-write="false"
    />
  </TresMesh>
</template>
