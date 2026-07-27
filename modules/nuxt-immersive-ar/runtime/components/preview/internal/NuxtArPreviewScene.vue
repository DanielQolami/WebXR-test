<script setup lang="ts">
import type { Group, Object3D, PerspectiveCamera } from "three";
import { Box3, MathUtils, Sphere, Vector3 } from "three";
import { computed, nextTick, onMounted, shallowRef, watch } from "vue";
import type {
  NuxtArModel,
  NuxtArOrbitControlsOptions,
} from "../../../types";
import NuxtArPreviewAsset from "./NuxtArPreviewAsset.vue";
import NuxtArPreviewOrbitControls from "./NuxtArPreviewOrbitControls.vue";

interface Props {
  model: NuxtArModel;
  orbitControls: boolean | NuxtArOrbitControlsOptions;
  aspect: number;
  active: boolean;
  hasCustomModel: boolean;
}

interface BoundsPayload {
  box: Box3;
  sphere: Sphere;
}

interface OrbitControlsExpose {
  setHome(position: Vector3, target?: Vector3): void;
  recenter(): void;
  rotateBy(radians: number): void;
  zoomBy(factor: number): void;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  "loading": [];
  "loaded": [object: Object3D];
  "bounds": [payload: BoundsPayload];
  "error": [error: unknown];
  "preview-transform-change": [transformed: boolean];
}>();

defineSlots<{
  model?: (props: {
    descriptor: NuxtArModel;
    recomputeBounds: () => void;
  }) => unknown;
}>();

const centeringRoot = shallowRef<Group | null>(null);
const contentRoot = shallowRef<Group | null>(null);
const cameraRef = shallowRef<PerspectiveCamera | null>(null);
const controlsRef = shallowRef<OrbitControlsExpose | null>(null);
const boundsRadius = shallowRef(1);
const cameraPosition = shallowRef(new Vector3(0, 0, 3));
const cameraNear = shallowRef(0.01);
const cameraFar = shallowRef(100);
const directionalLightPosition = new Vector3(2, 3, 2);

const orbitEnabled = computed(() =>
  props.active && props.orbitControls !== false,
);
const orbitOptions = computed<NuxtArOrbitControlsOptions>(() =>
  typeof props.orbitControls === "object" ? props.orbitControls : {},
);

/** Frames a sphere for the tighter vertical or horizontal camera field of view. */
function frameCamera(radius: number): void {
  const safeRadius = Math.max(radius, 0.01);
  const verticalFov = MathUtils.degToRad(42);
  const horizontalFov = 2 * Math.atan(
    Math.tan(verticalFov / 2) * Math.max(props.aspect, 0.1),
  );
  const limitingFov = Math.min(verticalFov, horizontalFov);
  const distance = safeRadius / Math.sin(limitingFov / 2) * 1.18;
  const position = new Vector3(0, 0, distance);

  boundsRadius.value = safeRadius;
  cameraPosition.value = position;
  cameraNear.value = Math.max(0.001, distance - safeRadius * 2.5);
  cameraFar.value = Math.max(10, distance + safeRadius * 5);

  const camera = cameraRef.value;

  if (camera) {
    camera.near = cameraNear.value;
    camera.far = cameraFar.value;
    camera.updateProjectionMatrix();
  }

  controlsRef.value?.setHome(position);
}

/** Re-centres current animated/custom geometry and computes a new camera frame. */
function recomputeBounds(): void {
  const center = centeringRoot.value;
  const content = contentRoot.value;

  if (!center || !content) {
    return;
  }

  center.position.set(0, 0, 0);
  center.updateMatrixWorld(true);

  const box = new Box3().setFromObject(content);

  if (box.isEmpty()) {
    return;
  }

  const boundsCenter = box.getCenter(new Vector3());
  const sphere = box.getBoundingSphere(new Sphere());
  const centeringOffset = boundsCenter.clone().multiplyScalar(-1);
  const centeredBox = box.clone().translate(centeringOffset);
  const centeredSphere = sphere.clone();
  centeredSphere.center.add(centeringOffset);
  center.position.copy(centeringOffset);
  center.updateMatrixWorld(true);
  frameCamera(sphere.radius);
  emit("bounds", {
    box: centeredBox,
    sphere: centeredSphere,
  });
}

/** Reframes without repeating the more expensive object traversal. */
function recenter(): void {
  frameCamera(boundsRadius.value);
  controlsRef.value?.recenter();
}

/** Provides keyboard and button rotation as an OrbitControls alternative. */
function rotateBy(radians: number): void {
  controlsRef.value?.rotateBy(radians);
}

/** Provides keyboard and button dolly as an OrbitControls alternative. */
function zoomBy(factor: number): void {
  controlsRef.value?.zoomBy(factor);
}

/** Defers traversal until TresJS has attached the loaded primitive to its group. */
function handleLoaded(object: Object3D): void {
  emit("loaded", object);
  void nextTick(recomputeBounds);
}

watch(
  () => props.aspect,
  () => frameCamera(boundsRadius.value),
);

onMounted(() => {
  if (props.hasCustomModel) {
    void nextTick(recomputeBounds);
  }
});

defineExpose({
  recenter,
  recomputeBounds,
  rotateBy,
  zoomBy,
});
</script>

<template>
  <TresPerspectiveCamera
    ref="cameraRef"
    :position="cameraPosition"
    :fov="42"
    :near="cameraNear"
    :far="cameraFar"
  />

  <TresHemisphereLight :args="['#ffffff', '#243044', 1.7]" />
  <TresDirectionalLight
    :position="directionalLightPosition"
    :intensity="2.1"
  />

  <NuxtArPreviewOrbitControls
    ref="controlsRef"
    :enabled="orbitEnabled"
    :options="orbitOptions"
    @transformed-change="emit('preview-transform-change', $event)"
  />

  <TresGroup ref="centeringRoot">
    <TresGroup ref="contentRoot">
      <slot
        v-if="props.hasCustomModel"
        name="model"
        :descriptor="props.model"
        :recompute-bounds="recomputeBounds"
      />
      <NuxtArPreviewAsset
        v-else
        :model="props.model"
        @loading="emit('loading')"
        @loaded="handleLoaded"
        @error="emit('error', $event)"
      />
    </TresGroup>
  </TresGroup>
</template>
