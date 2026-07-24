<script setup lang="ts">
import { computed, ref } from "vue";
import ArScene from "./ArScene.vue";
import {
  createArController,
  provideArController,
} from "~/composables/useArController";

const props = withDefaults(
  defineProps<{
    modelSrc?: string;
    modelHeight?: number;
  }>(),
  {
    modelSrc: "",
    modelHeight: 0.35,
  },
);

const controller = createArController();
provideArController(controller);

const {
  phase,
  supported,
  supportIssue,
  errorMessage,
  hasSurface,
  placed,
  anchorState,
  modelState,
  modelError,
} = controller;

const overlayRoot = ref<HTMLElement | null>(null);
const activePointerId = ref<number | null>(null);

let pointerStartX = 0;
let pointerStartY = 0;
let previousPointerX = 0;
let didDrag = false;

const DRAG_THRESHOLD_PX = 9;

const isSessionActive = computed(() =>
  ["starting", "scanning", "previewing", "placed", "ending"].includes(
    phase.value,
  ),
);

const gestureEnabled = computed(() =>
  ["scanning", "previewing", "placed"].includes(phase.value),
);

const canStart = computed(
  () => supported.value === true && ["ready", "error"].includes(phase.value),
);

const canCheckAgain = computed(
  () =>
    !isSessionActive.value
    && !canStart.value
    && ["unsupported", "error"].includes(phase.value),
);

const statusTitle = computed(() => {
  if (modelState.value === "error") {
    return "3D model failed to load";
  }

  if (modelState.value === "loading" && isSessionActive.value) {
    return "Loading the 3D model";
  }

  switch (phase.value) {
    case "checking":
      return "Checking AR support";
    case "unsupported":
      switch (supportIssue.value) {
        case "insecure-context":
          return "HTTPS is required";
        case "permissions-policy":
          return "WebXR is blocked";
        case "api-unavailable":
          return "WebXR API is unavailable";
        case "immersive-ar-unsupported":
          return "Immersive AR is unavailable";
        default:
          return "WebXR AR is unavailable";
      }
    case "ready":
      return "Ready to enter AR";
    case "starting":
      return "Opening the camera";
    case "scanning":
      return "Move slowly over a table";
    case "previewing":
      return "Surface found";
    case "placed":
      return anchorState.value === "anchored"
        ? "Object anchored"
        : "Object placed";
    case "ending":
      return "Closing AR";
    case "error":
      return "AR could not start";
  }
});

const statusBody = computed(() => {
  if (modelState.value === "error") {
    return (
      modelError.value
      ?? "Check the model URL and the browser network console. A procedural fallback is shown so you can still verify AR placement."
    );
  }

  if (modelState.value === "loading" && isSessionActive.value) {
    return "Surface detection can continue while the GLB downloads and is normalised.";
  }

  switch (phase.value) {
    case "checking":
      return "The browser is checking for an immersive-ar device.";
    case "unsupported":
      return (
        errorMessage.value
        ?? "Use a browser and device that expose immersive-ar WebXR."
      );
    case "ready":
      return "The camera permission prompt appears only after you press Start AR.";
    case "starting":
      return "Keep this tab visible while the XR session is created.";
    case "scanning":
      return "A translucent preview should remain visible while you aim the centre of the screen at a well-lit horizontal surface.";
    case "previewing":
      return "Drag left or right to rotate. Tap without dragging to place.";
    case "placed":
      if (anchorState.value === "pending") {
        return "Placement is fixed while the runtime creates a spatial anchor.";
      }

      if (anchorState.value === "fallback") {
        return "Anchors were unavailable, so the fixed local-space pose is being used.";
      }

      return "Drag to rotate in place, or reset to choose another surface.";
    case "ending":
      return "Releasing hit tests, anchors, and the XR session.";
    case "error":
      return (
        errorMessage.value ?? "The browser rejected the XR session request."
      );
  }
});

function blockXrSelect(event: Event): void {
  // Pointer Events are the one source of truth for this overlay. Cancelling
  // beforexrselect prevents the same physical tap from also becoming XR select.
  event.preventDefault();
}

async function startAr(): Promise<void> {
  if (!overlayRoot.value) {
    return;
  }

  try {
    await controller.start(overlayRoot.value);
  } catch {
    // ArScene stores the actionable error in controller.errorMessage.
  }
}

async function checkSupportAgain(): Promise<void> {
  try {
    await controller.checkSupport();
  } catch {
    // ArScene stores the actionable error in controller.errorMessage.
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
  if (!gestureEnabled.value || activePointerId.value !== null) {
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
  const wasDrag = didDrag;
  const shouldPlace =
    !cancelled && !wasDrag && hasSurface.value && !placed.value;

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
    class="ar-experience"
    :class="{ 'ar-experience--active': isSessionActive }"
    aria-label="Augmented reality product placement demo"
  >
    <div class="ar-canvas">
      <TresCanvas
        alpha
        :clear-alpha="0"
        :antialias="true"
        :dpr="[1, 1.5]"
        :enable-provide-bridge="true"
      >
        <ArScene
          :model-src="props.modelSrc"
          :model-height="props.modelHeight"
        />
      </TresCanvas>
    </div>

    <!--
      This exact element is passed as XRSessionInit.domOverlay.root.
      The browser composites it above the passthrough camera during AR.
    -->
    <div ref="overlayRoot" class="ar-overlay">
      <div
        v-if="gestureEnabled"
        class="ar-gesture-surface"
        aria-label="Drag to rotate; tap to place"
        @beforexrselect="blockXrSelect"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="finishPointer"
        @pointercancel="finishPointer($event, true)"
        @lostpointercapture="resetGesture"
      />

      <div class="ar-status" role="status" aria-live="polite">
        <span
          class="ar-status__dot"
          :class="{
            'ar-status__dot--ready': hasSurface || placed,
            'ar-status__dot--error':
              phase === 'error' || phase === 'unsupported',
          }"
        />

        <div>
          <strong>{{ statusTitle }}</strong>
          <p>{{ statusBody }}</p>
        </div>
      </div>

      <div class="ar-controls">
        <button
          v-if="canStart"
          class="ar-button ar-button--primary"
          type="button"
          @beforexrselect="blockXrSelect"
          @click="startAr"
        >
          Start AR
        </button>

        <button
          v-if="canCheckAgain"
          class="ar-button"
          type="button"
          @click="checkSupportAgain"
        >
          Check again
        </button>

        <button
          v-if="placed"
          class="ar-button"
          type="button"
          @beforexrselect="blockXrSelect"
          @click="controller.reset"
        >
          Reposition
        </button>

        <button
          v-if="isSessionActive && !['starting', 'ending'].includes(phase)"
          class="ar-button"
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
