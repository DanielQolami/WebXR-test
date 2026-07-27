<script setup lang="ts">
import type { Material, Object3D } from "three";
import {
  Box3,
  Group,
  Mesh,
  Sphere,
  Texture,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { onBeforeUnmount, shallowRef, watch } from "vue";
import { resolveNuxtArModelScale } from "../../../core/modelDimensions";
import type { NuxtArModel } from "../../../types/model";

interface Props {
  model: NuxtArModel;
}

interface Emits {
  loaded: [object: Object3D];
  bounds: [box: Box3, sphere: Sphere];
  error: [error: unknown];
}

const props = defineProps<Props>();
const emit = defineEmits<Emits>();

const loadedModel = shallowRef<Object3D | null>(null);
const loader = new GLTFLoader();

let loadGeneration = 0;

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) {
      value.dispose();
    }
  }

  material.dispose();
}

function disposeObject(object: Object3D | null): void {
  object?.traverse((child) => {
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

/**
 * Scales an arbitrary GLB to metres and gives it a bottom-centre contact pivot.
 */
function normalizeForSurfacePlacement(
  object: Object3D,
  descriptor: NuxtArModel,
): Object3D {
  const wrapper = new Group();
  wrapper.add(object);
  wrapper.updateMatrixWorld(true);

  const initialBox = new Box3().setFromObject(wrapper);
  const initialSize = initialBox.getSize(new Vector3());

  const uniformScale = resolveNuxtArModelScale(initialSize, descriptor);

  if (Math.abs(uniformScale - 1) > Number.EPSILON) {
    wrapper.scale.setScalar(uniformScale);
    wrapper.updateMatrixWorld(true);
  }

  const box = new Box3().setFromObject(wrapper);
  const centre = box.getCenter(new Vector3());

  wrapper.position.x -= centre.x;
  wrapper.position.z -= centre.z;
  wrapper.position.y -= box.min.y;
  wrapper.updateMatrixWorld(true);

  return wrapper;
}

/** Recomputes bounds for animation or application-owned graph mutations. */
function recomputeBounds(): void {
  const current = loadedModel.value;

  if (!current) {
    return;
  }

  current.updateMatrixWorld(true);
  const box = new Box3().setFromObject(current);

  emit(
    "bounds",
    box,
    box.getBoundingSphere(new Sphere()),
  );
}

async function loadModel(src: string): Promise<void> {
  // Relative public-asset URLs belong to the browser origin. Deferring the
  // fetch also keeps SSR loading state deterministic for hydration.
  if (!import.meta.client) {
    return;
  }

  const generation = ++loadGeneration;

  try {
    const gltf = await loader.loadAsync(src);

    if (generation !== loadGeneration) {
      disposeObject(gltf.scene);
      return;
    }

    const nextModel = normalizeForSurfacePlacement(
      gltf.scene,
      props.model,
    );

    // Placement matrices are driven manually, so stale unusual GLB bounds
    // should not make an otherwise valid single product disappear.
    nextModel.traverse((child) => {
      child.visible = true;
      child.frustumCulled = false;
    });
    nextModel.updateMatrixWorld(true);
    const previousModel = loadedModel.value;

    loadedModel.value = nextModel;
    disposeObject(previousModel);
    emit("loaded", nextModel);
    recomputeBounds();
  }
  catch (error) {
    if (generation === loadGeneration) {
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
  ([src]) => {
    void loadModel(src);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  loadGeneration += 1;
  disposeObject(loadedModel.value);
  loadedModel.value = null;
});

defineExpose({
  model: loadedModel,
  recomputeBounds,
});
</script>

<template>
  <primitive
    v-if="loadedModel"
    :object="loadedModel"
  />
</template>
