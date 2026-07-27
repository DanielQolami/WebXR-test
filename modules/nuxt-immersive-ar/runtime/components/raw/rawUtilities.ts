import type {
  NuxtArCameraLike,
  NuxtArObject3DLike,
  NuxtArRawEventListeners,
  NuxtArRendererLike,
} from "./adapterContracts";

/** Converts thrown primitives and arbitrary objects into stable public Error instances. */
function normalizeRawAdapterError(value: unknown): Error {
  if (value instanceof Error) {
    return value;
  }

  return new Error(typeof value === "string" ? value : "The AR engine failed unexpectedly.");
}

/** Calls every listener registered for an untouched upstream event name. */
function dispatchRawListeners(
  listeners: NuxtArRawEventListeners | undefined,
  name: string,
  payload: unknown,
): void {
  const registered = listeners?.[name];

  if (!registered) {
    return;
  }

  if (typeof registered === "function") {
    registered(payload);
    return;
  }

  for (const listener of registered) {
    listener(payload);
  }
}

/** Assigns a borrowed Three.js object only when a consumer explicitly supplied it. */
function applyExternalThreeContext(
  instance: Record<string, unknown>,
  renderer: NuxtArRendererLike | null | undefined,
  scene: NuxtArObject3DLike | null | undefined,
  camera: NuxtArCameraLike | null | undefined,
): void {
  if (renderer) {
    instance.renderer = renderer;
  }

  if (scene) {
    instance.scene = scene;
  }

  if (camera) {
    instance.camera = camera;
  }
}

/** Stops every MediaStream track reachable through a video element. */
function stopVideoStream(video: HTMLVideoElement | null | undefined): void {
  const stream = video?.srcObject;

  if (stream instanceof MediaStream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  if (video) {
    video.pause();
    video.srcObject = null;
  }
}

/** Returns a container size that remains valid before layout has completed. */
function readContainerSize(container: HTMLElement): { width: number; height: number } {
  return {
    width: Math.max(1, container.clientWidth || window.innerWidth),
    height: Math.max(1, container.clientHeight || window.innerHeight),
  };
}

/** Removes an owned DOM node without disturbing developer-owned container content. */
function removeOwnedElement(element: Element | null | undefined, container: HTMLElement): void {
  if (element?.parentElement === container) {
    element.remove();
  }
}

export {
  applyExternalThreeContext,
  dispatchRawListeners,
  normalizeRawAdapterError,
  readContainerSize,
  removeOwnedElement,
  stopVideoStream,
};
