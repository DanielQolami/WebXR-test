<script setup lang="ts">
import { DoubleSide, Vector3 } from 'three'
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  preview?: boolean
}>(), {
  preview: false,
})

const opacity = computed(() => props.preview ? 0.58 : 1)
const transparent = computed(() => props.preview)

// Use Vector3 instances instead of inline template arrays. Vue infers an
// inline `[x, y, z]` expression as `number[]`, which is not assignable to the
// strictly typed Three.js Object3D.position property.
const basePosition = new Vector3(0, 0.018, 0)
const stemPosition = new Vector3(0, 0.125, 0)
const lightPosition = new Vector3(0, 0.238, 0)
const shadePosition = new Vector3(0, 0.255, 0)
</script>

<template>
  <!--
    Real-world dimensions are in metres. The origin is the bottom-centre of the
    object, so y=0 sits directly on the hit-tested surface.
  -->
  <TresGroup>
    <TresMesh :position="basePosition">
      <TresCylinderGeometry :args="[0.09, 0.1, 0.036, 48]" />
      <TresMeshStandardMaterial
        color="#172033"
        :metalness="0.72"
        :roughness="0.28"
        :transparent="transparent"
        :opacity="opacity"
      />
    </TresMesh>

    <TresMesh :position="stemPosition">
      <TresCylinderGeometry :args="[0.012, 0.014, 0.19, 32]" />
      <TresMeshStandardMaterial
        color="#9aa6b8"
        :metalness="0.9"
        :roughness="0.22"
        :transparent="transparent"
        :opacity="opacity"
      />
    </TresMesh>

    <TresMesh :position="lightPosition">
      <TresSphereGeometry :args="[0.042, 32, 24]" />
      <TresMeshStandardMaterial
        color="#ffd78a"
        :emissive="0xffa836"
        :emissive-intensity="0.8"
        :roughness="0.55"
        :transparent="transparent"
        :opacity="opacity"
      />
    </TresMesh>

    <TresMesh :position="shadePosition">
      <TresCylinderGeometry :args="[0.052, 0.118, 0.13, 48, 1, true]" />
      <TresMeshStandardMaterial
        color="#f1b75e"
        :metalness="0.04"
        :roughness="0.74"
        :side="DoubleSide"
        :transparent="true"
        :opacity="props.preview ? 0.36 : 0.82"
      />
    </TresMesh>
  </TresGroup>
</template>
