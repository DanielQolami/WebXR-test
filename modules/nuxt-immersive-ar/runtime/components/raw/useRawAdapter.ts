import {
  markRaw,
  onBeforeUnmount,
  onMounted,
  shallowReadonly,
  shallowRef,
} from "vue";
import {
  acquireNuxtArResourceLease,
  releaseNuxtArResourceLease,
} from "../../core/resourceLease";
import type {
  NuxtArExternalThreeContext,
  NuxtArRawAdapterContext,
  NuxtArRawAdapterExpose,
  NuxtArRawAdapterState,
  NuxtArRenderLoopMode,
} from "./adapterContracts";
import { normalizeRawAdapterError } from "./rawUtilities";

/** Internal lifecycle hooks keep unstable engine behavior outside declarative components. */
interface NuxtArRawAdapterHooks<TInstance extends object, TNamespace extends object> {
  readonly engine: string;
  readonly autoStart: () => boolean;
  readonly renderLoop: () => NuxtArRenderLoopMode;
  readonly hasExternalFrameOwner: (instance: TInstance) => boolean;
  readonly externalContext: () => NuxtArExternalThreeContext;
  readonly load: () => Promise<TNamespace>;
  readonly create: (namespace: TNamespace) => TInstance | Promise<TInstance>;
  readonly configure?: (
    instance: TInstance,
    context: NuxtArRawAdapterContext<TNamespace>,
  ) => void | Promise<void>;
  readonly start: (instance: TInstance) => void | Promise<void>;
  readonly cancelStart?: (instance: TInstance) => void;
  readonly stop: (instance: TInstance) => void | Promise<void>;
  readonly disposeInstance?: (instance: TInstance) => void | Promise<void>;
  readonly resize?: (instance: TInstance) => void;
  readonly update?: (instance: TInstance, delta: number) => void;
  readonly onEvent?: (name: string, payload: unknown) => void;
}

/** Creates a fresh immutable state value so consumers never mutate lifecycle internals. */
function createState(
  status: NuxtArRawAdapterState["status"],
  needsRestart = false,
  error: Error | null = null,
): NuxtArRawAdapterState {
  return { status, needsRestart, error };
}

/**
 * Owns loading, permission-sensitive startup, frame scheduling, and deterministic cleanup
 * for an imperative AR engine. It never loads an engine during SSR.
 */
