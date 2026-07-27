import {
  getCurrentScope,
  onMounted,
  onScopeDispose,
  readonly,
  shallowRef,
  watch,
} from "vue";
import {
  injectNuxtArController,
  NuxtArControllerError,
} from "../core";
import type {
  NuxtArCapabilityResult,
  NuxtArCapabilityCheckOptions,
  NuxtArCapabilitySnapshot,
  NuxtArControllerOptions,
  NuxtArEngineId,
  NuxtArEngineStrategy,
  NuxtArFeatureController,
  NuxtArFeatureState,
  NuxtArOwnedFeatureController,
  NuxtArProfile,
} from "../types";
import { useNuxtArCapabilities } from "./useNuxtArCapabilities";

/** Creates an unknown result when launch is intentionally attempted before checking. */
function getCapability(
  snapshot: NuxtArCapabilitySnapshot,
  engine: NuxtArEngineId,
): NuxtArCapabilityResult {
  return snapshot.engines[engine] ?? {
    engine,
    status: "unknown",
    reason: "support-unknown",
  };
}

/** Converts arbitrary adapter failures into a stable public controller error. */
function normalizeControllerError(
  error: unknown,
  code: string,
  engine: NuxtArEngineId | null,
): NuxtArControllerError {
  if (error instanceof NuxtArControllerError) {
    return error;
  }

  const detail = error instanceof Error ? error.message : "Unknown runtime failure.";
  return new NuxtArControllerError(code, detail, {
    ...(engine ? { engine } : {}),
    cause: error,
  });
}

/**
 * Creates an experience-local fallback controller or reads the nearest provider.
 *
 * Supplying a profile creates and owns new controller state. Calling the
 * composable without arguments reads the controller provided by
 * `NuxtArProvider`, which keeps feature and raw-adapter integration ergonomic.
 */
