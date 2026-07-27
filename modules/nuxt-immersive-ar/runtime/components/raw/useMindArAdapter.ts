import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import {
  loadMindArFace,
  loadMindArImage,
} from "../../loaders/mindAr";
import type { NuxtArMindArModule } from "../../loaders/mindAr";
import type {
  NuxtArExternalThreeContext,
  NuxtArMindArInstance,
  NuxtArMindArTrackingCallback,
  NuxtArRawAdapterExpose,
  NuxtArRawConfigure,
  NuxtArRenderLoopMode,
} from "./adapterContracts";
import {
  applyExternalThreeContext,
  readContainerSize,
  removeOwnedElement,
  stopVideoStream,
} from "./rawUtilities";
import { useNuxtArRawAdapter } from "./useRawAdapter";

/** Selects the isolated MindAR bundle used by a raw root component. */
type NuxtArMindArRootMode = "image" | "face";

/** Reactive getters keep the shared lifecycle independent of component prop objects. */
interface NuxtArMindArRootBindings {
  readonly mode: NuxtArMindArRootMode;
  readonly autoStart: () => boolean;
  readonly renderLoop: () => NuxtArRenderLoopMode;
  readonly options: () => Record<string, unknown>;
  readonly externalContext: () => NuxtArExternalThreeContext;
  readonly isTresRenderOwner: (instance: NuxtArMindArInstance) => boolean;
  readonly configure: () => NuxtArRawConfigure<
    NuxtArMindArInstance,
    NuxtArMindArModule<NuxtArMindArInstance>
  > | undefined;
  readonly onEvent: (name: string, payload: unknown) => void;
}

/** Resources created by MindAR's constructor that remain module-owned after overrides. */
interface NuxtArMindArOwnedResources {
  readonly addedNodes: readonly Element[];
  readonly cssRenderer: NuxtArMindArInstance["cssRenderer"];
  readonly externalVideo: HTMLVideoElement | null;
  ownsExternalStream: boolean;
  readonly renderer: NuxtArMindArInstance["renderer"];
}

/** Snapshots direct children that MindAR can append synchronously in its constructor. */
function collectDomChildren(container: HTMLElement): Set<Element> {
  return new Set([
    ...document.head.children,
    ...document.body.children,
    ...container.children,
  ]);
}

/** Returns only nodes appended by one synchronous MindAR constructor call. */
function findAddedDomChildren(container: HTMLElement, before: ReadonlySet<Element>): Element[] {
  return [...collectDomChildren(container)].filter(element => !before.has(element));
}

/**
 * MindAR 1.2.5 installs an anonymous bound resize listener that cannot otherwise be
 * removed. The adapter suppresses that one synchronous registration and owns resize.
 */
function constructMindArInstance(
  namespace: NuxtArMindArModule<NuxtArMindArInstance>,
  options: Record<string, unknown>,
): NuxtArMindArInstance {
  const originalAddEventListener = window.addEventListener;
  const filteredAddEventListener = ((
    type: string,
    listener: EventListenerOrEventListenerObject,
    optionsValue?: boolean | AddEventListenerOptions,
  ): void => {
    if (type !== "resize") {
      Reflect.apply(originalAddEventListener, window, [type, listener, optionsValue]);
    }
  }) as typeof window.addEventListener;

  window.addEventListener = filteredAddEventListener;

  try {
    return new namespace.MindARThree(options);
  }
  finally {
    window.addEventListener = originalAddEventListener;
  }
}

/** Waits for dimensions without consuming or replacing developer video listeners. */
function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    function onLoaded(): void {
      cleanup();
      resolve();
    }

    function onError(): void {
      cleanup();
      reject(video.error ?? new Error("MindAR video metadata failed to load."));
    }

    function cleanup(): void {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
    }

    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
  });
}

/**
 * Adapts MindAR's two Three.js runtimes while preserving their raw namespaces and instances.
 * The constructor runs on mount, but camera permission remains exclusively in start().
 */
