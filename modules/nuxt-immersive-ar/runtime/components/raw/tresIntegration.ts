import {
  inject,
  onBeforeUnmount,
  watch,
} from "vue";
import type {
  NuxtArCameraLike,
  NuxtArExternalThreeContext,
  NuxtArObject3DLike,
  NuxtArRendererLike,
  NuxtArRenderLoopMode,
} from "./adapterContracts";

/** Structural ref avoids a runtime or type dependency on optional TresJS packages. */
interface NuxtArTresRefLike<T> {
  readonly value: T;
}

/** Frame values supplied by TresJS without copying them into Vue state. */
interface NuxtArTresFrameContext {
  readonly delta: number;
  readonly elapsed?: number;
}

/** Detaches only the callback registered by this adapter. */
interface NuxtArTresLoopSubscription {
  off(): void;
}

/**
 * Structural subset of TresContext used by raw adapters. Keeping this private
 * lets every engine remain installable and usable without `@tresjs/core`.
 */
interface NuxtArTresContextLike {
  readonly scene: NuxtArTresRefLike<NuxtArObject3DLike>;
  readonly camera: {
    readonly activeCamera: NuxtArTresRefLike<NuxtArCameraLike | null>;
  };
  readonly renderer: {
    readonly instance: NuxtArRendererLike;
    readonly loop?: {
      onBeforeLoop?(
        callback: (context: NuxtArTresFrameContext) => void,
      ): NuxtArTresLoopSubscription;
    };
  };
}

/** Reads TresJS's stable provider key without throwing outside TresCanvas. */
function useOptionalNuxtArTresContext(): NuxtArTresContextLike | null {
  return inject<NuxtArTresContextLike | null>("useTres", null);
}

/**
 * Merges explicit props over injected Tres objects. The canvas parent becomes
 * the engine UI/video container so components nested in TresCanvas add no DOM
 * wrapper of their own.
 */
function resolveNuxtArThreeContext(
  tres: NuxtArTresContextLike | null,
  overrides: NuxtArExternalThreeContext,
): NuxtArExternalThreeContext {
  const injectedRenderer = tres?.renderer.instance ?? null;
  const renderer = overrides.renderer ?? injectedRenderer;

  return {
    container: overrides.container ??
      injectedRenderer?.domElement?.parentElement ??
      injectedRenderer?.domElement ??
      null,
    videoElement: overrides.videoElement ?? null,
    renderer,
    scene: overrides.scene ?? tres?.scene.value ?? null,
    camera: overrides.camera ?? tres?.camera.activeCamera.value ?? null,
  };
}

/** Returns true only when Tres will render this exact renderer/scene/camera set. */
function doesTresOwnRender(
  tres: NuxtArTresContextLike | null,
  renderer: NuxtArRendererLike | null | undefined,
  scene: NuxtArObject3DLike | null | undefined,
  camera: NuxtArCameraLike | null | undefined,
): boolean {
  return Boolean(
    tres &&
    tres.renderer.instance === renderer &&
    tres.scene.value === scene &&
    tres.camera.activeCamera.value === camera,
  );
}

/** Reports whether an injected loop can own `auto` frame scheduling. */
function hasTresFrameOwner(tres: NuxtArTresContextLike | null): boolean {
  return typeof tres?.renderer.loop?.onBeforeLoop === "function";
}

/**
 * Advances tracking immediately before Tres renders. This subscribes to the
 * existing loop and never stops it, replaces its render function, or creates a
 * competing requestAnimationFrame.
 */
function useNuxtArTresFrameLoop(
  tres: NuxtArTresContextLike | null,
  renderLoop: () => NuxtArRenderLoopMode,
  isRunning: () => boolean,
  update: (delta: number) => void,
): void {
  let subscription: NuxtArTresLoopSubscription | null = null;

  /** Rebinds only when loop ownership mode changes. */
  function synchronize(): void {
    subscription?.off();
    subscription = null;

    const mode = renderLoop();
    if (!tres || (mode !== "auto" && mode !== "tres")) {
      return;
    }

    subscription = tres.renderer.loop?.onBeforeLoop?.((context) => {
      if (isRunning()) {
        update(context.delta);
      }
    }) ?? null;
  }

  synchronize();
  watch(renderLoop, synchronize);
  onBeforeUnmount(() => subscription?.off());
}

export {
  doesTresOwnRender,
  hasTresFrameOwner,
  resolveNuxtArThreeContext,
  useNuxtArTresFrameLoop,
  useOptionalNuxtArTresContext,
};
export type { NuxtArTresContextLike };
