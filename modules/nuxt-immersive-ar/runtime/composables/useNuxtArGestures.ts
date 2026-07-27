import { readonly, shallowRef } from "vue";
import type { ShallowRef } from "vue";
import type { NuxtArGestureOptions } from "../types/model";

/** Identifies the gesture currently owning the pointer surface. */
type NuxtArGesturePhase = "idle" | "pending" | "rotating" | "transforming";

/** Configures pointer classification without coupling it to a scene engine. */
interface NuxtArPointerGestureOptions extends NuxtArGestureOptions {
  tapMaxDuration?: number;
  wheelScaleSpeed?: number;
  preventDefault?: boolean;
}

/** Provides normalized incremental commands to a scene-owned transform. */
interface NuxtArGestureHandlers {
  onTap?: (event: PointerEvent) => void;
  onRotate?: (deltaX: number, deltaY: number, event: PointerEvent) => void;
  onScale?: (factor: number, event: PointerEvent | WheelEvent) => void;
  onTranslate?: (deltaX: number, deltaY: number, event: PointerEvent) => void;
  onSelectionChange?: (
    selection: readonly unknown[],
    event: PointerEvent | null,
  ) => void;
  onStart?: (phase: Exclude<NuxtArGesturePhase, "idle">) => void;
  onEnd?: () => void;
}

interface PointerSample {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  startedAt: number;
  captureTarget: HTMLElement | null;
}

/** Public handlers and readonly state returned by `useNuxtArGestures`. */
interface NuxtArGestureControls {
  readonly phase: Readonly<ShallowRef<NuxtArGesturePhase>>;
  readonly pointerCount: Readonly<ShallowRef<number>>;
  readonly selection: Readonly<ShallowRef<readonly unknown[]>>;
  onPointerDown(event: PointerEvent): void;
  onPointerMove(event: PointerEvent): void;
  onPointerUp(event: PointerEvent): void;
  onPointerCancel(event: PointerEvent): void;
  onLostPointerCapture(event: PointerEvent): void;
  onWheel(event: WheelEvent): void;
  replaceSelection(selection: unknown | readonly unknown[] | null): void;
  clearSelection(): void;
  resetScale(): void;
  reset(): void;
}

const DEFAULT_DRAG_THRESHOLD = 9;
const DEFAULT_TAP_MAX_DURATION = 500;
const DEFAULT_ROTATION_SPEED = 1;
const DEFAULT_WHEEL_SCALE_SPEED = 0.0015;
const DEFAULT_MINIMUM_SCALE = 0.25;
const DEFAULT_MAXIMUM_SCALE = 4;
const DEFAULT_TRANSLATION_SPEED = 1;

/**
 * Normalizes mouse, pen, and touch Pointer Events into engine-independent AR
 * commands. The consumer remains the sole owner of Three.js transforms.
 */