function useNuxtArRawAdapter<TInstance extends object, TNamespace extends object>(
  hooks: NuxtArRawAdapterHooks<TInstance, TNamespace>,
): NuxtArRawAdapterExpose<TInstance, TNamespace> & { markNeedsRestart(): void } {
  const state = shallowRef<NuxtArRawAdapterState>(createState("idle"));
  const instance = shallowRef<TInstance | null>(null);
  const namespace = shallowRef<TNamespace | null>(null);
  const leaseOwner = Symbol(hooks.engine);

  let initializeTask: Promise<TInstance> | null = null;
  let startTask: Promise<void> | null = null;
  let stopTask: Promise<void> | null = null;
  let runtimeFailureTask: Promise<void> | null = null;
  let frameRequest: number | null = null;
  let previousFrameTime: number | null = null;
  let ownsLease = false;
  let disposed = false;
  let stopRequested = false;

  /** Publishes lifecycle changes and forwards them under their unchanged names. */
  function publish(name: string, payload: unknown): void {
    hooks.onEvent?.(name, payload);
  }

  /** Updates public state without proxying the engine instance graph. */
  function setState(
    status: NuxtArRawAdapterState["status"],
    error: Error | null = null,
  ): void {
    state.value = createState(status, state.value.needsRestart, error);
  }

  /** Resolves whether this adapter, rather than TresJS or the consumer, owns RAF. */
  function ownsFrameLoop(): boolean {
    const mode = hooks.renderLoop();

    if (mode === "engine") {
      return true;
    }

    if (mode === "auto") {
      const current = instance.value;
      return !current || !hooks.hasExternalFrameOwner(current);
    }

    return false;
  }

  /**
   * Tears down a runtime that failed in any update owner before another camera
   * engine can acquire the application lease. The original update error remains
   * the primary public state; a teardown failure is reported separately.
   */
  async function cleanupRuntimeFailure(runtimeError: Error): Promise<void> {
    try {
      await stop();
    }
    catch (cause) {
      publish("cleanup-error", normalizeRawAdapterError(cause));
    }

    if (!disposed) {
      state.value = createState("error", state.value.needsRestart, runtimeError);
    }
  }

  /** Handles owned, TresJS, and manual update failures through one cleanup path. */
  function handleRuntimeFailure(cause: unknown): void {
    if (runtimeFailureTask) {
      return;
    }

    const error = normalizeRawAdapterError(cause);
    stopFrameLoop();
    setState("error", error);
    publish("error", error);
    runtimeFailureTask = cleanupRuntimeFailure(error).finally(() => {
      runtimeFailureTask = null;
    });
  }

  /** Runs the unstable engine update hook without allowing a lease-owning runtime to leak. */
  function runUpdate(current: TInstance, delta: number): boolean {
    try {
      hooks.update?.(current, delta);
      return true;
    }
    catch (cause) {
      handleRuntimeFailure(cause);
      return false;
    }
  }

  /** Advances the engine without publishing per-frame values into Vue reactivity. */
  function onAnimationFrame(time: number): void {
    frameRequest = null;

    const current = instance.value;

    if (!current || state.value.status !== "running") {
      return;
    }

    const delta = previousFrameTime === null ? 0 : Math.max(0, (time - previousFrameTime) / 1000);
    previousFrameTime = time;

    if (runUpdate(current, delta) && state.value.status === "running") {
      frameRequest = requestAnimationFrame(onAnimationFrame);
    }
  }

  /** Cancels only the requestAnimationFrame owned by this adapter. */
  function stopFrameLoop(): void {
    if (frameRequest !== null) {
      cancelAnimationFrame(frameRequest);
      frameRequest = null;
    }

    previousFrameTime = null;
  }

  /** Starts an owned loop only when the consumer did not select Tres or manual updates. */
  function startFrameLoop(): void {
    stopFrameLoop();

    if (ownsFrameLoop() && hooks.update) {
      frameRequest = requestAnimationFrame(onAnimationFrame);
    }
  }

  /** Creates and configures the engine without requesting camera or sensor permission. */
  async function initialize(): Promise<TInstance> {
    if (disposed) {
      throw new Error(`${hooks.engine} adapter has been disposed.`);
    }

    if (instance.value) {
      return instance.value;
    }

    if (initializeTask) {
      return initializeTask;
    }

    initializeTask = (async () => {
      setState("loading");
      let createdInstance: TInstance | null = null;

      try {
        const loadedNamespace = markRaw(await hooks.load());
        createdInstance = markRaw(await hooks.create(loadedNamespace));
        const external = hooks.externalContext();
        const context: NuxtArRawAdapterContext<TNamespace> = {
          ...external,
          engine: hooks.engine,
          namespace: loadedNamespace,
        };

        await hooks.configure?.(createdInstance, context);

        if (disposed) {
          throw new Error(`${hooks.engine} adapter was disposed during initialization.`);
        }

        namespace.value = loadedNamespace;
        instance.value = createdInstance;
        state.value = createState("ready");
        publish("ready", createdInstance);
        return createdInstance;
      }
      catch (cause) {
        const error = normalizeRawAdapterError(cause);
        let cleanupError: Error | null = null;

        if (createdInstance) {
          try {
            await hooks.disposeInstance?.(createdInstance);
          }
          catch (cleanupCause) {
            cleanupError = normalizeRawAdapterError(cleanupCause);
          }

          if (instance.value === createdInstance) {
            instance.value = null;
          }
          namespace.value = null;
        }

        if (disposed) {
          state.value = createState("disposed", false, error);
        }
        else {
          setState("error", error);
          publish("error", error);
        }

        if (cleanupError) {
          publish("cleanup-error", cleanupError);
        }

        throw error;
      }
      finally {
        initializeTask = null;
      }
    })();

    return initializeTask;
  }

  /** Returns the initialized raw instance without starting permission-sensitive work. */
  async function whenReady(): Promise<TInstance> {
    return initialize();
  }

  /** Cleans a partial privileged launch and always releases its shared lease. */
  async function cleanupFailedStart(
    current: TInstance,
    startAttempted: boolean,
    cause: unknown,
  ): Promise<never> {
    stopFrameLoop();
    let cleanupError: Error | null = null;

    if (startAttempted) {
      try {
        await hooks.stop(current);
      }
      catch (cleanupCause) {
        cleanupError = normalizeRawAdapterError(cleanupCause);
      }
    }

    if (ownsLease) {
      releaseNuxtArResourceLease(leaseOwner);
      ownsLease = false;
    }

    const error = normalizeRawAdapterError(cause);

    if (disposed) {
      state.value = createState("disposed", false, error);
    }
    else {
      setState("error", error);
      publish("error", error);
    }

    if (cleanupError) {
      publish("cleanup-error", cleanupError);
    }

    throw error;
  }

  /**
   * Invokes the permission-bearing hook before the first promise continuation.
   * Consumers should await `whenReady()` before enabling their launch action.
   */
  function startInitialized(current: TInstance): Promise<void> {
    let startAttempted = false;
    let engineStart: void | Promise<void>;

    try {
      if (disposed || stopRequested) {
        throw new Error(`${hooks.engine} startup was cancelled.`);
      }

      acquireNuxtArResourceLease(leaseOwner, hooks.engine);
      ownsLease = true;
      setState("starting");
      startAttempted = true;

      // Calling the hook is deliberately synchronous with start(). Camera and
      // sensor APIs may otherwise lose the browser's transient user activation.
      engineStart = hooks.start(current);
    }
    catch (cause) {
      return cleanupFailedStart(current, startAttempted, cause);
    }

    return Promise.resolve(engineStart)
      .then(() => {
        if (disposed || stopRequested) {
          throw new Error(`${hooks.engine} startup was cancelled.`);
        }

        state.value = createState("running");
        startFrameLoop();
        publish("start", current);
      })
      .catch(cause => cleanupFailedStart(current, startAttempted, cause));
  }

  /** Tracks one start task without delaying its privileged engine call. */
  function trackStart(task: Promise<void>): Promise<void> {
    const trackedTask = task.finally(() => {
      if (startTask === trackedTask) {
        startTask = null;
      }
    });
    startTask = trackedTask;
    return trackedTask;
  }

  /** Starts the engine and holds the shared camera/session lease until stop completes. */
  function start(): Promise<void> {
    if (disposed) {
      return Promise.reject(new Error(`${hooks.engine} adapter has been disposed.`));
    }

    if (state.value.status === "running") {
      return Promise.resolve();
    }

    if (startTask) {
      return startTask;
    }

    stopRequested = false;
    const current = instance.value;

    if (current) {
      return trackStart(startInitialized(current));
    }

    // Initialization is permission-free, but it cannot preserve a gesture
    // across an asynchronous package load. Declarative facades wait for ready.
    return trackStart(initialize().then(startInitialized));
  }

  /** Stops camera/sensor work while retaining the configured instance for a later start. */
  async function stop(): Promise<void> {
    stopRequested = true;

    if (stopTask) {
      return stopTask;
    }

    if (startTask) {
      const startingInstance = instance.value;

      if (startingInstance) {
        hooks.cancelStart?.(startingInstance);
      }

      try {
        await startTask;
      }
      catch {
        // start() already cleaned partial permission-bearing resources and its lease.
      }

      if (
        !ownsLease &&
        state.value.status !== "running" &&
        state.value.status !== "starting" &&
        state.value.status !== "stopping"
      ) {
        return;
      }
    }

    const current = instance.value;

    if (!current) {
      if (ownsLease) {
        releaseNuxtArResourceLease(leaseOwner);
        ownsLease = false;
      }

      return;
    }

    if (
      !ownsLease &&
      state.value.status !== "running" &&
      state.value.status !== "starting" &&
      state.value.status !== "stopping"
    ) {
      if (disposed) {
        state.value = createState("disposed");
      }

      return;
    }

    stopTask = (async () => {
      stopFrameLoop();
      setState("stopping");

      try {
        await hooks.stop(current);
        state.value = createState(
          disposed ? "disposed" : "ready",
          disposed ? false : state.value.needsRestart,
        );
        publish("stop", current);
      }
      catch (cause) {
        const error = normalizeRawAdapterError(cause);

        if (disposed) {
          state.value = createState("disposed", false, error);
        }
        else {
          setState("error", error);
          publish("error", error);
        }

        throw error;
      }
      finally {
        if (ownsLease) {
          releaseNuxtArResourceLease(leaseOwner);
          ownsLease = false;
        }

        stopTask = null;
      }
    })();

    return stopTask;
  }

  /** Releases the current instance while preserving developer-owned scene resources. */
  async function releaseInstance(): Promise<void> {
    const current = instance.value;

    if (!current) {
      return;
    }

    try {
      await hooks.disposeInstance?.(current);
    }
    finally {
      instance.value = null;
      namespace.value = null;
    }
  }

  /** Reconstructs constructor-bound state and resumes only if the engine was running. */
  async function restart(): Promise<void> {
    const resume = state.value.status === "running" || state.value.status === "starting";

    await stop();
    await releaseInstance();
    state.value = createState("idle");
    await initialize();

    if (resume) {
      await start();
    }
  }

  /** Invokes an engine resize hook without assuming ownership of the application layout. */
  function resize(): void {
    const current = instance.value;

    if (current) {
      hooks.resize?.(current);
    }
  }

  /** Lets TresJS or a manual loop advance the engine with no Vue hot-loop state. */
  function update(delta = 0): void {
    const current = instance.value;

    if (current) {
      runUpdate(current, delta);
    }
  }

  /** Permanently stops this instance; a later whenReady call can initialize a fresh one. */
  async function dispose(): Promise<void> {
    disposed = true;
    stopRequested = true;
    stopFrameLoop();

    try {
      await stop();
    }
    finally {
      await releaseInstance();

      if (ownsLease) {
        releaseNuxtArResourceLease(leaseOwner);
        ownsLease = false;
      }

      state.value = createState("disposed");
      publish("disposed", undefined);
    }
  }

  /** Marks constructor-bound prop changes without restarting a permission-owning engine. */
  function markNeedsRestart(): void {
    if (state.value.status === "idle" || state.value.status === "loading") {
      return;
    }

    if (!state.value.needsRestart) {
      state.value = createState(state.value.status, true, state.value.error);
      publish("restart-required", instance.value);
    }
  }

  onMounted(() => {
    disposed = false;
    stopRequested = false;
    void initialize()
      .then(async () => {
        if (hooks.autoStart()) {
          await start();
        }
      })
      .catch(() => {
        // State and the raw error event already expose initialization failures.
      });
  });

  onBeforeUnmount(() => {
    void dispose().catch(() => {
      // Lifecycle state retains teardown failures after the shared lease is released.
    });
  });

  return {
    state: shallowReadonly(state),
    instance: shallowReadonly(instance),
    namespace: shallowReadonly(namespace),
    whenReady,
    start,
    stop,
    restart,
    resize,
    update,
    dispose,
    markNeedsRestart,
  };
}

export { useNuxtArRawAdapter };
export type { NuxtArRawAdapterHooks };
