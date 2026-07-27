/** Names built-in engines while leaving custom profiles open to application engines. */
type NuxtArEngineId = "webxr" |
  "model-viewer" |
  "mindar" |
  "arjs" |
  "locar" |
  "inline" |
  "fallback" |
  (string & Record<never, never>);

/** Describes an advisory, permission-free result from an engine capability probe. */
type NuxtArCapabilityStatus = "available" |
  "unavailable" |
  "unknown" |
  "misconfigured";

/** Stable reason codes let applications translate or customize status messages. */
type NuxtArCapabilityReason = "available" |
  "api-unavailable" |
  "browser-unavailable" |
  "engine-disabled" |
  "insecure-context" |
  "invalid-configuration" |
  "permission-policy" |
  "probe-error" |
  "support-unknown" |
  "unsupported-session" |
  (string & Record<never, never>);

/** Represents the capability of one engine without requesting device permission. */
interface NuxtArCapabilityResult {
  readonly engine: NuxtArEngineId;
  readonly status: NuxtArCapabilityStatus;
  readonly reason: NuxtArCapabilityReason;
  readonly message?: string;
  readonly error?: unknown;
}

/** Supplies cancellation and engine identity to an advisory capability probe. */
interface NuxtArCapabilityProbeContext {
  readonly engine: NuxtArEngineId;
  readonly signal: AbortSignal;
}

/** A probe may return a complete result or just a status for simple integrations. */
type NuxtArCapabilityProbeResult = NuxtArCapabilityStatus |
  Omit<NuxtArCapabilityResult, "engine">;

/** Capability probes must inspect APIs only and must never request permission. */
type NuxtArCapabilityProbe = (
  context: NuxtArCapabilityProbeContext,
) => NuxtArCapabilityProbeResult | Promise<NuxtArCapabilityProbeResult>;

/** Immutable capability cache owned by one mounted AR experience. */
interface NuxtArCapabilitySnapshot {
  readonly engines: Readonly<Record<string, NuxtArCapabilityResult>>;
  readonly checkedAt: number | null;
  readonly checking: boolean;
  readonly revision: number;
}

/** Controls caching and lifecycle refresh behavior for capability detection. */
interface NuxtArCapabilitiesOptions {
  autoCheck?: boolean;
  autoRefresh?: boolean;
}

/** Allows callers to force a fresh browser capability inspection. */
interface NuxtArCapabilityCheckOptions {
  force?: boolean;
}

/** Public control surface for an experience-local capability cache. */
interface NuxtArCapabilitiesController {
  readonly capabilities: Readonly<import("vue").ShallowRef<NuxtArCapabilitySnapshot>>;
  check(options?: NuxtArCapabilityCheckOptions): Promise<NuxtArCapabilitySnapshot>;
  invalidate(reason?: string): void;
  dispose(): void;
}

export type {
  NuxtArCapabilitiesController,
  NuxtArCapabilitiesOptions,
  NuxtArCapabilityCheckOptions,
  NuxtArCapabilityProbe,
  NuxtArCapabilityProbeContext,
  NuxtArCapabilityProbeResult,
  NuxtArCapabilityReason,
  NuxtArCapabilityResult,
  NuxtArCapabilitySnapshot,
  NuxtArCapabilityStatus,
  NuxtArEngineId,
};
