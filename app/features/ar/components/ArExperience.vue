<script setup lang="ts">
import { computed, shallowRef, watch } from "vue";
import type {
  ArExperienceProps,
  ArModelSlotProps,
  ArModelState,
  ArSessionState,
} from "../types";
import {
  createArContext,
  provideArContext,
} from "../runtime/arController";
import {
  DEFAULT_MODEL_HEIGHT_METRES,
  normalizeModelHeight,
} from "../runtime/placementMath";
import ArScene from "./ArScene.vue";

interface StatusContent {
  title: string;
  body: string;
}

const props = withDefaults(defineProps<ArExperienceProps>(), {
  modelSrc: "",
  modelHeight: DEFAULT_MODEL_HEIGHT_METRES,
});

const slots = defineSlots<{
  model?: (props: ArModelSlotProps) => unknown;
}>();

const context = createArContext();
provideArContext(context);

const { controller } = context;
const overlayRoot = shallowRef<HTMLElement | null>(null);
const activePointerId = shallowRef<number | null>(null);

let pointerStartX = 0;
let pointerStartY = 0;
let previousPointerX = 0;
let didDrag = false;

const DRAG_THRESHOLD_PX = 9;

const normalizedModelHeight = computed(() =>
  normalizeModelHeight(props.modelHeight),
);
const hasCustomModel = computed(() => Boolean(slots.model));
const statusContent = computed(() =>
  getStatusContent(controller.state.value, controller.modelState.value),
);

watch(
  () => props.modelHeight,
  (modelHeight) => {
    if (
      import.meta.dev &&
        normalizeModelHeight(modelHeight) !== modelHeight
    ) {
      console.warn(
        `[ArExperience] modelHeight must be a finite positive metre value. Falling back to ${DEFAULT_MODEL_HEIGHT_METRES}.`,
      );
    }
  },
  { immediate: true },
);

function getUnsupportedTitle(
  state: Extract<ArSessionState, { phase: "unsupported" }>,
): string {
  switch (state.issue) {
    case "insecure-context": {
      return "HTTPS is required";
    }
    case "permissions-policy": {
      return "WebXR is blocked";
    }
    case "api-unavailable": {
      return "WebXR API is unavailable";
    }
    case "immersive-ar-unsupported": {
      return "Immersive AR is unavailable";
    }
  }
}

function getStatusContent(
  state: ArSessionState,
  modelState: ArModelState,
): StatusContent {
  if (modelState.status === "error") {
    return {
      title: "3D model failed to load",
      body: modelState.message,
    };
  }

  if (
    modelState.status === "loading" &&
    controller.isSessionActive.value
  ) {
    return {
      title: "Loading the 3D model",
      body:
        "Surface detection can continue while the GLB downloads and is normalized.",
    };
  }

  switch (state.phase) {
    case "checking": {
      return {
        title: "Checking AR support",
        body: "The browser is checking for an immersive-ar device.",
      };
    }
    case "unsupported": {
      return {
        title: getUnsupportedTitle(state),
        body: state.message,
      };
    }
    case "ready": {
      return {
        title: "Ready to enter AR",
        body:
          "The camera permission prompt appears only after you press Start AR.",
      };
    }
    case "starting": {
      return {
        title: "Opening the camera",
        body: "Keep this tab visible while the XR session is created.",
      };
    }
    case "scanning": {
      return {
        title: "Move slowly over a table",
        body:
          "The model stays centered while you aim at a well-lit horizontal surface.",
      };
    }
    case "previewing": {
      return {
        title: "Surface found",
        body: "Drag left or right to rotate. Tap without dragging to place.",
      };
    }
    case "placed": {
      if (state.anchorState === "pending") {
        return {
          title: "Object placed",
          body:
            "Placement is fixed while the runtime creates a spatial anchor.",
        };
      }

      if (state.anchorState === "fallback") {
        return {
          title: "Object placed",
          body:
            "Anchors were unavailable, so a fixed local-space pose is being used.",
        };
      }

      return {
        title: "Object anchored",
        body: "Drag to rotate in place, or reposition to choose another surface.",
      };
    }
    case "ending": {
      return {
        title: "Closing AR",
        body: "Releasing hit tests, anchors, and the XR session.",
      };
    }
    case "error": {
      return {
        title:
          state.issue === "renderer-unavailable" ?
            "WebGL renderer unavailable" :
            "AR could not start",
        body: state.message,
      };
    }
  }
}

