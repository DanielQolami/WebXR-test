<script setup lang="ts">
import { TresCanvas } from "@tresjs/core";
import type { Box3, Object3D, Sphere } from "three";
import { computed, onBeforeUnmount, onMounted, shallowRef, useSlots } from "vue";
import type {
  NuxtArModelDescriptor,
  NuxtArOrbitControlsOptions,
} from "../types";
import NuxtArPreviewScene from "./preview/internal/NuxtArPreviewScene.vue";

interface Props {
  model: NuxtArModelDescriptor;
  orbitControls?: boolean | NuxtArOrbitControlsOptions;
  maxDpr?: number;
  paused?: boolean;
  controlsUi?: boolean;
}

interface PreviewSceneExpose {
  recenter(): void;
  recomputeBounds(): void;
  rotateBy(radians: number): void;
  zoomBy(factor: number): void;
}

/** Immutable snapshot emitted after each explicit bounds traversal. */
interface PreviewBoundsPayload {
  box: Box3;
  sphere: Sphere;
}

const props = withDefaults(defineProps<Props>(), {
  orbitControls: true,
  maxDpr: 2,
  paused: false,
  controlsUi: true,
});
const emit = defineEmits<{
  loaded: [object: Object3D];
  bounds: [payload: PreviewBoundsPayload];
  error: [error: unknown];
}>();

defineSlots<{
  model?: (props: {
    descriptor: NuxtArModelDescriptor;
    recomputeBounds: () => void;
  }) => unknown;
  loading?: () => unknown;
}>();

const slots = useSlots();
const container = shallowRef<HTMLElement | null>(null);
const scene = shallowRef<PreviewSceneExpose | null>(null);
const aspect = shallowRef(1);
const isVisible = shallowRef(true);

let intersectionObserver: IntersectionObserver | null = null;
let resizeObserver: ResizeObserver | null = null;

const hasCustomModel = computed(() => Boolean(slots.model));
const renderMode = computed(() =>
  props.paused || !isVisible.value ? "on-demand" : "always",
);
const previewActive = computed(() => !props.paused && isVisible.value);
const dpr = computed(() => {
  const browserDpr = typeof window === "undefined" ? 1 : window.devicePixelRatio;
  return Math.max(0.5, Math.min(browserDpr, props.maxDpr));
});

/** Reframes the most recently measured bounds and resets preview controls. */
function recenter(): void {
  scene.value?.recenter();
}

/** Re-traverses model geometry after animation or a custom graph change. */
function recomputeBounds(): void {
  scene.value?.recomputeBounds();
}

/** Keeps camera framing current without observing the entire page layout. */
function updateContainerAspect(): void {
  const current = container.value;

  if (current && current.clientHeight > 0) {
    aspect.value = current.clientWidth / current.clientHeight;
  }
}

/** Offers keyboard alternatives for orbit, dolly, and reset actions. */
function handleKeydown(event: KeyboardEvent): void {
  switch (event.key) {
    case "ArrowLeft": {
      scene.value?.rotateBy(-Math.PI / 18);
      event.preventDefault();
      break;
    }
    case "ArrowRight": {
      scene.value?.rotateBy(Math.PI / 18);
      event.preventDefault();
      break;
    }
    case "+":
    case "=": {
      scene.value?.zoomBy(0.88);
      event.preventDefault();
      break;
    }
    case "-":
    case "_": {
      scene.value?.zoomBy(1.12);
      event.preventDefault();
      break;
    }
    case "Home": {
      recenter();
      event.preventDefault();
      break;
    }
  }
}

onMounted(() => {
  updateContainerAspect();

  if (typeof ResizeObserver !== "undefined" && container.value) {
    resizeObserver = new ResizeObserver(updateContainerAspect);
    resizeObserver.observe(container.value);
  }

  if (typeof IntersectionObserver !== "undefined" && container.value) {
    intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        isVisible.value = entry?.isIntersecting ?? true;
      },
      { rootMargin: "160px" },
    );
    intersectionObserver.observe(container.value);
  }
});

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  intersectionObserver?.disconnect();
  resizeObserver = null;
  intersectionObserver = null;
});