function useNuxtArController(): NuxtArFeatureController;
function useNuxtArController(
  profile: NuxtArProfile,
  options?: NuxtArControllerOptions,
): NuxtArOwnedFeatureController;
function useNuxtArController(
  profile?: NuxtArProfile,
  options: NuxtArControllerOptions = {},
): NuxtArFeatureController | NuxtArOwnedFeatureController {
  if (!profile) {
    return injectNuxtArController(true);
  }

  /** Retains the overload-narrowed owned profile inside asynchronous closures. */
  const ownedProfile = profile;

  const state = shallowRef<NuxtArFeatureState>({ status: "idle" });
  const activeEngine = shallowRef<NuxtArEngineId | null>(null);
  const activeAdapter = shallowRef<unknown>(null);
  const capabilityController = useNuxtArCapabilities(ownedProfile, {
    autoCheck: false,
    autoRefresh: options.autoRefresh,
  });

  let disposed = false;
  let operationRevision = 0;
  let launchAbortController: AbortController | null = null;
  let pendingLaunch: Promise<void> | null = null;
  let lastAttemptedEngine: NuxtArEngineId | null = null;
  let lastHandledCapabilityRevision = -1;

  /** Reads either a static disabled flag or a component-provided reactive getter. */
  function isDisabled(): boolean {
    return typeof options.disabled === "function" ?
        options.disabled() :
      options.disabled === true;
  }

  /** Publishes one valid state and synchronously informs presentation owners. */
  function setState(nextState: NuxtArFeatureState): void {
    state.value = nextState;
    options.onStateChange?.(nextState);
  }

  /** Publishes active ownership without exposing mutable refs to callbacks. */
  function setActiveEngine(engine: NuxtArEngineId | null): void {
    activeEngine.value = engine;
    options.onEngineChange?.(engine);
  }

  /** Reconciles both explicit checks and automatic environment refreshes once. */
  function handleCapabilitySnapshot(snapshot: NuxtArCapabilitySnapshot): void {
    if (snapshot.checking || snapshot.checkedAt === null) {
      return;
    }

    if (snapshot.revision !== lastHandledCapabilityRevision) {
      lastHandledCapabilityRevision = snapshot.revision;
      options.onCapabilities?.(snapshot);
    }

    if (!["idle", "checking", "ready", "error"].includes(state.value.status)) {
      return;
    }

    if (selectEngine(snapshot)) {
      if (state.value.status !== "ready") {
        setState({ status: "ready" });
      }

      return;
    }

    if (
      state.value.status === "error" &&
      state.value.code === "no-engine-available"
    ) {
      return;
    }

    const error = new NuxtArControllerError(
      "no-engine-available",
      `No engine in the "${ownedProfile.id}" profile is currently available.`,
    );
    setState({ status: "error", code: error.code, error });
    options.onError?.(error);
  }

  /** Finds the next advisory-usable strategy in declared profile order. */
  function selectEngine(
    snapshot: NuxtArCapabilitySnapshot,
    afterEngine: NuxtArEngineId | null = null,
  ): NuxtArEngineId | null {
    const startIndex = afterEngine ?
      ownedProfile.engineOrder.indexOf(afterEngine) + 1 :
      0;

    for (let index = Math.max(0, startIndex); index < ownedProfile.engineOrder.length; index += 1) {
      const engine = ownedProfile.engineOrder[index];

      if (!engine || !ownedProfile.engines[engine]) {
        continue;
      }

      const capability = getCapability(snapshot, engine);

      if (
        capability.status !== "unavailable" &&
        capability.status !== "misconfigured"
      ) {
        return engine;
      }
    }

    return null;
  }

  /** Retrieves a configured strategy with an actionable error for custom profiles. */
  function requireStrategy(engine: NuxtArEngineId): NuxtArEngineStrategy {
    const strategy = ownedProfile.engines[engine];

    if (!strategy) {
      throw new NuxtArControllerError(
        "engine-not-configured",
        `The "${ownedProfile.id}" profile does not configure the "${engine}" engine.`,
        { engine },
      );
    }

    return strategy;
  }

  /** Stops one known strategy and always clears application-owned references. */
  async function stopStrategy(
    engine: NuxtArEngineId,
    strategy: NuxtArEngineStrategy,
    adapter: unknown,
  ): Promise<void> {
    try {
      await strategy.stop?.({ engine, adapter });
    }
    finally {
      if (activeEngine.value === engine) {
        setActiveEngine(null);
        activeAdapter.value = null;
      }
    }
  }

  /** Publishes fallback availability without starting it outside user activation. */
  function handleLaunchFailure(
    engine: NuxtArEngineId,
    error: NuxtArControllerError,
  ): void {
    const fallbackEngine = selectEngine(
      capabilityController.capabilities.value,
      engine,
    );

    if (fallbackEngine) {
      setState({
        status: "fallback-ready",
        failedEngine: engine,
        fallbackEngine,
        error,
      });
      options.onFallbackReady?.(engine, fallbackEngine, error);
    }
    else {
      setState({
        status: "error",
        code: error.code,
        error,
      });
    }

    options.onError?.(error);
  }

  /** Performs one launch while an outer wrapper owns concurrency bookkeeping. */
  async function performLaunch(
    engine: NuxtArEngineId,
    strategy: NuxtArEngineStrategy,
    operation: number,
    abortController: AbortController,
  ): Promise<void> {
    let launchedAdapter: unknown = null;

    try {
      setState({ status: "launching", engine });
      launchedAdapter = await strategy.launch({
        engine,
        capability: getCapability(
          capabilityController.capabilities.value,
          engine,
        ),
        signal: abortController.signal,
      });

      if (
        disposed ||
        abortController.signal.aborted ||
        operation !== operationRevision
      ) {
        await strategy.stop?.({ engine, adapter: launchedAdapter });
        return;
      }

      const adapter = launchedAdapter ?? strategy.getAdapter?.() ?? null;
      activeAdapter.value = adapter;
      setActiveEngine(engine);
      setState({ status: "active", engine });
      options.onLaunched?.(engine, adapter);
    }
    catch (cause) {
      try {
        await strategy.stop?.({ engine, adapter: launchedAdapter });
      }
      catch {
        // The original launch failure remains the useful recovery signal.
      }

      if (
        disposed ||
        abortController.signal.aborted ||
        operation !== operationRevision
      ) {
        return;
      }

      const error = normalizeControllerError(cause, "engine-launch-failed", engine);
      handleLaunchFailure(engine, error);
      throw error;
    }
  }

  /** Checks support without changing an already-active launch state. */
  async function check(
    checkOptions: NuxtArCapabilityCheckOptions = {},
  ): Promise<NuxtArCapabilitySnapshot> {
    const shouldPublishChecking = ["idle", "ready", "error"].includes(
      state.value.status,
    );

    if (shouldPublishChecking) {
      setState({ status: "checking" });
    }

    const snapshot = await capabilityController.check(checkOptions);
    handleCapabilitySnapshot(snapshot);

    return snapshot;
  }

  /** Launches the first advisory-usable engine without awaiting a fresh probe. */
  async function launch(): Promise<void> {
    if (isDisabled()) {
      const error = new NuxtArControllerError(
        "feature-disabled",
        `The "${ownedProfile.id}" AR feature is disabled.`,
      );
      setState({ status: "error", code: error.code, error });
      options.onError?.(error);
      throw error;
    }

    const engine = selectEngine(capabilityController.capabilities.value);

    if (!engine) {
      const error = new NuxtArControllerError(
        "no-engine-available",
        `No engine in the "${ownedProfile.id}" profile is currently available.`,
      );
      setState({ status: "error", code: error.code, error });
      options.onError?.(error);
      throw error;
    }

    await launchEngine(engine);
  }

  /** Launches an explicitly selected engine from the current browser action. */
  async function launchEngine(engine: NuxtArEngineId): Promise<void> {
    if (disposed) {
      throw new NuxtArControllerError(
        "controller-disposed",
        `The "${ownedProfile.id}" AR controller has been disposed.`,
        { engine },
      );
    }

    if (isDisabled()) {
      await launch();
      return;
    }

    if (pendingLaunch) {
      throw new NuxtArControllerError(
        "launch-in-progress",
        "An AR engine launch is already in progress.",
        { engine },
      );
    }

    if (activeEngine.value) {
      throw new NuxtArControllerError(
        "engine-active",
        `Stop the active "${activeEngine.value}" engine, then launch "${engine}" from a fresh user action.`,
        { engine },
      );
    }

    const strategy = requireStrategy(engine);
    const operation = ++operationRevision;
    const abortController = new AbortController();
    launchAbortController = abortController;
    lastAttemptedEngine = engine;

    const launchTask = performLaunch(
      engine,
      strategy,
      operation,
      abortController,
    );
    pendingLaunch = launchTask;

    try {
      await launchTask;
    }
    finally {
      if (pendingLaunch === launchTask) {
        pendingLaunch = null;
        launchAbortController = null;
      }
    }
  }

  /** Launches only the preselected next strategy from a fresh user action. */
  async function launchFallback(): Promise<void> {
    const failedEngine = state.value.status === "fallback-ready" ?
      state.value.failedEngine :
      lastAttemptedEngine;
    const fallbackEngine = failedEngine ?
        selectEngine(capabilityController.capabilities.value, failedEngine) :
      null;

    if (!fallbackEngine) {
      const error = new NuxtArControllerError(
        "no-fallback-available",
        `The "${ownedProfile.id}" AR profile has no remaining fallback engine.`,
      );
      setState({ status: "error", code: error.code, error });
      options.onError?.(error);
      throw error;
    }

    await launchEngine(fallbackEngine);
  }

  /** Stops pending and active work, then returns the controller to ready state. */
  async function stop(): Promise<void> {
    const engine = activeEngine.value;
    const adapter = activeAdapter.value;
    const operation = ++operationRevision;
    launchAbortController?.abort();

    if (pendingLaunch) {
      try {
        await pendingLaunch;
      }
      catch {
        // performLaunch already normalized and published the launch failure.
      }
    }

    if (!engine) {
      if (!disposed && operation === operationRevision) {
        setState({ status: "ready" });
      }

      options.onStopped?.(null);
      return;
    }

    const strategy = requireStrategy(engine);
    setState({ status: "stopping", engine });

    try {
      await stopStrategy(engine, strategy, adapter);

      if (!disposed && operation === operationRevision) {
        setState({ status: "ready" });
      }

      options.onStopped?.(engine);
    }
    catch (cause) {
      const error = normalizeControllerError(cause, "engine-stop-failed", engine);
      setState({ status: "error", code: error.code, error });
      options.onError?.(error);
      throw error;
    }
  }

  /** Retries the last failed engine; fallback remains a separate explicit action. */
  async function retry(): Promise<void> {
    if (lastAttemptedEngine) {
      await launchEngine(lastAttemptedEngine);
      return;
    }

    await launch();
  }

  /** Releases all controller-owned listeners and engine resources on scope exit. */
  async function dispose(): Promise<void> {
    if (disposed) {
      return;
    }

    disposed = true;
    launchAbortController?.abort();

    try {
      await stop();
    }
    catch {
      // stop() already publishes and reports its actionable cleanup failure.
    }
    finally {
      capabilityController.dispose();
    }
  }

  const controller: NuxtArOwnedFeatureController = {
    state: readonly(state),
    capabilities: capabilityController.capabilities,
    activeEngine: readonly(activeEngine),
    activeAdapter: readonly(activeAdapter),
    capabilityController,
    check,
    launch,
    launchEngine,
    launchFallback,
    stop,
    retry,
    invalidateCapabilities: capabilityController.invalidate,
    dispose,
  };

  watch(
    capabilityController.capabilities,
    handleCapabilitySnapshot,
    { flush: "sync" },
  );

  onMounted(() => {
    if (options.autoCheck ?? true) {
      void check();
    }
  });

  if (getCurrentScope()) {
    onScopeDispose(() => {
      void dispose();
    });
  }

  return controller;
}

export { useNuxtArController };