function blockXrSelect(event: Event): void {
  // Pointer Events are the overlay's interaction source. Preventing xrselect
  // stops the same physical tap from also becoming a native XR select event.
  event.preventDefault();
}

async function startAr(): Promise<void> {
  if (!overlayRoot.value) {
    return;
  }

  try {
    await controller.start(overlayRoot.value);
  }
  catch {
    // The runtime publishes the actionable failure through controller.state.
  }
}

async function checkSupportAgain(): Promise<void> {
  try {
    await controller.checkSupport();
  }
  catch {
    // The runtime publishes the actionable failure through controller.state.
  }
}

async function endAr(): Promise<void> {
  await controller.end();
}

function resetGesture(): void {
  activePointerId.value = null;
  didDrag = false;
}

function onPointerDown(event: PointerEvent): void {
  if (
    !controller.gestureEnabled.value ||
    activePointerId.value !== null
  ) {
    return;
  }

  activePointerId.value = event.pointerId;
  pointerStartX = event.clientX;
  pointerStartY = event.clientY;
  previousPointerX = event.clientX;
  didDrag = false;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerId !== activePointerId.value) {
    return;
  }

  const travelledX = event.clientX - pointerStartX;
  const travelledY = event.clientY - pointerStartY;
  const travelledDistance = Math.hypot(travelledX, travelledY);

  if (!didDrag && travelledDistance >= DRAG_THRESHOLD_PX) {
    didDrag = true;
  }

  if (didDrag) {
    controller.rotateByPixels(event.clientX - previousPointerX);
  }

  previousPointerX = event.clientX;
}

function finishPointer(event: PointerEvent, cancelled = false): void {
  if (event.pointerId !== activePointerId.value) {
    return;
  }

  const target = event.currentTarget as HTMLElement;
  const shouldPlace =
    !cancelled &&
    !didDrag &&
    controller.hasSurface.value &&
    !controller.placed.value;

  if (target.hasPointerCapture(event.pointerId)) {
    target.releasePointerCapture(event.pointerId);
  }

  resetGesture();

  if (shouldPlace) {
    controller.requestPlacement();
  }
}
</script>

<template>
  <section
    :class="$style.experience"
    aria-label="Augmented reality product placement demo"
  >
    <div :class="$style.canvas">
      <TresCanvas
        alpha
        :clear-alpha="0"
        :antialias="true"
        :dpr="[1, 1.5]"
        :enable-provide-bridge="true"
      >
        <ArScene
          :model-src="props.modelSrc"
          :model-height="normalizedModelHeight"
          :has-custom-model="hasCustomModel"
        >
          <template v-slot:model="modelSlotProps">
            <slot
              name="model"
              v-bind="modelSlotProps"
            />
          </template>
        </ArScene>
      </TresCanvas>
    </div>

    <!-- This exact element becomes XRSessionInit.domOverlay.root. -->
    <div
      ref="overlayRoot"
      :class="[
        $style.overlay,
        {
          [$style.fullscreenOverlay]: controller.isSessionActive.value,
        },
      ]"
    >
      <div
        v-if="controller.gestureEnabled.value"
        :class="$style.gestureSurface"
        aria-label="Drag to rotate; tap to place"
        @beforexrselect="blockXrSelect"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="finishPointer"
        @pointercancel="finishPointer($event, true)"
        @lostpointercapture="resetGesture"
      />

      <div
        :class="$style.status"
        role="status"
        aria-live="polite"
      >
        <span
          :class="[
            $style.statusDot,
            {
              [$style.statusDotReady]:
                controller.hasSurface.value || controller.placed.value,
              [$style.statusDotError]:
                controller.phase.value === 'error'
                || controller.phase.value === 'unsupported',
            },
          ]"
          aria-hidden="true"
        />

        <div>
          <strong>{{ statusContent.title }}</strong>
          <p>{{ statusContent.body }}</p>
        </div>
      </div>

      <div :class="$style.controls">
        <button
          v-if="controller.canStart.value"
          :class="[$style.button, $style.primaryButton]"
          type="button"
          @beforexrselect="blockXrSelect"
          @click="startAr"
        >
          Start AR
        </button>

        <button
          v-if="controller.canCheckAgain.value"
          :class="$style.button"
          type="button"
          @click="checkSupportAgain"
        >
          Check again
        </button>

        <button
          v-if="controller.placed.value"
          :class="$style.button"
          type="button"
          @beforexrselect="blockXrSelect"
          @click="controller.reset"
        >
          Reposition
        </button>

        <button
          v-if="
            controller.isSessionActive.value
              && !['starting', 'ending'].includes(controller.phase.value)
          "
          :class="$style.button"
          type="button"
          @beforexrselect="blockXrSelect"
          @click="endAr"
        >
          Exit AR
        </button>
      </div>
    </div>
  </section>
