<script setup lang="ts">
import type { Material, Object3D } from 'three'
import {
  Box3,
  Group,
  Mesh,
  Texture,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { onBeforeUnmount, shallowRef, watch } from 'vue'

const props = withDefaults(defineProps<{
  src: string
  targetHeight?: number
}>(), {
  targetHeight: 0.35,
})

const emit = defineEmits<{
  loaded: [object: Object3D]
  error: [error: unknown]
}>()

const model = shallowRef<Object3D | null>(null)
const loader = new GLTFLoader()
let loadGeneration = 0

function disposeMaterial(material: Material): void {
  for (const value of Object.values(material)) {
    if (value instanceof Texture) {
      value.dispose()
    }
  }

  material.dispose()
}

function disposeObject(object: Object3D | null): void {
  object?.traverse((child) => {
    if (!(child instanceof Mesh)) {
      return
    }

    child.geometry.dispose()

    if (Array.isArray(child.material)) {
      child.material.forEach(disposeMaterial)
    }
    else {
      disposeMaterial(child.material)
    }
  })
}

function normaliseForSurfacePlacement(object: Object3D, targetHeight: number): Object3D {
  const wrapper = new Group()
  wrapper.add(object)
  wrapper.updateMatrixWorld(true)

  const initialBox = new Box3().setFromObject(wrapper)
  const initialSize = initialBox.getSize(new Vector3())

  if (targetHeight > 0 && initialSize.y > Number.EPSILON) {
    wrapper.scale.setScalar(targetHeight / initialSize.y)
    wrapper.updateMatrixWorld(true)
  }

  const box = new Box3().setFromObject(wrapper)
  const centre = box.getCenter(new Vector3())

  // Bottom-centre the wrapper so arbitrary transforms inside the GLB remain intact.
  wrapper.position.x -= centre.x
  wrapper.position.z -= centre.z
  wrapper.position.y -= box.min.y
  wrapper.updateMatrixWorld(true)

  return wrapper
}

async function loadModel(src: string): Promise<void> {
  const generation = ++loadGeneration

  try {
    const gltf = await loader.loadAsync(src)

    if (generation !== loadGeneration) {
      disposeObject(gltf.scene)
      return
    }

    const nextModel = normaliseForSurfacePlacement(gltf.scene, props.targetHeight)

    // A single AR product is cheap enough to render without frustum culling.
    // This avoids false culling from stale or unusual GLB bounds while the
    // parent placement matrix is driven manually by WebXR.
    nextModel.traverse((child) => {
      child.visible = true
      child.frustumCulled = false
    })
    nextModel.updateMatrixWorld(true)

    const previousModel = model.value

    model.value = nextModel
    disposeObject(previousModel)
    emit('loaded', nextModel)
  }
  catch (error) {
    if (generation === loadGeneration) {
      emit('error', error)
    }
  }
}

watch(
  () => [props.src, props.targetHeight] as const,
  ([src]) => {
    void loadModel(src)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  loadGeneration += 1
  disposeObject(model.value)
  model.value = null
})
</script>

<template>
  <primitive
    v-if="model"
    :object="model"
  />
</template>
