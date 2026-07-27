<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from "vue";
import type { NuxtArPointerGestureOptions } from "../composables/useNuxtArGestures";
import { useNuxtArGestures } from "../composables/useNuxtArGestures";

interface Props {
  options?: NuxtArPointerGestureOptions;
  disabled?: boolean;
  ariaLabel?: string;
  keyboardStep?: number;
}

interface Emits {
  "tap": [event: PointerEvent | KeyboardEvent];
  "rotate": [deltaX: number, deltaY: number, event: PointerEvent | KeyboardEvent];
  "scale": [factor: number, event: PointerEvent | WheelEvent | KeyboardEvent];
  "translate": [deltaX: number, deltaY: number, event: PointerEvent | KeyboardEvent];
  "selection-change": [selection: readonly unknown[], event: PointerEvent | null];
  "gesture-start": [phase: "pending" | "rotating" | "transforming"];
  "gesture-end": [];
}

const props = withDefaults(defineProps<Props>(), {
  options: () => ({}),
  disabled: false,
  ariaLabel: "Manipulate the augmented-reality object",
  keyboardStep: 12,
});
const emit = defineEmits<Emits>();

// Getter-backed configuration keeps the headless composable reactive without
// moving hot pointer coordinates into Vue's reactivity graph.
const gestureOptions: NuxtArPointerGestureOptions = {
  get enabled() {
    return !props.disabled && props.options.enabled !== false;
  },
  get dragThreshold() {
    return props.options.dragThreshold;
  },
  get tapMaxDuration() {
    return props.options.tapMaxDuration;
  },
  get rotationSpeed() {
    return props.options.rotationSpeed;
  },
  get minimumScale() {
    return props.options.minimumScale;
  },
  get maximumScale() {
    return props.options.maximumScale;
  },
  get translationSpeed() {
    return props.options.translationSpeed;
  },
  get twoPointerPan() {
    return props.options.twoPointerPan;
  },
  get wheelZoom() {
    return props.options.wheelZoom;
  },
  get capturePointer() {
    return props.options.capturePointer;
  },
  get wheelScaleSpeed() {
    return props.options.wheelScaleSpeed;
  },
  get preventDefault() {
    return props.options.preventDefault;
  },
  get rotationSnap() {
    return props.options.rotationSnap;
  },
  get translationSnap() {
    return props.options.translationSnap;
  },
  get translationBounds() {
    return props.options.translationBounds;
  },
  get hitTest() {
    return props.options.hitTest;
  },
  get selectionMode() {
    return props.options.selectionMode;
  },
  get orbitControls() {
    return props.options.orbitControls;
  },
};

const controls = useNuxtArGestures(gestureOptions, {
  onTap(event) {
    emit("tap", event);
  },
  onRotate(deltaX, deltaY, event) {
    emit("rotate", deltaX, deltaY, event);
  },
  onScale(factor, event) {
    emit("scale", factor, event);
  },
  onTranslate(deltaX, deltaY, event) {
    emit("translate", deltaX, deltaY, event);
  },
  onSelectionChange(selection, event) {
    emit("selection-change", selection, event);
  },
  onStart(phase) {
    emit("gesture-start", phase);
  },
  onEnd() {
    emit("gesture-end");
  },
});

const isDisabled = computed(() => props.disabled || props.options.enabled === false);

watch(isDisabled, (disabled) => {
  if (disabled) {
    controls.reset();
  }
});

onBeforeUnmount(() => controls.reset());

function blockXrSelect(event: Event): void {
  if (!isDisabled.value && props.options.preventDefault !== false) {
    event.preventDefault();
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isDisabled.value) {
    return;
  }

  const step = props.keyboardStep;

  switch (event.key) {
    case "ArrowLeft": {
      event.preventDefault();

      if (event.shiftKey) {
        emit("translate", -step, 0, event);
      }
      else {
        emit("rotate", -step, 0, event);
      }

      break;
    }
    case "ArrowRight": {
      event.preventDefault();

      if (event.shiftKey) {
        emit("translate", step, 0, event);
      }
      else {
        emit("rotate", step, 0, event);
      }

      break;
    }
    case "ArrowUp": {
      event.preventDefault();

      if (event.shiftKey) {
        emit("translate", 0, -step, event);
      }
      else {
        emit("rotate", 0, -step, event);
      }

      break;
    }
    case "ArrowDown": {
      event.preventDefault();

      if (event.shiftKey) {
        emit("translate", 0, step, event);
      }
      else {
        emit("rotate", 0, step, event);
      }

      break;
    }
    case "+":
    case "=": {
      event.preventDefault();
      emit("scale", 1 + (props.options.scaleStep ?? 0.08), event);
      break;
    }
    case "-":
    case "_": {
      event.preventDefault();
      emit("scale", 1 / (1 + (props.options.scaleStep ?? 0.08)), event);
      break;
    }
    case "Enter":
    case " ": {
      event.preventDefault();
      emit("tap", event);
      break;
    }
  }
}

defineExpose({
  phase: controls.phase,
  pointerCount: controls.pointerCount,
  selection: controls.selection,
  clearSelection: controls.clearSelection,
  replaceSelection: controls.replaceSelection,
  resetScale: controls.resetScale,
  reset: controls.reset,
});
</script>

<template>
  <div
    :class="[$style.surface, { [$style.interactive]: !isDisabled }]"
    :aria-label="props.ariaLabel"
    :aria-disabled="isDisabled"
    :tabindex="isDisabled ? -1 : 0"
    role="group"
    @beforexrselect="blockXrSelect"
    @pointerdown="controls.onPointerDown"
    @pointermove="controls.onPointerMove"
    @pointerup="controls.onPointerUp"
    @pointercancel="controls.onPointerCancel"
    @lostpointercapture="controls.onLostPointerCapture"
    @wheel="controls.onWheel"
    @keydown="onKeydown"
  >
    <slot
      :phase="controls.phase.value"
      :pointer-count="controls.pointerCount.value"
      :selection="controls.selection.value"
    />
  </div>
</template>

<style module>
.surface {
  display: block;
}

.interactive {
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.surface:focus-visible {
  outline: 2px solid currentcolor;
  outline-offset: 3px;
}
</style>