function useNuxtArMindArAdapter(
  bindings: NuxtArMindArRootBindings,
): NuxtArRawAdapterExpose<
  NuxtArMindArInstance,
  NuxtArMindArModule<NuxtArMindArInstance>
> & {
  markNeedsRestart(): void;
  registerTrackingCallback(callback: NuxtArMindArTrackingCallback): () => void;
  switchCamera(): Promise<void>;
} {
  const trackingCallbacks = new Set<NuxtArMindArTrackingCallback>();
  const originalControllerUpdates = new WeakMap<
    object,
    NuxtArMindArTrackingCallback | undefined
  >();
  const ownedResources = new WeakMap<NuxtArMindArInstance, NuxtArMindArOwnedResources>();

  /** Uses a borrowed video while owning only a stream the adapter had to create. */
  async function startExternalVideo(
    instance: NuxtArMindArInstance,
    video: HTMLVideoElement,
  ): Promise<void> {
    const resources = ownedResources.get(instance);

    if (!resources) {
      throw new NuxtArCompatibilityError(`mind-ar/${bindings.mode}`, ["owned resources"]);
    }

    instance.video = video;

    if (video.srcObject === null) {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new NuxtArCompatibilityError(`mind-ar/${bindings.mode}`, [
          "navigator.mediaDevices.getUserMedia",
        ]);
      }

      const deviceId = instance.shouldFaceUser ?
        instance.userDeviceId :
        instance.environmentDeviceId;
      let videoConstraints: MediaTrackConstraints;

      if (deviceId) {
        videoConstraints = { deviceId: { exact: deviceId } };
      }
      else {
        const facingMode = instance.shouldFaceUser ? "user" : "environment";
        videoConstraints = { facingMode };
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: videoConstraints,
      });

      video.srcObject = stream;
      resources.ownsExternalStream = true;
    }

    const metadataTask = waitForVideoMetadata(video);
    await Promise.all([video.play(), metadataTask]);
  }

  /** Wraps MindAR's face update callback after start(), when upstream assigns it. */
  function attachTrackingCallbacks(instance: NuxtArMindArInstance): void {
    const controller = instance.controller;

    if (bindings.mode !== "face" || !controller || originalControllerUpdates.has(controller)) {
      return;
    }

    const originalUpdate = controller.onUpdate;
    originalControllerUpdates.set(controller, originalUpdate);
    controller.onUpdate = (update: unknown) => {
      originalUpdate?.(update);

      for (const callback of trackingCallbacks) {
        callback(update);
      }
    };
  }

  /** Restores the exact controller callback installed by MindAR itself. */
  function detachTrackingCallbacks(instance: NuxtArMindArInstance): void {
    const controller = instance.controller;

    if (!controller || !originalControllerUpdates.has(controller)) {
      return;
    }

    controller.onUpdate = originalControllerUpdates.get(controller);
    originalControllerUpdates.delete(controller);
  }

  const adapter = useNuxtArRawAdapter<
    NuxtArMindArInstance,
    NuxtArMindArModule<NuxtArMindArInstance>
  >({
    engine: `mind-ar/${bindings.mode}`,
    autoStart: bindings.autoStart,
    renderLoop: bindings.renderLoop,
    hasExternalFrameOwner(instance) {
      return bindings.isTresRenderOwner(instance);
    },
    externalContext: bindings.externalContext,
    load() {
      if (bindings.mode === "image") {
        return loadMindArImage<NuxtArMindArInstance>();
      }

      return loadMindArFace<NuxtArMindArInstance>();
    },
    create(namespace) {
      const external = bindings.externalContext();
      const container = external.container;

      if (!container) {
        throw new NuxtArCompatibilityError(`mind-ar/${bindings.mode}`, ["container element"]);
      }

      const before = collectDomChildren(container);
      const instance = namespace.validateInstance(
        constructMindArInstance(namespace, {
          ...bindings.options(),
          container,
        }),
      );
      const originalRenderer = instance.renderer;
      const originalCssRenderer = instance.cssRenderer;

      applyExternalThreeContext(instance, external.renderer, external.scene, external.camera);

      if (external.renderer && originalRenderer && originalRenderer !== external.renderer) {
        originalRenderer.dispose?.();
        removeOwnedElement(originalRenderer.domElement, container);
      }

      const resources: NuxtArMindArOwnedResources = {
        addedNodes: findAddedDomChildren(container, before),
        cssRenderer: originalCssRenderer,
        externalVideo: external.videoElement ?? null,
        ownsExternalStream: false,
        renderer: external.renderer ? undefined : originalRenderer,
      };
      ownedResources.set(instance, resources);

      const externalVideo = resources.externalVideo;

      if (externalVideo) {
        instance._startVideo = () => startExternalVideo(instance, externalVideo);
      }

      return instance;
    },
    async configure(instance, context) {
      await bindings.configure()?.(instance, context);
    },
    async start(instance) {
      await instance.start();
      attachTrackingCallbacks(instance);
    },
    async stop(instance) {
      const resources = ownedResources.get(instance);

      try {
        if (resources?.externalVideo) {
          instance.controller?.stopProcessVideo?.();

          if (resources.ownsExternalStream) {
            stopVideoStream(resources.externalVideo);
            resources.ownsExternalStream = false;
          }
        }
        else {
          try {
            await instance.stop();
          }
          finally {
            stopVideoStream(instance.video);
          }
        }
      }
      finally {
        detachTrackingCallbacks(instance);

        if (bindings.mode === "image") {
          instance.controller?.dispose?.();
          instance.controller = undefined;
        }
      }
    },
    disposeInstance(instance) {
      detachTrackingCallbacks(instance);
      instance.controller?.dispose?.();
      instance.controller?.stopProcessVideo?.();
      const resources = ownedResources.get(instance);

      resources?.renderer?.dispose?.();
      resources?.cssRenderer?.dispose?.();

      for (const node of resources?.addedNodes ?? []) {
        node.remove();
      }

      ownedResources.delete(instance);
    },
    resize(instance) {
      const container = bindings.externalContext().container;

      if (!container || !instance.renderer) {
        return;
      }

      if (instance.video && bindings.mode === "image" && instance.resize) {
        instance.resize();
        return;
      }

      if (instance.video && bindings.mode === "face" && instance._resize) {
        instance._resize();
        return;
      }

      const { width, height } = readContainerSize(container);
      instance.renderer.setSize?.(width, height, false);
      instance.cssRenderer?.setSize?.(width, height, false);

      if (instance.camera) {
        instance.camera.aspect = width / height;
        instance.camera.updateProjectionMatrix?.();
      }
    },
    update(instance) {
      if (
        !bindings.isTresRenderOwner(instance) &&
        instance.renderer &&
        instance.scene &&
        instance.camera
      ) {
        instance.renderer.render?.(instance.scene, instance.camera);
      }

      if (instance.cssRenderer && instance.cssScene && instance.camera) {
        instance.cssRenderer.render?.(instance.cssScene, instance.camera);
      }
    },
    onEvent: bindings.onEvent,
  });

  /** Subscribes to the untouched face-controller update object without Vue hot-loop state. */
  function registerTrackingCallback(callback: NuxtArMindArTrackingCallback): () => void {
    trackingCallbacks.add(callback);
    return () => trackingCallbacks.delete(callback);
  }

  /** Forwards MindAR's camera-switch method without re-implementing its device policy. */
  async function switchCamera(): Promise<void> {
    const instance = await adapter.whenReady();
    const resume = adapter.state.value.status === "running" ||
      adapter.state.value.status === "starting";

    if (resume) {
      await adapter.stop();
    }

    instance.shouldFaceUser = !instance.shouldFaceUser;

    if (resume) {
      await adapter.start();
    }
  }

  return {
    ...adapter,
    registerTrackingCallback,
    switchCamera,
  };
}

export { useNuxtArMindArAdapter };
export type { NuxtArMindArRootBindings, NuxtArMindArRootMode };