function useNuxtArGestures(
  options: NuxtArPointerGestureOptions = {},
  handlers: NuxtArGestureHandlers = {},
): NuxtArGestureControls {
  const phase = shallowRef<NuxtArGesturePhase>("idle");
  const pointerCount = shallowRef(0);
  const selection = shallowRef<readonly unknown[]>([]);

  // Pointer samples are hot-loop data and deliberately stay outside Vue's
  // proxy graph. UI consumers receive only phase and pointer-count updates.
  const pointers = new Map<number, PointerSample>();

  let previousCentroidX = 0;
  let previousCentroidY = 0;
  let previousDistance = 0;
  let virtualScale = 1;
  let virtualRotationX = 0;
  let virtualRotationY = 0;
  let publishedRotationX = 0;
  let publishedRotationY = 0;
  let virtualTranslationX = 0;
  let virtualTranslationY = 0;
  let publishedTranslationX = 0;
  let publishedTranslationY = 0;
  let arbitratedControls: NuxtArGestureOptions["orbitControls"] = null;
  let previousControlsEnabled = true;
  let participatedInMultiPointerGesture = false;

  function isEnabled(): boolean {
    return options.enabled !== false;
  }

  function updatePointerCount(): void {
    pointerCount.value = pointers.size;
  }

  /** Temporarily gives this classifier exclusive ownership of shared input. */
  function acquireInputOwnership(): void {
    const controls = options.orbitControls;

    if (!controls || arbitratedControls) {
      return;
    }

    arbitratedControls = controls;
    previousControlsEnabled = controls.enabled;
    controls.enabled = false;
  }

  /** Restores the exact enabled state that existed before the gesture. */
  function releaseInputOwnership(): void {
    if (!arbitratedControls) {
      return;
    }

    arbitratedControls.enabled = previousControlsEnabled;
    arbitratedControls = null;
  }

  function setPhase(nextPhase: NuxtArGesturePhase): void {
    if (phase.value === nextPhase) {
      return;
    }

    phase.value = nextPhase;

    if (nextPhase !== "idle") {
      acquireInputOwnership();
      handlers.onStart?.(nextPhase);
    }
  }

  /** Quantizes a cumulative command while keeping fractional motion buffered. */
  function snapCommand(value: number, step: number | undefined): number {
    if (!step || !Number.isFinite(step) || step <= 0) {
      return value;
    }

    return Math.round(value / step) * step;
  }

  /** Applies rotation snapping before publishing an incremental command. */
  function emitRotation(
    deltaX: number,
    deltaY: number,
    event: PointerEvent,
  ): void {
    virtualRotationX += deltaX;
    virtualRotationY += deltaY;

    const nextX = snapCommand(virtualRotationX, options.rotationSnap);
    const nextY = snapCommand(virtualRotationY, options.rotationSnap);
    const publishedDeltaX = nextX - publishedRotationX;
    const publishedDeltaY = nextY - publishedRotationY;

    publishedRotationX = nextX;
    publishedRotationY = nextY;

    if (
      Math.abs(publishedDeltaX) > Number.EPSILON ||
      Math.abs(publishedDeltaY) > Number.EPSILON
    ) {
      handlers.onRotate?.(publishedDeltaX, publishedDeltaY, event);
    }
  }

  /** Applies translation clamping and snapping before publishing a delta. */
  function emitTranslation(
    deltaX: number,
    deltaY: number,
    event: PointerEvent,
  ): void {
    const bounds = options.translationBounds;
    const minX = bounds?.minX ?? Number.NEGATIVE_INFINITY;
    const maxX = bounds?.maxX ?? Number.POSITIVE_INFINITY;
    const minY = bounds?.minY ?? Number.NEGATIVE_INFINITY;
    const maxY = bounds?.maxY ?? Number.POSITIVE_INFINITY;
    const snap = options.translationSnap;
    const snapX = typeof snap === "number" ? snap : snap?.x;
    const snapY = typeof snap === "number" ? snap : snap?.y;

    virtualTranslationX = Math.min(
      Math.max(minX, maxX),
      Math.max(Math.min(minX, maxX), virtualTranslationX + deltaX),
    );
    virtualTranslationY = Math.min(
      Math.max(minY, maxY),
      Math.max(Math.min(minY, maxY), virtualTranslationY + deltaY),
    );

    const nextX = snapCommand(virtualTranslationX, snapX);
    const nextY = snapCommand(virtualTranslationY, snapY);
    const publishedDeltaX = nextX - publishedTranslationX;
    const publishedDeltaY = nextY - publishedTranslationY;

    publishedTranslationX = nextX;
    publishedTranslationY = nextY;

    if (
      Math.abs(publishedDeltaX) > Number.EPSILON ||
      Math.abs(publishedDeltaY) > Number.EPSILON
    ) {
      handlers.onTranslate?.(publishedDeltaX, publishedDeltaY, event);
    }
  }

  /** Normalizes one hit-test result into a stable, duplicate-free selection. */
  function normalizeSelection(
    value: unknown | readonly unknown[] | null,
  ): readonly unknown[] {
    const values = value === null ? [] : Array.isArray(value) ? value : [value];
    return [...new Set(values)];
  }

  /** Replaces selection and resets virtual constraints for the new target set. */
  function replaceSelection(
    value: unknown | readonly unknown[] | null,
    event: PointerEvent | null = null,
  ): void {
    selection.value = normalizeSelection(value);
    virtualScale = 1;
    virtualRotationX = 0;
    virtualRotationY = 0;
    publishedRotationX = 0;
    publishedRotationY = 0;
    virtualTranslationX = 0;
    virtualTranslationY = 0;
    publishedTranslationX = 0;
    publishedTranslationY = 0;
    handlers.onSelectionChange?.(selection.value, event);
  }

  /** Applies replace, append, or toggle semantics to a raycast hit. */
  function applyHitTestSelection(event: PointerEvent): void {
    if (!options.hitTest) {
      return;
    }

    const hits = normalizeSelection(options.hitTest(event));
    const mode = options.selectionMode ?? "replace";

    if (mode === "replace") {
      replaceSelection(hits, event);
      return;
    }

    const next = new Set(selection.value);

    for (const hit of hits) {
      if (mode === "toggle" && next.has(hit)) {
        next.delete(hit);
      }
      else {
        next.add(hit);
      }
    }

    replaceSelection([...next], event);
  }

  function clearSelection(): void {
    replaceSelection(null);
  }

  /** Applies scale constraints before publishing an incremental factor. */
  function emitScale(
    factor: number,
    event: PointerEvent | WheelEvent,
  ): void {
    if (!Number.isFinite(factor) || factor <= 0) {
      return;
    }

    const minimum = Math.max(
      Number.EPSILON,
      options.minimumScale ?? DEFAULT_MINIMUM_SCALE,
    );
    const maximum = Math.max(minimum, options.maximumScale ?? DEFAULT_MAXIMUM_SCALE);
    const nextScale = Math.min(maximum, Math.max(minimum, virtualScale * factor));
    const constrainedFactor = nextScale / virtualScale;

    virtualScale = nextScale;

    if (Math.abs(constrainedFactor - 1) > Number.EPSILON) {
      handlers.onScale?.(constrainedFactor, event);
    }
  }

  function getPair(): [PointerSample, PointerSample] | null {
    if (pointers.size < 2) {
      return null;
    }

    const iterator = pointers.values();
    const first = iterator.next().value;
    const second = iterator.next().value;

    return first && second ? [first, second] : null;
  }

  function readPairGeometry(pair: [PointerSample, PointerSample]): {
    centroidX: number;
    centroidY: number;
    distance: number;
  } {
    const [first, second] = pair;

    return {
      centroidX: (first.currentX + second.currentX) / 2,
      centroidY: (first.currentY + second.currentY) / 2,
      distance: Math.hypot(
        second.currentX - first.currentX,
        second.currentY - first.currentY,
      ),
    };
  }

  function initializeTransformGesture(): void {
    const pair = getPair();

    if (!pair) {
      return;
    }

    const geometry = readPairGeometry(pair);
    previousCentroidX = geometry.centroidX;
    previousCentroidY = geometry.centroidY;
    previousDistance = geometry.distance;
    setPhase("transforming");
  }

  function onPointerDown(event: PointerEvent): void {
    if (!isEnabled()) {
      return;
    }

    if (options.preventDefault !== false) {
      event.preventDefault();
    }

    const target = event.currentTarget;

    if (options.capturePointer !== false && target instanceof HTMLElement) {
      target.setPointerCapture(event.pointerId);
    }

    pointers.set(event.pointerId, {
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY,
      startedAt: performance.now(),
      captureTarget: target instanceof HTMLElement ? target : null,
    });
    updatePointerCount();

    if (pointers.size === 1) {
      setPhase("pending");
    }
    else {
      participatedInMultiPointerGesture = true;
      initializeTransformGesture();
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const sample = pointers.get(event.pointerId);

    if (!sample || !isEnabled()) {
      return;
    }

    if (options.preventDefault !== false) {
      event.preventDefault();
    }

    const previousX = sample.currentX;
    const previousY = sample.currentY;
    sample.currentX = event.clientX;
    sample.currentY = event.clientY;

    if (pointers.size >= 2) {
      const pair = getPair();

      if (!pair) {
        return;
      }

      const geometry = readPairGeometry(pair);

      if (phase.value !== "transforming") {
        initializeTransformGesture();
        return;
      }

      if (previousDistance > Number.EPSILON) {
        emitScale(geometry.distance / previousDistance, event);
      }

      const centroidDeltaX = geometry.centroidX - previousCentroidX;
      const centroidDeltaY = geometry.centroidY - previousCentroidY;

      if (options.twoPointerPan === "rotate") {
        const rotationSpeed = options.rotationSpeed ?? DEFAULT_ROTATION_SPEED;
        emitRotation(
          centroidDeltaX * rotationSpeed,
          centroidDeltaY * rotationSpeed,
          event,
        );
      }
      else {
        const translationSpeed = options.translationSpeed ?? DEFAULT_TRANSLATION_SPEED;
        emitTranslation(
          centroidDeltaX * translationSpeed,
          centroidDeltaY * translationSpeed,
          event,
        );
      }

      previousCentroidX = geometry.centroidX;
      previousCentroidY = geometry.centroidY;
      previousDistance = geometry.distance;
      return;
    }

    const travelled = Math.hypot(
      sample.currentX - sample.startX,
      sample.currentY - sample.startY,
    );
    const threshold = options.dragThreshold ?? DEFAULT_DRAG_THRESHOLD;

    if (phase.value === "pending" && travelled >= threshold) {
      setPhase("rotating");
    }

    if (phase.value === "rotating") {
      const speed = options.rotationSpeed ?? DEFAULT_ROTATION_SPEED;
      emitRotation(
        (sample.currentX - previousX) * speed,
        (sample.currentY - previousY) * speed,
        event,
      );
    }
  }

  function finishPointer(event: PointerEvent, cancelled: boolean): void {
    const sample = pointers.get(event.pointerId);

    if (!sample) {
      return;
    }

    const target = sample.captureTarget;

    if (
      options.capturePointer !== false &&
      target instanceof HTMLElement &&
      target.hasPointerCapture(event.pointerId)
    ) {
      target.releasePointerCapture(event.pointerId);
    }

    const wasOnlyPointer = pointers.size === 1;
    const elapsed = performance.now() - sample.startedAt;
    const travelled = Math.hypot(
      sample.currentX - sample.startX,
      sample.currentY - sample.startY,
    );
    const isTap =
      !cancelled &&
      wasOnlyPointer &&
      !participatedInMultiPointerGesture &&
      phase.value === "pending" &&
      elapsed <= (options.tapMaxDuration ?? DEFAULT_TAP_MAX_DURATION) &&
      travelled < (options.dragThreshold ?? DEFAULT_DRAG_THRESHOLD);

    pointers.delete(event.pointerId);
    updatePointerCount();

    if (isTap) {
      applyHitTestSelection(event);
      handlers.onTap?.(event);
    }

    if (pointers.size >= 2) {
      initializeTransformGesture();
      return;
    }

    if (pointers.size === 1) {
      const remaining = pointers.values().next().value;

      if (remaining) {
        remaining.startX = remaining.currentX;
        remaining.startY = remaining.currentY;
        remaining.startedAt = performance.now();
      }

      setPhase("pending");
      return;
    }

    phase.value = "idle";
    participatedInMultiPointerGesture = false;
    releaseInputOwnership();
    handlers.onEnd?.();
  }

  function onPointerUp(event: PointerEvent): void {
    finishPointer(event, false);
  }

  function onPointerCancel(event: PointerEvent): void {
    finishPointer(event, true);
  }

  function onLostPointerCapture(event: PointerEvent): void {
    if (pointers.has(event.pointerId)) {
      finishPointer(event, true);
    }
  }

  function onWheel(event: WheelEvent): void {
    if (!isEnabled() || options.wheelZoom === false) {
      return;
    }

    if (options.preventDefault !== false) {
      event.preventDefault();
    }

    acquireInputOwnership();

    try {
      const speed = options.wheelScaleSpeed ?? DEFAULT_WHEEL_SCALE_SPEED;
      emitScale(Math.exp(-event.deltaY * speed), event);
    }
    finally {
      releaseInputOwnership();
    }
  }

  /** Resets only the cumulative scale clamp after an external size reset. */
  function resetScale(): void {
    virtualScale = 1;
  }

  function reset(): void {
    for (const [pointerId, sample] of pointers) {
      const target = sample.captureTarget;

      if (
        options.capturePointer !== false &&
        target?.hasPointerCapture(pointerId)
      ) {
        target.releasePointerCapture(pointerId);
      }
    }

    pointers.clear();
    updatePointerCount();
    phase.value = "idle";
    virtualScale = 1;
    virtualRotationX = 0;
    virtualRotationY = 0;
    publishedRotationX = 0;
    publishedRotationY = 0;
    virtualTranslationX = 0;
    virtualTranslationY = 0;
    publishedTranslationX = 0;
    publishedTranslationY = 0;
    participatedInMultiPointerGesture = false;
    releaseInputOwnership();
    handlers.onEnd?.();
  }

  return {
    phase: readonly(phase),
    pointerCount: readonly(pointerCount),
    selection: readonly(selection),
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onLostPointerCapture,
    onWheel,
    replaceSelection,
    clearSelection,
    resetScale,
    reset,
  };
}

export { useNuxtArGestures };
export type {
  NuxtArGestureControls,
  NuxtArGestureHandlers,
  NuxtArPointerGestureOptions,
  NuxtArGesturePhase,
};
