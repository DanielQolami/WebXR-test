<script setup lang="ts">
import type { Group, Mesh } from "three";
import { Box3, DoubleSide, MathUtils, Matrix4, Sphere, Vector3 } from "three";
import { computed, nextTick, onMounted, shallowRef, watch } from "vue";
import type { NuxtArOrbitControlsOptions } from "../../../types/model";
import type { ArModelSlotProps } from "../../../webxr/roomTypes";
import { useArContext } from "../../../webxr/roomController";
import type { WebXrPlacementRuntimeOptions } from "../../../webxr/useWebXrPlacementRuntime";
import NuxtArDemoProduct from "./NuxtArDemoProduct.vue";
import NuxtArGlbModel from "./NuxtArGlbModel.vue";
import NuxtArOrbitControls from "./NuxtArOrbitControls.vue";
import NuxtArRoomWebXrRuntime from "./NuxtArRoomWebXrRuntime.vue";

interface Props {
  modelSrc: string;
  modelHeight: number;
  hasCustomModel: boolean;
  orbitControls: boolean | NuxtArOrbitControlsOptions;
  webXrEnabled: boolean;
  autoCheck: boolean;
  webXrBindings: Readonly<Record<string, unknown>>;
}

const props = defineProps<Props>();

defineSlots<{
  model?: (props: ArModelSlotProps) => unknown;
}>();

const { controller, runtime } = useArContext();
const placementRoot = shallowRef<Group | null>(null);
const rotationRoot = shallowRef<Group | null>(null);
const contentRoot = shallowRef<Group | null>(null);
const reticle = shallowRef<Mesh | null>(null);
const modelLoadFailed = shallowRef(false);
const orbitControlsRef = shallowRef<{
  reset(): void;
  rotateBy(radians: number): void;
  setHome(position: Vector3): void;
  zoomBy(factor: number): void;
} | null>(null);
const glbModelRef = shallowRef<{ recomputeBounds(): void } | null>(null);
const previewBoundsRadius = shallowRef(Math.max(0.01, props.modelHeight / 2));
const customPreviewOffset = shallowRef(new Vector3());
const customFloorOffset = shallowRef(new Vector3());
const desktopCenteringMatrix = new Matrix4();

const { sizes } = useTres();

const directionalLightPosition = new Vector3(1.5, 2.4, 1.2);
const normalizedModelHeight = computed(() => props.modelHeight);
const desktopCameraPosition = computed(() => {
  const verticalFov = MathUtils.degToRad(42);
  const horizontalFov = 2 * Math.atan(
    Math.tan(verticalFov / 2) * Math.max(sizes.aspectRatio.value, 0.1),
  );
  const limitingFov = Math.min(verticalFov, horizontalFov);
  const distance = previewBoundsRadius.value / Math.sin(limitingFov / 2) * 1.18;

  return new Vector3(0, 0, Math.max(distance, 0.1));
});
const cameraNear = computed(() =>
  Math.max(0.001, desktopCameraPosition.value.z - previewBoundsRadius.value * 2.5),
);
const cameraFar = computed(() =>
  Math.max(10, desktopCameraPosition.value.z + previewBoundsRadius.value * 5),
);
const orbitControlsEnabled = computed(() =>
  props.orbitControls !== false && !controller.isSessionActive.value,
);
const orbitControlsOptions = computed<NuxtArOrbitControlsOptions>(() =>
  typeof props.orbitControls === "object" ? props.orbitControls : {},
);
const isPreviewing = computed(() =>
  ["scanning", "previewing"].includes(controller.state.value.phase),
);

const webXrRuntimeOptions: WebXrPlacementRuntimeOptions = {
  enabled: computed(() => props.webXrEnabled),
  autoCheck: computed(() => props.autoCheck),
  webXrBindings: computed(() => props.webXrBindings),
  modelHeight: normalizedModelHeight,
  placementRoot,
  rotationRoot,
  reticle,
};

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

/** Reframes the preview from the loaded model's actual bounding sphere. */
function handleModelBounds(sphere: Sphere): void {
  previewBoundsRadius.value = Math.max(sphere.radius, 0.01);
  void nextTick(() => orbitControlsRef.value?.setHome(desktopCameraPosition.value));
}

/** Applies the custom graph's preview centre or room-placement floor pivot. */
function applyCustomContentOffset(): void {
  if (!props.hasCustomModel || !contentRoot.value) {
    return;
  }

  const offset = controller.isSessionActive.value ?
    customFloorOffset.value :
    customPreviewOffset.value;
  contentRoot.value.position.copy(offset);
  contentRoot.value.updateMatrixWorld(true);
}

