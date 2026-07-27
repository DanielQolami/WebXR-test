import type { InjectionKey } from "vue";
import { computed, inject, provide, readonly, shallowRef } from "vue";
import type {
  ArContext,
  ArController,
  ArModelState,
  ArRuntimeCommands,
  ArRuntimePort,
  ArSessionState,
} from "./roomTypes";

const arContextKey: InjectionKey<ArContext> = Symbol("ArContext");

/**
 * Creates one session-scoped controller and its private runtime mutation port.
 *
 * This factory deliberately avoids Pinia: an immersive session belongs to one
 * mounted experience and contains browser resources that must never be global.
 */
function createArContext(): ArContext {
  const state = shallowRef<ArSessionState>({ phase: "checking" });
  const modelState = shallowRef<ArModelState>({
    status: "idle",
  });
  const scale = shallowRef(1);

  let activeCommands: ArRuntimeCommands | null = null;

  const phase = computed(() => state.value.phase);
  const isSessionActive = computed(() =>
    ["starting", "scanning", "previewing", "placed", "ending"].includes(
      state.value.phase,
    ),
  );
  const gestureEnabled = computed(() =>
    ["scanning", "previewing", "placed"].includes(state.value.phase),
  );
  const hasSurface = computed(
    () =>
      state.value.phase === "previewing" || state.value.phase === "placed",
  );
  const placed = computed(() => state.value.phase === "placed");
  const scaleModified = computed(() => Math.abs(scale.value - 1) > 0.001);
  const canStart = computed(
    () =>
      state.value.phase === "ready" ||
      (state.value.phase === "error" &&
        state.value.recovery === "start-ar"),
  );
  const canCheckAgain = computed(
    () =>
      state.value.phase === "unsupported" ||
      (state.value.phase === "error" &&
        state.value.recovery === "check-support"),
  );

  function requireCommands(): ArRuntimeCommands {
    if (!activeCommands) {
      throw new Error("The TresJS AR runtime is not ready yet.");
    }

    return activeCommands;
  }

  const controller: ArController = {
    state: readonly(state),
    modelState: readonly(modelState),
    phase,
    isSessionActive,
    gestureEnabled,
    hasSurface,
    placed,
    scale: readonly(scale),
    scaleModified,
    canStart,
    canCheckAgain,
    checkSupport() {
      return requireCommands().checkSupport();
    },
    start(overlayRoot) {
      return requireCommands().start(overlayRoot);
    },
    end() {
      return requireCommands().end();
    },
    reset() {
      requireCommands().reset();
    },
    requestPlacement() {
      requireCommands().requestPlacement();
    },
    rotateByPixels(deltaX) {
      requireCommands().rotateByPixels(deltaX);
    },
    scaleBy(factor) {
      requireCommands().scaleBy(factor);
    },
    resetScale() {
      requireCommands().resetScale();
    },
    translateByPixels(deltaX, deltaY) {
      requireCommands().translateByPixels(deltaX, deltaY);
    },
  };

  const runtime: ArRuntimePort = {
    setState(nextState) {
      state.value = nextState;
    },
    setModelState(nextState) {
      modelState.value = nextState;
    },
    setScale(nextScale) {
      scale.value = nextScale;
    },
    attachCommands(commands) {
      activeCommands = commands;
    },
    detachCommands(commands) {
      if (activeCommands === commands) {
        activeCommands = null;
      }
    },
  };

  return {
    controller,
    runtime,
  };
}

/** Provides the experience-local controller across the Tres custom renderer. */
function provideArContext(context: ArContext): void {
  provide(arContextKey, context);
}

/** Reads the experience-local controller from inside the TresJS scene subtree. */
function useArContext(): ArContext {
  const context = inject(arContextKey);

  if (!context) {
    throw new Error("useArContext() must be used below NuxtArRoom.");
  }

  return context;
}

export { createArContext, provideArContext, useArContext };
