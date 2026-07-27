import {
  inject,
  onBeforeUnmount,
  onMounted,
  readonly,
  shallowRef,
  watch,
} from "vue";
import type {
  ShallowRef,
  WatchStopHandle,
} from "vue";
import { NuxtArCompatibilityError } from "../../loaders/compatibility";
import { nuxtArArJsContextKey } from "./adapterContracts";
import type {
  NuxtArArJsInstance,
  NuxtArArJsMarkerControls,
  NuxtArArJsMarkerOptions,
  NuxtArObject3DLike,
} from "./adapterContracts";
import { normalizeRawAdapterError } from "./rawUtilities";

/** Reactive bindings shared by marker and NFT components. */
interface NuxtArArJsMarkerBindings {
  readonly object: () => NuxtArObject3DLike | null;
  readonly options: () => NuxtArArJsMarkerOptions;
  readonly addToScene: () => boolean;
  readonly configure: () => ((
    controls: NuxtArArJsMarkerControls,
    object: NuxtArObject3DLike,
    root: NuxtArArJsInstance,
  ) => void | Promise<void>) | undefined;
  readonly onEvent: (name: string, payload: unknown) => void;
}

/** Public marker controls shared by declarative marker kinds. */
interface NuxtArArJsMarkerExpose {
  readonly controls: Readonly<ShallowRef<NuxtArArJsMarkerControls | null>>;
  readonly object: Readonly<ShallowRef<NuxtArObject3DLike | null>>;
  readonly visible: Readonly<ShallowRef<boolean>>;
  readonly error: Readonly<ShallowRef<Error | null>>;
  whenReady(): Promise<NuxtArArJsMarkerControls>;
  restart(): Promise<void>;
  dispose(): void;
}

/** Couples one marker control to upstream resources omitted by AR.js disposal. */
interface NuxtArOwnedMarkerControls {
  readonly controls: NuxtArArJsMarkerControls;
  releaseUpstreamResources(): void;
}

/** Internal cancellation never appears as a camera-engine failure to consumers. */
class NuxtArMarkerInitializationCancelledError extends Error {
  constructor() {
    super("AR.js marker initialization was cancelled.");
    this.name = "NuxtArMarkerInitializationCancelledError";
  }
}

/**
 * Creates one AR.js marker control under a root source/context and preserves raw events.
 * Scene objects are borrowed; cleanup detaches but never disposes their geometry/materials.
 */