</template>

<style module>
.experience {
  position: relative;
  min-height: min(72vh, 760px);
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 11%);
  border-radius: 1.5rem;
  background:
    radial-gradient(circle at 50% 42%, rgb(42 91 117 / 34%), transparent 32rem),
    linear-gradient(145deg, #0a1524, #060b13 66%);
  box-shadow:
    0 38px 100px rgb(0 0 0 / 45%),
    inset 0 1px rgb(255 255 255 / 6%);
  isolation: isolate;
}

.canvas,
.canvas > :global(div),
.canvas :global(canvas) {
  position: absolute !important;
  inset: 0;
  width: 100% !important;
  height: 100% !important;
}

.overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 1rem;
  padding:
    max(1rem, env(safe-area-inset-top))
    max(1rem, env(safe-area-inset-right))
    max(1rem, env(safe-area-inset-bottom))
    max(1rem, env(safe-area-inset-left));
  pointer-events: none;
}

.fullscreenOverlay {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  border-radius: 0;
}

.gestureSurface {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.status,
.controls {
  position: relative;
  z-index: 2;
}

.status {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: start;
  gap: 0.75rem;
  width: min(440px, 100%);
  padding: 0.9rem 1rem;
  border: 1px solid rgb(255 255 255 / 13%);
  border-radius: 1rem;
  background: rgb(4 10 18 / 72%);
  box-shadow: 0 14px 40px rgb(0 0 0 / 24%);
  pointer-events: none;
  backdrop-filter: blur(18px) saturate(125%);
  -webkit-backdrop-filter: blur(18px) saturate(125%);
}

.status strong {
  display: block;
  margin-bottom: 0.22rem;
  font-size: 0.92rem;
}

.status p {
  margin: 0;
  color: #aab8cb;
  font-size: 0.78rem;
  line-height: 1.48;
}

.statusDot {
  width: 0.65rem;
  height: 0.65rem;
  margin-top: 0.28rem;
  border-radius: 999px;
  background: #f1b75e;
  box-shadow: 0 0 0 0.28rem rgb(241 183 94 / 13%);
}

.statusDotReady {
  background: #75f3c8;
  box-shadow: 0 0 0 0.28rem rgb(117 243 200 / 13%);
}

.statusDotError {
  background: #ff7d91;
  box-shadow: 0 0 0 0.28rem rgb(255 125 145 / 13%);
}

.controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.65rem;
  align-self: flex-end;
  pointer-events: auto;
}

.button {
  min-width: 2.75rem;
  min-height: 2.75rem;
  padding: 0.72rem 1rem;
  border: 1px solid rgb(255 255 255 / 16%);
  border-radius: 999px;
  color: #edf4ff;
  background: rgb(7 17 31 / 78%);
  box-shadow: 0 10px 28px rgb(0 0 0 / 22%);
  cursor: pointer;
  pointer-events: auto;
  touch-action: manipulation;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.button:hover {
  border-color: rgb(255 255 255 / 30%);
  background: rgb(16 30 49 / 90%);
}

.button:focus-visible {
  outline: 3px solid rgb(117 243 200 / 45%);
  outline-offset: 3px;
}

.primaryButton {
  border-color: transparent;
  color: #03150f;
  background: #75f3c8;
  font-weight: 760;
}

.primaryButton:hover {
  background: #9af8d9;
}

@media (max-width: 760px) {
  .experience {
    min-height: 68vh;
    border-radius: 1rem;
  }
}
</style>
