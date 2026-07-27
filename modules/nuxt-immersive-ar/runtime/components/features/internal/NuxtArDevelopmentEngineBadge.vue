<script setup lang="ts">
import { computed } from "vue";
import type { NuxtArEngineId } from "../../../types";

interface Props {
  engine: NuxtArEngineId | null;
  contained?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  contained: false,
});

const showBadge = import.meta.dev;
const engineLabel = computed(() => {
  switch (props.engine) {
    case "webxr": {
      return "WebXR";
    }
    case "model-viewer": {
      return "model-viewer";
    }
    case "mindar": {
      return "MindAR";
    }
    case "arjs": {
      return "AR.js";
    }
    case "locar": {
      return "LocAR";
    }
    case "inline": {
      return "TresJS preview";
    }
    case "fallback": {
      return "Non-AR fallback";
    }
    default: {
      return props.engine;
    }
  }
});
</script>

<template>
  <output
    v-if="showBadge && engineLabel"
    :class="[
      $style.badge,
      props.contained ? $style.contained : $style.viewport,
    ]"
    :aria-label="`Active AR engine: ${engineLabel}`"
    data-nuxt-ar-engine-badge
  >
    {{ engineLabel }}
  </output>
</template>

<style module>
.badge {
  z-index: 2147483000;
  width: max-content;
  max-width: calc(100% - 2rem);
  padding: 0.38rem 0.66rem;
  border: 1px solid rgb(117 243 200 / 52%);
  border-radius: 999px;
  color: #dffdf3;
  background: rgb(3 18 14 / 88%);
  box-shadow: 0 8px 24px rgb(0 0 0 / 28%);
  font: 700 0.72rem/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.02em;
  pointer-events: none;
  user-select: none;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
}

.contained {
  position: absolute;
  top: max(0.75rem, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
}

.viewport {
  position: fixed;
  top: max(0.75rem, env(safe-area-inset-top));
  left: max(0.75rem, env(safe-area-inset-left));
}
</style>
