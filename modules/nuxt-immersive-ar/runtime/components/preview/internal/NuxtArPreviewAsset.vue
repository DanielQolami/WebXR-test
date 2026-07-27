<script setup lang="ts">
import type { Material, Object3D } from "three";
import { Box3, Mesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { onBeforeUnmount, shallowRef, watch } from "vue";
import { resolveNuxtArModelScale } from "../../../core/modelDimensions";
import type { NuxtArModel } from "../../../types";

interface Props {
  model: NuxtArModel;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  loading: [];
  loaded: [object: Object3D];
  error: [error: unknown];
}>();

/** The loader owns this graph; Vue intentionally never deep-proxies Three.js objects. */
const object = shallowRef<Object3D | null>(null);
const loader = new GLTFLoader();

let loadRevision = 0;

/** Releases textures and materials owned by one discarded GLB scene. */
function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) {
      value.dispose();
    }
  }

  material.dispose();
}

/** Releases only the model graph loaded by this component. */
function disposeObject(target: Object3D | null): void {
  target?.traverse((child) => {
    if (!(child instanceof Mesh)) {
      return;
    }

    child.geometry.dispose();

    if (Array.isArray(child.material)) {
      child.material.forEach(disposeMaterial);
    }
    else {
      disposeMaterial(child.material);
    }
  });
}

/** Applies aspect-ratio-preserving physical dimensions before bounds framing. */
function applyRealWorldDimensions(target: Object3D): void {
  target.updateMatrixWorld(true);
  const size = new Box3().setFromObject(target).getSize(new Vector3());
  const uniformScale = resolveNuxtArModelScale(size, props.model);

  if (Math.abs(uniformScale - 1) > Number.EPSILON) {
    target.scale.multiplyScalar(uniformScale);
    target.updateMatrixWorld(true);
  }
}

/** Loads one revision and disposes stale results from rapid source changes. */
async function loadModel(): Promise<void> {
  const revision = ++loadRevision;
  emit("loading");

  try {
    const gltf = await loader.loadAsync(props.model.src);

    if (revision !== loadRevision) {
      disposeObject(gltf.scene);
      return;
    }

    applyRealWorldDimensions(gltf.scene);

    const previousObject = object.value;
    object.value = gltf.scene;
    disposeObject(previousObject);
    emit("loaded", gltf.scene);
  }
  catch (error) {
    if (revision === loadRevision) {
      emit("error", error);
    }
  }
}

watch(
  () => [
    props.model.src,
    props.model.realWorldWidth,
    props.model.realWorldHeight,
    props.model.realWorldDepth,
  ] as const,
  () => void loadModel(),
  { immediate: true },
);

onBeforeUnmount(() => {
  loadRevision += 1;
  disposeObject(object.value);
  object.value = null;
});
</script>

<template>
  <primitive
    v-if="object"
    :object="object"
  />
</template>
