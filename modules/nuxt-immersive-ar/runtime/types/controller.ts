import type { ShallowRef } from "vue";
import type {
  NuxtArCapabilitiesController,
  NuxtArCapabilityCheckOptions,
  NuxtArCapabilityProbe,
  NuxtArCapabilityResult,
  NuxtArCapabilitySnapshot,
  NuxtArEngineId,
} from "./capabilities";

/** Supplies one direct launch with its cached advisory capability and cancellation. */
interface NuxtArEngineLaunchContext {
  readonly engine: NuxtArEngineId;
  readonly capability: NuxtArCapabilityResult;
  readonly signal: AbortSignal;
}

/** Supplies cleanup with the adapter returned by the corresponding launch. */
interface NuxtArEngineStopContext {
  readonly engine: NuxtArEngineId;
  readonly adapter: unknown;
}

/** Strategy boundary used by profiles to connect the controller to raw adapters. */
interface NuxtArEngineStrategy<TAdapter = unknown> {
  readonly id: NuxtArEngineId;
  check?: NuxtArCapabilityProbe;
  launch(context: NuxtArEngineLaunchContext): TAdapter | Promise<TAdapter>;
  stop?(context: NuxtArEngineStopContext): void | Promise<void>;
  getAdapter?(): TAdapter | null;
}

/** Defines an ordered fallback chain without coupling it to presentation. */
interface NuxtArProfile {
  readonly id: string;
  readonly engineOrder: readonly NuxtArEngineId[];
  readonly engines: Readonly<Record<string, NuxtArEngineStrategy | undefined>>;
}

/** Names lifecycle phases with combinations constrained by a discriminated union. */
type NuxtArFeatureState = { readonly status: "idle" } |
  { readonly status: "checking" } |
  { readonly status: "ready" } |
  { readonly status: "launching"; readonly engine: NuxtArEngineId } |
  { readonly status: "active"; readonly engine: NuxtArEngineId } |
  { readonly status: "stopping"; readonly engine: NuxtArEngineId } |
  {
    readonly status: "fallback-ready";
    readonly failedEngine: NuxtArEngineId;
    readonly fallbackEngine: NuxtArEngineId;
    readonly error: unknown;
  } |
  { readonly status: "error"; readonly code: string; readonly error: unknown };

/** Notifies a facade without giving it ownership of controller mutation. */
interface NuxtArControllerCallbacks {
  onCapabilities?(snapshot: NuxtArCapabilitySnapshot): void;
  onStateChange?(state: NuxtArFeatureState): void;
  onEngineChange?(engine: NuxtArEngineId | null): void;
  onLaunched?(engine: NuxtArEngineId, adapter: unknown): void;
  onStopped?(engine: NuxtArEngineId | null): void;
  onFallbackReady?(
    failedEngine: NuxtArEngineId,
    fallbackEngine: NuxtArEngineId,
    error: unknown,
  ): void;
  onError?(error: unknown): void;
}

/** Configures controller lifecycle while retaining explicit launch ownership. */
interface NuxtArControllerOptions extends NuxtArControllerCallbacks {
  autoCheck?: boolean;
  autoRefresh?: boolean;
  disabled?: boolean | (() => boolean);
}

/** Public headless controller shared by feature facades and scoped slots. */
interface NuxtArFeatureController {
  readonly state: Readonly<ShallowRef<NuxtArFeatureState>>;
  readonly capabilities: Readonly<ShallowRef<NuxtArCapabilitySnapshot>>;
  readonly activeEngine: Readonly<ShallowRef<NuxtArEngineId | null>>;
  readonly activeAdapter: Readonly<ShallowRef<unknown>>;
  check(options?: NuxtArCapabilityCheckOptions): Promise<NuxtArCapabilitySnapshot>;
  launch(): Promise<void>;
  launchEngine(engine: NuxtArEngineId): Promise<void>;
  launchFallback(): Promise<void>;
  stop(): Promise<void>;
  retry(): Promise<void>;
  invalidateCapabilities(reason?: string): void;
}

/** Internal controller result also owns deterministic scope cleanup. */
interface NuxtArOwnedFeatureController extends NuxtArFeatureController {
  readonly capabilityController: NuxtArCapabilitiesController;
  dispose(): Promise<void>;
}

/** Future-safe per-engine properties and listeners pass untouched to adapters. */
type NuxtArEngineBinding = Readonly<Record<string, unknown>>;

/** Maps feature engines to transparent raw-adapter bindings. */
type NuxtArEngineBindings = Readonly<
  Partial<Record<NuxtArEngineId, NuxtArEngineBinding>>
>;

/** Common labels used by accessible default feature presentation. */
interface NuxtArFeatureLabels {
  launch?: string;
  fallback?: string;
  retry?: string;
  stop?: string;
  checking?: string;
  unavailable?: string;
  error?: string;
}

/** Shared facade inputs keep engine orchestration consistent across features. */
interface NuxtArFeatureComponentProps {
  engineOrder?: readonly NuxtArEngineId[];
  engineBindings?: NuxtArEngineBindings;
  autoCheck?: boolean;
  selectionMode?: "fallback" | "manual";
  disabled?: boolean;
  ui?: boolean;
  labels?: NuxtArFeatureLabels;
}

export type {
  NuxtArControllerCallbacks,
  NuxtArControllerOptions,
  NuxtArEngineBinding,
  NuxtArEngineBindings,
  NuxtArEngineLaunchContext,
  NuxtArEngineStopContext,
  NuxtArEngineStrategy,
  NuxtArFeatureComponentProps,
  NuxtArFeatureController,
  NuxtArFeatureLabels,
  NuxtArFeatureState,
  NuxtArOwnedFeatureController,
  NuxtArProfile,
};
