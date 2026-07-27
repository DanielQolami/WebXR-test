<script setup lang="ts">
import { useLoop, useTres } from "@tresjs/core";
import type { Camera } from "three";
import { MathUtils, Vector3 } from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { markRaw, onBeforeUnmount, onMounted, shallowRef, watch } from "vue";
import type { NuxtArOrbitControlsOptions } from "../../../types/model";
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

function configureControls(instance: OrbitControls): void {
  const configuration = props.options;
  const reduceAutomaticMotion =
    configuration.respectReducedMotion !== false &&
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  instance.enabled = props.enabled;
  instance.autoRotate = (configuration.autoRotate ?? false) && !reduceAutomaticMotion;
  instance.autoRotateSpeed = configuration.autoRotateSpeed ?? 2;
  instance.enableDamping = configuration.enableDamping ?? true;
  instance.dampingFactor = configuration.dampingFactor ?? 0.08;
  instance.enablePan = configuration.enablePan ?? false;
  instance.enableRotate = configuration.enableRotate ?? true;
  instance.enableZoom = configuration.enableZoom ?? true;
  instance.minDistance = configuration.minDistance ?? 0.5;
  instance.maxDistance = configuration.maxDistance ?? 12;
  instance.minPolarAngle = configuration.minPolarAngle ?? 0.25;
  instance.maxPolarAngle = configuration.maxPolarAngle ?? Math.PI - 0.2;
  instance.rotateSpeed = configuration.rotateSpeed ?? 0.75;
  instance.zoomSpeed = configuration.zoomSpeed ?? 0.85;
  instance.target.set(0, 0, 0);
  instance.update();
}

function disposeControls(): void {
  removeLoop?.();
  removeLoop = null;
  controls.value?.removeEventListener("change", handleControlsChange);
  controls.value?.stopListenToKeyEvents();
  controls.value?.dispose();
  controls.value = null;
  publishTransformState(false);
}

function createControls(activeCamera: Camera | undefined): void {
  disposeControls();

  if (!props.enabled || !activeCamera || !renderer.domElement) {
    return;
  }

  const instance = markRaw(new OrbitControls(activeCamera, renderer.domElement));
  configureControls(instance);
  instance.saveState();
  controls.value = instance;
  instance.addEventListener("change", handleControlsChange);
  publishTransformState(false);

  const loopSubscription = onBeforeRender(({ delta }) => {
    if (instance.enabled) {
      instance.update(delta);
    }
  });
  removeLoop = loopSubscription.off;
}

function reset(): void {
  transformPublishingSuspended = true;
  controls.value?.reset();
  transformPublishingSuspended = false;
  publishTransformState(false);
  invalidate();
}

/** Records a newly bounds-framed camera pose as the developer-visible home. */
function setHome(position: Vector3): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!activeCamera) {
    return;
  }

  activeCamera.position.copy(position);
  activeCamera.lookAt(0, 0, 0);

  if (instance) {
    transformPublishingSuspended = true;
    instance.target.set(0, 0, 0);
    instance.update();
    instance.saveState();
    transformPublishingSuspended = false;
    publishTransformState(false);
  }

  invalidate();
}

/** Rotates the preview camera for keyboard and button alternatives. */
function rotateBy(radians: number): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!instance || !activeCamera || !Number.isFinite(radians)) {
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

/** Dollies the preview camera within the configured OrbitControls limits. */
function zoomBy(factor: number): void {
  const instance = controls.value;
  const activeCamera = camera.value;

  if (!instance || !activeCamera || !Number.isFinite(factor) || factor <= 0) {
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

watch(
  camera,
  (activeCamera) => {
    createControls(activeCamera);
  },
);

watch(
  () => [props.enabled, props.options] as const,
  () => {
    if (!props.enabled) {
      disposeControls();
      return;
    }

    if (!controls.value) {
      createControls(camera.value);
      return;
    }

    configureControls(controls.value);
  },
  { deep: false },
);

onMounted(() => {
  createControls(camera.value);
});

onBeforeUnmount(disposeControls);

defineExpose({
  controls,
  reset,
  rotateBy,
  setHome,
  zoomBy,
});
</script>