defineExpose({
  isVisible,
  recenter,
  recomputeBounds,
  rotateLeft: () => scene.value?.rotateBy(-Math.PI / 18),
  rotateRight: () => scene.value?.rotateBy(Math.PI / 18),
  zoomIn: () => scene.value?.zoomBy(0.88),
  zoomOut: () => scene.value?.zoomBy(1.12),
});
</script>

<template>
  <section
    ref="container"
    :class="[
      $style.preview,
      props.orbitControls !== false && previewActive ? $style.interactive : undefined,
    ]"
    role="group"
    :aria-label="`${props.orbitControls === false || !previewActive ? '3D preview' : 'Interactive 3D preview'}: ${props.model.alt}`"
    :tabindex="props.orbitControls === false || !previewActive ? undefined : 0"
    @keydown="handleKeydown"
  >
    <ClientOnly>
      <TresCanvas
        :dpr="dpr"
        :render-mode="renderMode"
        clear-color="#111923"
        shadows
      >
        <NuxtArPreviewScene
          ref="scene"
          :model="props.model"
          :orbit-controls="props.orbitControls"
          :aspect="aspect"
          :active="previewActive"
          :has-custom-model="hasCustomModel"
          @loaded="emit('loaded', $event)"
          @bounds="emit('bounds', $event)"
          @error="emit('error', $event)"
        >
          <template
            v-if="$slots.model"
            v-slot:model="slotProps"
          >
            <slot
              name="model"
              v-bind="slotProps"
            />
          </template>
        </NuxtArPreviewScene>
      </TresCanvas>

      <template v-slot:fallback>
        <div
          :class="$style.loading"
          role="status"
        >
          <slot name="loading">
            Loading 3D preview…
          </slot>
        </div>
      </template>
    </ClientOnly>

    <div
      v-if="props.controlsUi && props.orbitControls !== false && previewActive"
      :class="$style.controls"
      aria-label="3D preview controls"
    >
      <button
        type="button"
        aria-label="Rotate model left"
        @click="scene?.rotateBy(-Math.PI / 18)"
      >
        ↶
      </button>
      <button
        type="button"
        aria-label="Rotate model right"
        @click="scene?.rotateBy(Math.PI / 18)"
      >
        ↷
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        @click="scene?.zoomBy(0.88)"
      >
        +
      </button>
      <button
        type="button"
        aria-label="Zoom out"
        @click="scene?.zoomBy(1.12)"
      >
        −
      </button>
      <button
        type="button"
        @click="recenter"
      >
        Recenter
      </button>
    </div>
  </section>
</template>

<style module>
.preview {
  position: relative;
  min-block-size: 18rem;
  overflow: hidden;
  border-radius: 1rem;
  background: #111923;
}

.interactive {
  touch-action: none;
}

.preview:focus-visible {
  outline: 3px solid Highlight;
  outline-offset: 3px;
}

.preview canvas {
  display: block;
}

.loading {
  display: grid;
  min-block-size: 18rem;
  place-items: center;
  color: #dbe7f5;
}

.controls {
  position: absolute;
  inset-inline: 0;
  inset-block-end: 0;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.45rem;
  padding: 0.75rem;
  pointer-events: none;
}

.controls button {
  min-block-size: 2.75rem;
  padding: 0.5rem 0.7rem;
  border: 1px solid rgb(255 255 255 / 24%);
  border-radius: 0.5rem;
  background: rgb(12 20 30 / 88%);
  color: #fff;
  font: inherit;
  pointer-events: auto;
  cursor: pointer;
}

.controls button:focus-visible {
  outline: 3px solid #75f3c8;
  outline-offset: 2px;
}

@media (prefers-reduced-motion: reduce) {
  .controls,
  .controls button {
    scroll-behavior: auto;
  }
}
</style>