/**
 * Keeps the bottom-pivoted room asset centered around the preview origin.
 * The WebXR runtime replaces this matrix with hit/anchor poses only while a
 * session is active, so floor placement remains a distinct transform.
 */
function applyDesktopCentering(): void {
  const root = placementRoot.value;

  if (!root || controller.isSessionActive.value) {
    return;
  }

  desktopCenteringMatrix.makeTranslation(0, -props.modelHeight / 2, 0);
  root.matrix.copy(desktopCenteringMatrix);
  root.matrixWorldNeedsUpdate = true;
  root.visible = true;
}

/** Measures custom slot content in its own local coordinates. */
function recomputeCustomBounds(): void {
  const content = contentRoot.value;

  if (!content) {
    return;
  }

  content.position.set(0, 0, 0);
  content.updateMatrixWorld(true);

  const worldBox = new Box3().setFromObject(content, true);

  if (worldBox.isEmpty()) {
    return;
  }

  const inverseWorld = new Matrix4().copy(content.matrixWorld).invert();
  const localBox = worldBox.clone().applyMatrix4(inverseWorld);
  const center = localBox.getCenter(new Vector3());

  customPreviewOffset.value = new Vector3(
    -center.x,
    props.modelHeight / 2 - center.y,
    -center.z,
  );
  customFloorOffset.value = new Vector3(
    -center.x,
    -localBox.min.y,
    -center.z,
  );
  handleModelBounds(localBox.getBoundingSphere(new Sphere()));
  applyCustomContentOffset();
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

function recenter(): void {
  orbitControlsRef.value?.reset();
}

/** Recomputes asset normalization and resets the preview camera target. */
function recomputeBounds(): void {
  if (props.hasCustomModel) {
    recomputeCustomBounds();
  }
  else {
    glbModelRef.value?.recomputeBounds();
  }

  recenter();
}

/** Rotates the desktop preview without changing the model's room-space yaw. */
function rotatePreviewBy(radians: number): void {
  orbitControlsRef.value?.rotateBy(radians);
}

/** Dollies the desktop preview without changing the placed model's scale. */
function zoomPreviewBy(factor: number): void {
  orbitControlsRef.value?.zoomBy(factor);
}

watch(
  sizes.aspectRatio,
  () => void nextTick(() => orbitControlsRef.value?.setHome(desktopCameraPosition.value)),
);

watch(controller.isSessionActive, applyCustomContentOffset);

watch(
  [placementRoot, controller.isSessionActive, () => props.modelHeight],
  applyDesktopCentering,
  { immediate: true },
);

watch(
  () => [props.hasCustomModel, props.modelHeight] as const,
  ([hasCustomModel]) => {
    if (hasCustomModel) {
      void nextTick(recomputeCustomBounds);
    }
  },
);

onMounted(() => {
  if (props.hasCustomModel) {
    void nextTick(recomputeCustomBounds);
  }
});

defineExpose({
  recenter,
  recomputeBounds,
  rotatePreviewBy,
  zoomPreviewBy,
});
</script>

<template>
  <TresPerspectiveCamera
    :position="desktopCameraPosition"
    :fov="42"
    :near="cameraNear"
    :far="cameraFar"
  />

  <TresHemisphereLight :args="['#ffffff', '#25344d', 1.65]" />
  <TresDirectionalLight
    :position="directionalLightPosition"
    :intensity="2.2"
  />

  <NuxtArOrbitControls
    ref="orbitControlsRef"
    :enabled="orbitControlsEnabled"
    :options="orbitControlsOptions"
  />

  <NuxtArRoomWebXrRuntime
    v-if="props.webXrEnabled"
    :options="webXrRuntimeOptions"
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
      <TresGroup ref="contentRoot">
        <slot
          v-if="props.hasCustomModel"
          name="model"
          :preview="isPreviewing"
          :target-height="props.modelHeight"
        />

        <NuxtArGlbModel
          v-else-if="props.modelSrc && !modelLoadFailed"
          ref="glbModelRef"
          :src="props.modelSrc"
          :target-height="props.modelHeight"
          @loaded="handleModelLoaded"
          @bounds="handleModelBounds"
          @error="handleModelError"
        />

        <!-- A procedural fallback distinguishes asset errors from XR failures. -->
        <NuxtArDemoProduct
          v-else
          :preview="isPreviewing"
        />
      </TresGroup>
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