function useNuxtArArJsMarkerAdapter(
  bindings: NuxtArArJsMarkerBindings,
): NuxtArArJsMarkerExpose {
  const injectedRootContext = inject(nuxtArArJsContextKey);

  if (!injectedRootContext) {
    throw new NuxtArCompatibilityError("@ar-js-org/ar.js", ["NuxtArArJs parent"]);
  }

  const rootContext = injectedRootContext;

  const controls = shallowRef<NuxtArArJsMarkerControls | null>(null);
  const object = shallowRef<NuxtArObject3DLike | null>(null);
  const visible = shallowRef(false);
  const error = shallowRef<Error | null>(null);

  let initializeTask: Promise<NuxtArArJsMarkerControls> | null = null;
  let cancelled = false;
  let operationRevision = 0;
  let cancelRootWait: (() => void) | null = null;
  let stopRootStateWatch: WatchStopHandle | null = null;
  let releaseCurrentTaskResources: (() => void) | null = null;

  /** Forwards original Object3D events while synchronizing the low-frequency visible ref. */
  function onMarkerFound(event: unknown): void {
    visible.value = true;
    bindings.onEvent("markerFound", event);
  }

  /** Forwards original Object3D events while synchronizing the low-frequency visible ref. */
  function onMarkerLost(event: unknown): void {
    visible.value = false;
    bindings.onEvent("markerLost", event);
  }

  /** Waits for initialized ARToolkit state so upstream's 50 Hz init poll is unnecessary. */
  function waitForRunningRoot(): Promise<void> {
    if (rootContext.adapter.state.value.status === "running") {
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const stopWatch = watch(rootContext.adapter.state, (nextState) => {
        if (nextState.status === "running") {
          stopWatch();
          cancelRootWait = null;
          resolve();
        }
        else if (nextState.status === "error" || nextState.status === "disposed") {
          stopWatch();
          cancelRootWait = null;
          reject(nextState.error ?? new Error("The parent AR.js runtime is unavailable."));
        }
      });

      cancelRootWait = () => {
        stopWatch();
        cancelRootWait = null;
        reject(new NuxtArMarkerInitializationCancelledError());
      };
    });
  }

  /** Restores an intercepted browser/controller method to its exact previous shape. */
  function restoreProperty(
    target: object,
    name: PropertyKey,
    descriptor: PropertyDescriptor | undefined,
  ): void {
    if (descriptor) {
      Object.defineProperty(target, name, descriptor);
    }
    else {
      Reflect.deleteProperty(target, name);
    }
  }

  /**
   * Constructs controls while synchronously completing AR.js's delayed init and
   * capturing the NFT worker/listeners that upstream does not expose or dispose.
   */
  function createOwnedControls(
    root: NuxtArArJsInstance,
    markerObject: NuxtArObject3DLike,
    options: NuxtArArJsMarkerOptions,
  ): NuxtArOwnedMarkerControls {
    if (!root.contextInitialized || !root.context.arController) {
      throw new NuxtArCompatibilityError("@ar-js-org/ar.js", [
        "initialized ArToolkitContext.arController",
      ]);
    }

    const controller = root.context.arController;
    const controllerDescriptor = Object.getOwnPropertyDescriptor(controller, "addEventListener");
    const intervalDescriptor = Object.getOwnPropertyDescriptor(window, "setInterval");
    const windowListenerDescriptor = Object.getOwnPropertyDescriptor(window, "addEventListener");
    const workerDescriptor = Object.getOwnPropertyDescriptor(window, "Worker");
    const originalControllerAdd = controller.addEventListener;
    const originalSetInterval = window.setInterval;
    const originalWindowAdd = window.addEventListener;
    const originalWorker = window.Worker;
    const capturedVideoListeners: EventListenerOrEventListenerObject[] = [];
    const capturedControllerListeners: Array<(event: unknown) => void> = [];
    const capturedWorkers: Worker[] = [];
    const isNft = options.type === "nft";

    if (!originalControllerAdd) {
      throw new NuxtArCompatibilityError("@ar-js-org/ar.js", [
        "ArController.addEventListener",
      ]);
    }

    if (isNft && typeof originalWorker !== "function") {
      throw new NuxtArCompatibilityError("@ar-js-org/ar.js", ["Worker"]);
    }

    const immediateMarkerInterval = (
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ): number => {
      if (typeof handler === "function" && timeout === 1000 / 50) {
        handler(...args);
        return -1;
      }

      return Reflect.apply(originalSetInterval, window, [handler, timeout, ...args]) as number;
    };
    const captureControllerListener = (
      name: string,
      listener: (event: unknown) => void,
    ): void => {
      if (name === "getMarker") {
        capturedControllerListeners.push(listener);
      }

      Reflect.apply(originalControllerAdd, controller, [name, listener]);
    };
    const captureWindowListener = (
      name: string,
      listener: EventListenerOrEventListenerObject,
      optionsValue?: boolean | AddEventListenerOptions,
    ): void => {
      if (isNft && name === "arjs-video-loaded") {
        capturedVideoListeners.push(listener);
        return;
      }

      Reflect.apply(originalWindowAdd, window, [name, listener, optionsValue]);
    };

    let createdControls: NuxtArArJsMarkerControls;

    let resourcesReleased = false;

    function cleanupCapturedResources(): void {
      if (resourcesReleased) {
        return;
      }

      resourcesReleased = true;

      for (const listener of capturedControllerListeners) {
        controller.removeEventListener?.("getMarker", listener);
      }

      for (const worker of capturedWorkers) {
        worker.terminate();
      }
    }

    try {
      Reflect.set(controller, "addEventListener", captureControllerListener);
      Reflect.set(window, "setInterval", immediateMarkerInterval);
      Reflect.set(window, "addEventListener", captureWindowListener);

      if (
        controller.addEventListener !== captureControllerListener ||
        window.setInterval !== immediateMarkerInterval ||
        window.addEventListener !== captureWindowListener
      ) {
        throw new NuxtArCompatibilityError("@ar-js-org/ar.js", [
          "replaceable lifecycle hooks for deterministic marker cleanup",
        ]);
      }

      if (isNft && typeof originalWorker === "function") {
        const capturingWorker = new Proxy(originalWorker, {
          construct(target, argumentsList, newTarget) {
            const worker = Reflect.construct(target, argumentsList, newTarget) as Worker;
            capturedWorkers.push(worker);
            return worker;
          },
        });
        Reflect.set(window, "Worker", capturingWorker);

        if (window.Worker !== capturingWorker) {
          throw new NuxtArCompatibilityError("@ar-js-org/ar.js", [
            "replaceable Worker constructor for deterministic NFT cleanup",
          ]);
        }
      }

      createdControls = root.createMarkerControls(markerObject, options);
    }
    catch (cause) {
      cleanupCapturedResources();
      throw cause;
    }
    finally {
      restoreProperty(controller, "addEventListener", controllerDescriptor);
      restoreProperty(window, "setInterval", intervalDescriptor);
      restoreProperty(window, "addEventListener", windowListenerDescriptor);
      restoreProperty(window, "Worker", workerDescriptor);
    }

    try {
      if (isNft) {
        const source = root.source.domElement;

        if (!source) {
          throw new NuxtArCompatibilityError("@ar-js-org/ar.js", [
            "initialized AR.js video source",
          ]);
        }

        const event = new CustomEvent("arjs-video-loaded", {
          detail: { component: source },
        });

        for (const listener of capturedVideoListeners) {
          if (typeof listener === "function") {
            listener.call(window, event);
          }
          else {
            listener.handleEvent(event);
          }
        }
      }
    }
    catch (cause) {
      createdControls.dispose?.();
      cleanupCapturedResources();
      throw cause;
    }

    return {
      controls: createdControls,
      releaseUpstreamResources: cleanupCapturedResources,
    };
  }

  /** Creates controls only after the parent camera/context launch has succeeded. */
  async function initialize(): Promise<NuxtArArJsMarkerControls> {
    if (initializeTask) {
      return initializeTask;
    }

    if (controls.value) {
      return controls.value;
    }

    const revision = operationRevision;
    const task = (async () => {
      const root = await rootContext.adapter.whenReady();
      await waitForRunningRoot();

      if (cancelled || revision !== operationRevision) {
        throw new NuxtArMarkerInitializationCancelledError();
      }

      const markerObject = bindings.object() ?? await root.createGroup();
      const ownedControls = createOwnedControls(
        root,
        markerObject,
        bindings.options(),
      );
      const createdControls = ownedControls.controls;
      let taskAttachedToScene = false;
      let taskListenersAttached = false;
      let taskRemoveFrameCallback: (() => void) | null = null;
      let taskResourcesReleased = false;

      /** Rolls back only this task, preserving any newer initialization. */
      function releaseTaskResources(): void {
        if (taskResourcesReleased) {
          return;
        }

        taskResourcesReleased = true;
        taskRemoveFrameCallback?.();
        taskRemoveFrameCallback = null;

        if (taskListenersAttached) {
          markerObject.removeEventListener?.("markerFound", onMarkerFound);
          markerObject.removeEventListener?.("markerLost", onMarkerLost);
          taskListenersAttached = false;
        }

        if (taskAttachedToScene && markerObject.parent === root.scene) {
          markerObject.parent.remove?.(markerObject);
          taskAttachedToScene = false;
        }

        createdControls.dispose?.();
        ownedControls.releaseUpstreamResources();
      }

      try {
        if (cancelled || revision !== operationRevision) {
          throw new NuxtArMarkerInitializationCancelledError();
        }

        if (bindings.addToScene() && markerObject.parent !== root.scene) {
          root.scene.add?.(markerObject);
          taskAttachedToScene = true;
        }

        markerObject.addEventListener?.("markerFound", onMarkerFound);
        markerObject.addEventListener?.("markerLost", onMarkerLost);
        taskListenersAttached = true;
        visible.value = Boolean(markerObject.visible);

        taskRemoveFrameCallback = root.registerFrameCallback(() => {
          const nextVisible = Boolean(markerObject.visible);

          if (nextVisible === visible.value) {
            return;
          }

          visible.value = nextVisible;
          bindings.onEvent(nextVisible ? "markerFound" : "markerLost", markerObject);
        });

        object.value = markerObject;
        controls.value = createdControls;
        releaseCurrentTaskResources = releaseTaskResources;
        await bindings.configure()?.(createdControls, markerObject, root);

        if (cancelled || revision !== operationRevision) {
          throw new NuxtArMarkerInitializationCancelledError();
        }

        error.value = null;
        bindings.onEvent("ready", createdControls);
        return createdControls;
      }
      catch (cause) {
        if (controls.value === createdControls) {
          releaseControls();
        }
        else {
          releaseTaskResources();
        }

        throw cause;
      }
    })().catch((cause) => {
      if (cause instanceof NuxtArMarkerInitializationCancelledError) {
        throw cause;
      }

      const normalized = normalizeRawAdapterError(cause);
      error.value = normalized;
      bindings.onEvent("error", normalized);
      throw normalized;
    }).finally(() => {
      if (initializeTask === task) {
        initializeTask = null;
      }
    });

    initializeTask = task;
    return task;
  }

  /** Removes current controls while preserving whether future starts are allowed. */
  function releaseControls(): void {
    cancelRootWait?.();
    cancelRootWait = null;
    releaseCurrentTaskResources?.();
    releaseCurrentTaskResources = null;
    controls.value = null;
    object.value = null;
    visible.value = false;
  }

  /** Removes event/frame hooks and only the scene attachment owned by this child. */
  function dispose(): void {
    cancelled = true;
    operationRevision += 1;
    initializeTask = null;
    releaseControls();
  }

  /** Releases stopped-parent resources and allows recreation after the next launch. */
  function suspend(): void {
    operationRevision += 1;
    initializeTask = null;
    releaseControls();
    cancelled = false;
  }

  /** Recreates declarative marker controls after their constructor options change. */
  async function restart(): Promise<void> {
    dispose();
    cancelled = false;
    await initialize();
  }

  onMounted(() => {
    cancelled = false;
    stopRootStateWatch = watch(rootContext.adapter.state, (nextState) => {
      if (nextState.status === "running") {
        void initialize().catch(() => {
          // The error ref and raw error event expose non-cancellation failures.
        });
      }
      else if (controls.value || nextState.status === "stopping") {
        suspend();
      }
    }, { immediate: true });
  });

  onBeforeUnmount(() => {
    stopRootStateWatch?.();
    stopRootStateWatch = null;
    dispose();
  });

  return {
    controls: readonly(controls),
    object: readonly(object),
    visible: readonly(visible),
    error: readonly(error),
    whenReady: initialize,
    restart,
    dispose,
  };
}

export { useNuxtArArJsMarkerAdapter };
export type { NuxtArArJsMarkerBindings, NuxtArArJsMarkerExpose };
