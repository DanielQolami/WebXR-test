import {
  getCurrentScope,
  onMounted,
  onScopeDispose,
  readonly,
  shallowRef,
} from "vue";
import type {
  NuxtArCapabilitiesController,
  NuxtArCapabilitiesOptions,
  NuxtArCapabilityCheckOptions,
  NuxtArCapabilityProbeResult,
  NuxtArCapabilityResult,
  NuxtArCapabilitySnapshot,
  NuxtArCapabilityStatus,
  NuxtArEngineId,
  NuxtArProfile,
} from "../types";

/** Structural event surface avoids requiring ambient WebXR types in disabled builds. */
interface BrowserXrEventTarget {
  addEventListener?(name: string, listener: EventListener): void;
  removeEventListener?(name: string, listener: EventListener): void;
}

/** Produces a stable default reason for compact status-only probes. */
function getDefaultReason(status: NuxtArCapabilityStatus): string {
  switch (status) {
    case "available": {
      return "available";
    }
    case "misconfigured": {
      return "invalid-configuration";
    }
    case "unavailable": {
      return "api-unavailable";
    }
    case "unknown": {
      return "support-unknown";
    }
  }
}

/** Normalizes flexible probe output into the public immutable result contract. */
function normalizeProbeResult(
  engine: NuxtArEngineId,
  result: NuxtArCapabilityProbeResult,
): NuxtArCapabilityResult {
  if (typeof result === "string") {
    return {
      engine,
      status: result,
      reason: getDefaultReason(result),
    };
  }

  return {
    ...result,
    engine,
  };
}

/** Creates the pre-hydration snapshot without inspecting any browser globals. */
function createUnknownSnapshot(
  profile: NuxtArProfile,
  revision = 0,
  reason = "support-unknown",
): NuxtArCapabilitySnapshot {
  const engines: Record<string, NuxtArCapabilityResult> = {};

  for (const engine of profile.engineOrder) {
    engines[engine] = Object.freeze({
      engine,
      status: "unknown",
      reason,
    });
  }

  return {
    engines: Object.freeze(engines),
    checkedAt: null,
    checking: false,
    revision,
  };
}

/**
 * Owns permission-free capability detection for one mounted AR experience.
 *
 * Results are shallowly replaced, cached, and invalidated on relevant browser
 * lifecycle changes. Probes run only on the client and receive cancellation.
 */
function useNuxtArCapabilities(
  profile: NuxtArProfile,
  options: NuxtArCapabilitiesOptions = {},
): NuxtArCapabilitiesController {
  const autoCheck = options.autoCheck ?? true;
  const autoRefresh = options.autoRefresh ?? true;
  const capabilities = shallowRef<NuxtArCapabilitySnapshot>(
    createUnknownSnapshot(profile),
  );

  let activeCheck: Promise<NuxtArCapabilitySnapshot> | null = null;
  let activeAbortController: AbortController | null = null;
  let disposed = false;
  let revision = 0;
  let observedXr: BrowserXrEventTarget | null = null;

  /** Publishes a new immutable cache revision in one shallow assignment. */
  function publish(snapshot: NuxtArCapabilitySnapshot): void {
    capabilities.value = Object.freeze(snapshot);
  }

  /** Executes one engine probe and converts failures into an advisory result. */
  async function runProbe(
    engine: NuxtArEngineId,
    signal: AbortSignal,
  ): Promise<NuxtArCapabilityResult> {
    const probe = profile.engines[engine]?.check;

    if (!probe) {
      return {
        engine,
        status: "unknown",
        reason: "support-unknown",
      };
    }

    try {
      const result = await probe({ engine, signal });
      return normalizeProbeResult(engine, result);
    }
    catch (error) {
      if (signal.aborted) {
        return {
          engine,
          status: "unknown",
          reason: "support-unknown",
        };
      }

      return {
        engine,
        status: "unknown",
        reason: "probe-error",
        message: "The capability probe failed without requesting permission.",
        error,
      };
    }
  }

  /** Returns a cached snapshot unless the caller explicitly requests freshness. */
  async function check(
    checkOptions: NuxtArCapabilityCheckOptions = {},
  ): Promise<NuxtArCapabilitySnapshot> {
    if (disposed) {
      return capabilities.value;
    }

    if (!checkOptions.force && capabilities.value.checkedAt !== null) {
      return capabilities.value;
    }

    if (activeCheck) {
      return activeCheck;
    }

    if (typeof window === "undefined") {
      return capabilities.value;
    }

    const checkRevision = ++revision;
    const abortController = new AbortController();
    activeAbortController = abortController;
    publish({
      ...capabilities.value,
      checking: true,
      revision: checkRevision,
    });

    const checkTask = (async (): Promise<NuxtArCapabilitySnapshot> => {
      const results = await Promise.all(
        profile.engineOrder.map(engine =>
          runProbe(engine, abortController.signal),
        ),
      );

      if (
        disposed ||
        abortController.signal.aborted ||
        checkRevision !== revision
      ) {
        return capabilities.value;
      }

      const engines: Record<string, NuxtArCapabilityResult> = {};

      for (const result of results) {
        engines[result.engine] = Object.freeze(result);
      }

      const snapshot: NuxtArCapabilitySnapshot = {
        engines: Object.freeze(engines),
        checkedAt: Date.now(),
        checking: false,
        revision: checkRevision,
      };
      publish(snapshot);
      return snapshot;
    })();

    activeCheck = checkTask;

    try {
      return await checkTask;
    }
    finally {
      if (activeCheck === checkTask) {
        activeCheck = null;
        activeAbortController = null;
      }
    }
  }

  /** Invalidates stale device knowledge without triggering a permission prompt. */
  function invalidate(reason = "support-unknown"): void {
    activeAbortController?.abort();
    activeAbortController = null;
    activeCheck = null;
    publish(createUnknownSnapshot(profile, ++revision, reason));
  }

  /** Invalidates after device changes and refreshes only when opted in. */
  function handleEnvironmentChange(): void {
    invalidate("environment-changed");

    if (autoRefresh) {
      void check({ force: true });
    }
  }

  /** Defers refresh while the document is hidden to avoid unnecessary work. */
  function handleVisibilityChange(): void {
    if (document.visibilityState === "visible") {
      handleEnvironmentChange();
    }
  }

  /** Releases listeners and cancels in-flight probes for the owning scope. */
  function dispose(): void {
    if (disposed) {
      return;
    }

    disposed = true;
    activeAbortController?.abort();
    activeAbortController = null;
    activeCheck = null;

    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }

    if (typeof navigator !== "undefined") {
      navigator.mediaDevices?.removeEventListener(
        "devicechange",
        handleEnvironmentChange,
      );
    }

    observedXr?.removeEventListener?.("devicechange", handleEnvironmentChange);
    observedXr = null;
  }

  onMounted(() => {
    document.addEventListener("visibilitychange", handleVisibilityChange);
    navigator.mediaDevices?.addEventListener(
      "devicechange",
      handleEnvironmentChange,
    );
    const xr = Reflect.get(navigator, "xr");

    if ((typeof xr === "object" && xr !== null) || typeof xr === "function") {
      observedXr = xr as BrowserXrEventTarget;
      observedXr.addEventListener?.("devicechange", handleEnvironmentChange);
    }

    if (autoCheck) {
      void check();
    }
  });

  if (getCurrentScope()) {
    onScopeDispose(dispose);
  }

  return {
    capabilities: readonly(capabilities),
    check,
    invalidate,
    dispose,
  };
}

export { useNuxtArCapabilities };
