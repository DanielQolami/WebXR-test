<script setup lang="ts">
import { TresCanvas } from "@tresjs/core";
import type { Box3, Object3D, Sphere } from "three";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  readonly,
  shallowRef,
  useSlots,
  watch,
} from "vue";
import type {
  NuxtArModel,
  NuxtArModelLoadingSlotProps,
  NuxtArOrbitControlsOptions,
} from "../types";
import NuxtArLoadingIndicator from "./internal/NuxtArLoadingIndicator.vue";
import NuxtArPreviewScene from "./preview/internal/NuxtArPreviewScene.vue";

interface Props {
  model: NuxtArModel;
  orbitControls?: boolean | NuxtArOrbitControlsOptions;
  maxDpr?: number;
  paused?: boolean;
  controlsUi?: boolean;
  /** Overrides automatic descriptor loading for application-owned model slots. */
  modelLoading?: boolean;
  loadingUi?: boolean;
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
  modelLoading: undefined,
  loadingUi: true,
});
const emit = defineEmits<{
  "loaded": [object: Object3D];
  "bounds": [payload: PreviewBoundsPayload];
  "error": [error: unknown];
  "preview-transform-change": [transformed: boolean];
}>();

defineSlots<{
  model?: (props: {
    descriptor: NuxtArModel;
    recomputeBounds: () => void;
  }) => unknown;
  loading?: (props: NuxtArModelLoadingSlotProps) => unknown;
}>();

const slots = useSlots();
const container = shallowRef<HTMLElement | null>(null);
const scene = shallowRef<PreviewSceneExpose | null>(null);
const aspect = shallowRef(1);
const isVisible = shallowRef(true);
const automaticModelLoading = shallowRef(true);
const isPreviewTransformed = shallowRef(false);
const readonlyPreviewTransformed = readonly(isPreviewTransformed);

let intersectionObserver: IntersectionObserver | null = null;
let resizeObserver: ResizeObserver | null = null;

const hasCustomModel = computed(() => Boolean(slots.model));
const isModelLoading = computed(() =>
  props.modelLoading ?? (!hasCustomModel.value && automaticModelLoading.value),
);
const renderMode = computed(() =>
  props.paused || !isVisible.value ? "on-demand" : "always",
);
const previewActive = computed(() => !props.paused && isVisible.value);
const previewControlsActive = computed(() =>
  previewActive.value && !isModelLoading.value,
);
const loadingSlotProps = computed<NuxtArModelLoadingSlotProps>(() => ({
  phase: "preview",
  label: "Loading 3D preview…",
  progress: null,
}));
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

/** Mirrors only transformed/home boundaries from the OrbitControls instance. */
function handlePreviewTransformChange(transformed: boolean): void {
  if (isPreviewTransformed.value === transformed) {
    return;
  }

  isPreviewTransformed.value = transformed;
  emit("preview-transform-change", transformed);
}

/** Starts the visible pending state for the current descriptor generation. */
function handleModelLoading(): void {
  automaticModelLoading.value = true;
}

/** Publishes only a current successful load and releases its pending UI. */
function handleModelLoaded(object: Object3D): void {
  automaticModelLoading.value = false;
  emit("loaded", object);
}

/** Replaces the spinner with the existing application-owned error handling. */
function handleModelError(error: unknown): void {
  automaticModelLoading.value = false;
  emit("error", error);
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

watch(
  () => [
    props.model.src,
    props.model.realWorldWidth,
    props.model.realWorldHeight,
    props.model.realWorldDepth,
  ] as const,
  () => {
    if (!hasCustomModel.value) {
      automaticModelLoading.value = true;
    }
  },
);

defineExpose({
  isVisible,
  isModelLoading,
  isPreviewTransformed: readonlyPreviewTransformed,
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
      props.orbitControls !== false && previewControlsActive ? $style.interactive : undefined,
    ]"
    role="group"
    :aria-busy="isModelLoading"
    :aria-label="`${props.orbitControls === false || !previewControlsActive ? '3D preview' : 'Interactive 3D preview'}: ${props.model.alt}`"
    :tabindex="props.orbitControls === false || !previewControlsActive ? undefined : 0"
    @keydown="handleKeydown"
  >
    <ClientOnly>
      <TresCanvas
        :dpr="dpr"
        :render-mode="renderMode"
        alpha
        :clear-alpha="0"
        shadows
      >
        <NuxtArPreviewScene
          ref="scene"
          :model="props.model"
          :orbit-controls="props.orbitControls"
          :aspect="aspect"
          :active="previewControlsActive"
          :has-custom-model="hasCustomModel"
          @loading="handleModelLoading"
          @loaded="handleModelLoaded"
          @bounds="emit('bounds', $event)"
          @error="handleModelError"
          @preview-transform-change="handlePreviewTransformChange"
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
    </ClientOnly>

    <slot
      v-if="isModelLoading"
      name="loading"
      v-bind="loadingSlotProps"
    >
      <NuxtArLoadingIndicator
        v-if="props.loadingUi"
        :label="loadingSlotProps.label"
      />
    </slot>

    <div
      v-if="props.controlsUi && props.orbitControls !== false && previewControlsActive"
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
        v-if="isPreviewTransformed"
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
  min-block-size: var(--nuxt-ar-preview-min-height, 18rem);
  overflow: hidden;
  border:
    var(--nuxt-ar-preview-border-width, 0)
    var(--nuxt-ar-preview-border-style, solid)
    var(--nuxt-ar-preview-border-color, transparent);
  border-radius: var(--nuxt-ar-preview-border-radius, 1rem);
  background: var(--nuxt-ar-preview-background, #111923);
  box-shadow: var(--nuxt-ar-preview-box-shadow, none);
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
