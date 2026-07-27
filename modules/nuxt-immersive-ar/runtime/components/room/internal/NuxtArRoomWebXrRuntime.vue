<script setup lang="ts">
import type { WebXrPlacementRuntimeOptions } from "../../../webxr/useWebXrPlacementRuntime";
import { useWebXrPlacementRuntime } from "../../../webxr/useWebXrPlacementRuntime";

interface Props {
  options: WebXrPlacementRuntimeOptions;
}

const props = defineProps<Props>();

// Keeping the native runtime in a conditional child means a disabled module
// never attaches WebXR commands, browser listeners, or session ownership.
useWebXrPlacementRuntime(props.options);
</script>

<template>
  <!-- This bridge owns lifecycle only and deliberately adds no scene object. -->
  <TresGroup v-if="false" />
</template>
