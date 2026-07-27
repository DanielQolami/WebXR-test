<script setup lang="ts">
import { useLoop, useTres } from "@tresjs/core";
import type { Camera } from "three";
import { MathUtils, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { markRaw, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import type { NuxtArOrbitControlsOptions } from "../../../types";
import { isOrbitControlsTransformed } from "../../internal/orbitControlsState";

interface Props {
  enabled?: boolean;
  options?: NuxtArOrbitControlsOptions;
}

const props = withDefaults(defineProps<Props>(), {
  enabled: true,
  options: () => ({}),
});
const emit = defineEmits<{
  "transformed-change": [transformed: boolean];
}>();

const { camera, invalidate, renderer } = useTres();
const { onBeforeRender } = useLoop();
const controls = shallowRef<OrbitControls | null>(null);

let removeLoop: (() => void) | null = null;
let lastPublishedTransformState = false;
let transformPublishingSuspended = false;

/** Publishes only Boolean boundary changes instead of reactive camera frames. */
function publishTransformState(forcedState?: boolean): void {
  if (transformPublishingSuspended) {
    return;
  }

  const instance = controls.value;
  const transformed = forcedState ?? (
    instance ? isOrbitControlsTransformed(instance) : false
  );

  if (transformed === lastPublishedTransformState) {
    return;
  }

  lastPublishedTransformState = transformed;
  emit("transformed-change", transformed);
}

/** Invalidates on control motion and updates the low-frequency reset state. */
function handleControlsChange(): void {
  invalidate();
  publishTransformState();
}

/** Applies public options without introducing a second controls dependency. */
function configureControls(instance: OrbitControls): void {
  const options = props.options;
  const reduceAutomaticMotion =
    options.respectReducedMotion !== false &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  instance.autoRotate = (options.autoRotate ?? false) && !reduceAutomaticMotion;
  instance.autoRotateSpeed = options.autoRotateSpeed ?? 2;
  instance.enableDamping = options.enableDamping ?? true;
  instance.dampingFactor = options.dampingFactor ?? 0.08;
  instance.enablePan = options.enablePan ?? false;
  instance.enableRotate = options.enableRotate ?? true;
  instance.enableZoom = options.enableZoom ?? true;
  instance.minDistance = options.minDistance ?? 0.05;
  instance.maxDistance = options.maxDistance ?? 100;
  instance.minPolarAngle = options.minPolarAngle ?? 0.05;
  instance.maxPolarAngle = options.maxPolarAngle ?? Math.PI - 0.05;
  instance.rotateSpeed = options.rotateSpeed ?? 0.75;
  instance.zoomSpeed = options.zoomSpeed ?? 0.85;
  instance.update();
  invalidate();
}

/** Removes listeners, loop hooks, and the controls instance when disabled. */
function disposeControls(): void {
  removeLoop?.();
  removeLoop = null;
  controls.value?.removeEventListener("change", handleControlsChange);
  controls.value?.dispose();
  controls.value = null;
  publishTransformState(false);
}

/** Creates controls only for an active preview camera and connected canvas. */
function createControls(activeCamera: Camera | undefined): void {
  disposeControls();

  if (!props.enabled || !activeCamera || !renderer.domElement) {
    return;
  }

  const instance = markRaw(new OrbitControls(activeCamera, renderer.domElement));
  instance.target.set(0, 0, 0);
  configureControls(instance);
  instance.saveState();
  controls.value = instance;
  instance.addEventListener("change", handleControlsChange);
  publishTransformState(false);

  const loopSubscription = onBeforeRender(({ delta }) => {
    if (instance.update(delta) || instance.autoRotate) {
      invalidate();
    }
  });
  removeLoop = loopSubscription.off;
}

/** Reframes the camera and records that pose as the accessible reset position. */
function setHome(position: Vector3, target = new Vector3()): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!activeCamera) {
    return;
  }

  activeCamera.position.copy(position);
  activeCamera.lookAt(target);

  if (instance) {
    transformPublishingSuspended = true;
    instance.target.copy(target);
    instance.update();
    instance.saveState();
    transformPublishingSuspended = false;
    publishTransformState(false);
  }

  invalidate();
}

/** Resets pointer and keyboard changes to the latest bounds-derived frame. */
function recenter(): void {
  transformPublishingSuspended = true;
  controls.value?.reset();
  transformPublishingSuspended = false;
  publishTransformState(false);
  invalidate();
}

/** Rotates the camera around the model for keyboard/button alternatives. */
function rotateBy(radians: number): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!instance || !activeCamera) {
    return;
  }

  const offset = activeCamera.position.clone().sub(instance.target);
  offset.applyAxisAngle(new Vector3(0, 1, 0), radians);
  activeCamera.position.copy(instance.target).add(offset);
  activeCamera.lookAt(instance.target);
  instance.update();
  publishTransformState();
  invalidate();
}

/** Moves the camera within OrbitControls distance limits for zoom buttons. */
function zoomBy(factor: number): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!instance || !activeCamera || factor <= 0) {
    return;
  }

  const offset = activeCamera.position.clone().sub(instance.target);
  const distance = MathUtils.clamp(
    offset.length() * factor,
    instance.minDistance,
    instance.maxDistance,
  );

  if (offset.lengthSq() <= Number.EPSILON) {
    offset.set(0, 0, 1);
  }

  offset.setLength(distance);
  activeCamera.position.copy(instance.target).add(offset);
  activeCamera.lookAt(instance.target);
  instance.update();
  publishTransformState();
  invalidate();
}

watch(camera, createControls);

watch(
  () => props.enabled,
  () => createControls(camera.value),
);

watch(
  () => props.options,
  () => {
    if (controls.value) {
      configureControls(controls.value);
    }
  },
  { deep: true },
);

onMounted(() => createControls(camera.value));
onBeforeUnmount(disposeControls);

defineExpose({
  controls,
  setHome,
  recenter,
  rotateBy,
  zoomBy,
});
</script>

<template>
  <!-- The false branch satisfies Vue's render contract without adding a scene node. -->
  <TresGroup v-if="false" />
</template>
