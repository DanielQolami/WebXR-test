import {
  computed,
  isRef,
  type ComputedRef,
  type ShallowRef,
} from "vue";
import {
  createNuxtArBrowserCapabilityProbe,
  NuxtArControllerError,
} from "../../../core";
import type {
  NuxtArCapabilityProbe,
  NuxtArCapabilitySnapshot,
  NuxtArEngineBinding,
  NuxtArEngineBindings,
  NuxtArEngineId,
  NuxtArEngineStrategy,
  NuxtArFeatureController,
} from "../../../types";

/** Minimal component-expose contract shared by imperative engine adapters. */
interface NuxtArFacadeAdapter {
  readonly instance?: unknown;
  whenReady?(): Promise<object>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** Minimal lossless model-viewer contract used by the immersive facade. */
interface NuxtArFacadeModelViewer {
  readonly element?: unknown;
  whenReady(): Promise<NuxtArFacadeModelViewerElement>;
}

/** Browser element members needed to preserve a synchronous AR activation call. */
interface NuxtArFacadeModelViewerElement extends HTMLElement {
  activateAR?(): Promise<void>;
}

/** Values supplied by every feature facade's default scoped slot. */
interface NuxtArFacadeSlotProps {
  controller: NuxtArFeatureController;
  state: NuxtArFeatureController["state"]["value"];
  capabilities: NuxtArCapabilitySnapshot;
  activeEngine: NuxtArEngineId | null;
  activeAdapter: unknown;
}

/** Unwraps refs exposed directly and refs already unwrapped by Vue's public proxy. */
function readExposedValue(value: unknown): unknown {
  return isRef(value) ? value.value : value;
}

/** Returns the raw upstream instance when available, otherwise the adapter controls. */
function readFacadeAdapterInstance(adapter: NuxtArFacadeAdapter): unknown {
  return readExposedValue(adapter.instance) ?? adapter;
}

/** Distinguishes a constructed raw instance from a still-empty exposed ref. */
function hasFacadeAdapterInstance(adapter: NuxtArFacadeAdapter): boolean {
  const current = readExposedValue(adapter.instance);
  return current !== null && current !== undefined;
}

/** Fails one explicit launch with an actionable engine-specific message. */
function requireFacadeAdapter(
  adapter: NuxtArFacadeAdapter | null,
  engine: NuxtArEngineId,
): NuxtArFacadeAdapter {
  if (!adapter) {
    throw new NuxtArControllerError(
      "adapter-not-ready",
      `The "${engine}" adapter is not connected yet. Wait for the feature action to become available.`,
      { engine },
    );
  }

  return adapter;
}

/** Starts an already-mounted adapter without awaiting before its permission call. */
function launchFacadeAdapter(
  adapterRef: Readonly<ShallowRef<NuxtArFacadeAdapter | null>>,
  engine: NuxtArEngineId,
): Promise<unknown> {
  const adapter = requireFacadeAdapter(adapterRef.value, engine);

  if (adapter.whenReady && !hasFacadeAdapterInstance(adapter)) {
    throw new NuxtArControllerError(
      "adapter-not-ready",
      `The "${engine}" adapter is still loading. Wait for its capability check to finish, then try again.`,
      { engine },
    );
  }

  const startTask = adapter.start();

  return Promise.resolve(startTask).then(() =>
    readFacadeAdapterInstance(adapter),
  );
}

/** Stops the currently mounted adapter and leaves disposal to component ownership. */
async function stopFacadeAdapter(
  adapterRef: Readonly<ShallowRef<NuxtArFacadeAdapter | null>>,
): Promise<void> {
  await adapterRef.value?.stop();
}

/** Creates one raw-adapter strategy with a permission-free browser probe. */
function createFacadeAdapterStrategy(
  engine: NuxtArEngineId,
  adapterRef: Readonly<ShallowRef<NuxtArFacadeAdapter | null>>,
  enabled: boolean,
  check: NuxtArCapabilityProbe = createNuxtArBrowserCapabilityProbe(
    engine,
    enabled,
  ),
): NuxtArEngineStrategy {
  return {
    id: engine,
    async check(context) {
      const result = await check(context);
      const status = typeof result === "string" ? result : result.status;

      if (status === "unavailable" || status === "misconfigured") {
        return result;
      }

      const adapter = requireFacadeAdapter(adapterRef.value, engine);

      try {
        await adapter.whenReady?.();
        return result;
      }
      catch (error) {
        return {
          engine,
          status: "misconfigured",
          reason: "incompatible-api",
          message: `The "${engine}" adapter could not initialize its installed API.`,
          error,
        };
      }
    },
    launch() {
      return launchFacadeAdapter(adapterRef, engine);
    },
    async stop() {
      await stopFacadeAdapter(adapterRef);
    },
    getAdapter() {
      const adapter = adapterRef.value;
      return adapter ? readFacadeAdapterInstance(adapter) : null;
    },
  };
}

/** Reports whether an adapter has completed permission-free construction. */
function isFacadeAdapterReady(adapter: NuxtArFacadeAdapter | null): boolean {
  return Boolean(
    adapter &&
    (!adapter.whenReady || hasFacadeAdapterInstance(adapter)),
  );
}

/** Creates the explicit non-AR branch used at the end of tracking profiles. */
function createFallbackStrategy(): NuxtArEngineStrategy {
  const adapter = Object.freeze({ engine: "fallback" });

  return {
    id: "fallback",
    check: createNuxtArBrowserCapabilityProbe("fallback"),
    launch() {
      return adapter;
    },
    getAdapter() {
      return adapter;
    },
  };
}

/** Returns an untouched binding object for forwarding through `v-bind`. */
function getFacadeEngineBinding(
  bindings: NuxtArEngineBindings,
  engine: NuxtArEngineId,
): NuxtArEngineBinding {
  return bindings[engine] ?? Object.freeze({});
}

/** Finds the engine the controller would choose from its cached advisory results. */
function selectFacadeEngine(
  order: readonly NuxtArEngineId[],
  snapshot: NuxtArCapabilitySnapshot,
): NuxtArEngineId | null {
  for (const engine of order) {
    const status = snapshot.engines[engine]?.status ?? "unknown";

    if (status !== "unavailable" && status !== "misconfigured") {
      return engine;
    }
  }

  return null;
}

/** Delegates facade exposes to the provider-owned controller without duplicating state. */
function createFacadeControllerProxy(
  controllerRef: Readonly<ShallowRef<NuxtArFeatureController | null>>,
): {
  controller: ComputedRef<NuxtArFeatureController | null>;
  check: NuxtArFeatureController["check"];
  launch: NuxtArFeatureController["launch"];
  launchEngine: NuxtArFeatureController["launchEngine"];
  launchFallback: NuxtArFeatureController["launchFallback"];
  stop: NuxtArFeatureController["stop"];
  retry: NuxtArFeatureController["retry"];
  invalidateCapabilities: NuxtArFeatureController["invalidateCapabilities"];
} {
  const controller = computed(() => controllerRef.value);

  /** Retrieves the mounted provider controller for an explicit developer call. */
  function requireController(): NuxtArFeatureController {
    if (!controllerRef.value) {
      throw new NuxtArControllerError(
        "controller-not-ready",
        "The AR feature controller is not mounted yet.",
      );
    }

    return controllerRef.value;
  }

  return {
    controller,
    check: options => requireController().check(options),
    launch: () => requireController().launch(),
    launchEngine: engine => requireController().launchEngine(engine),
    launchFallback: () => requireController().launchFallback(),
    stop: () => requireController().stop(),
    retry: () => requireController().retry(),
    invalidateCapabilities: reason =>
      requireController().invalidateCapabilities(reason),
  };
}

export type {
  NuxtArFacadeAdapter,
  NuxtArFacadeModelViewer,
  NuxtArFacadeModelViewerElement,
  NuxtArFacadeSlotProps,
};
export {
  createFacadeAdapterStrategy,
  createFacadeControllerProxy,
  createFallbackStrategy,
  getFacadeEngineBinding,
  isFacadeAdapterReady,
  readExposedValue,
  selectFacadeEngine,
};
