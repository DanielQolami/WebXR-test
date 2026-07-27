/** Identifies a third-party engine whose runtime API does not match the adapter contract. */
class NuxtArCompatibilityError extends Error {
  /** Stable machine-readable identifier used by feature controllers and custom UI. */
  readonly code = "engine-api-incompatible" as const;
  readonly engine: string;
  readonly missingMembers: readonly string[];

  constructor(engine: string, missingMembers: readonly string[]) {
    super(
      `${engine} is installed, but its runtime API is missing: ${missingMembers.join(", ")}. ` +
      "Install a compatible release or adapt the raw loader before using this engine.",
    );
    this.name = "NuxtArCompatibilityError";
    this.engine = engine;
    this.missingMembers = missingMembers;
  }
}

/** Represents an untrusted JavaScript module namespace after a runtime shape check. */
type NuxtArModuleNamespace = Record<string, unknown>;

/** Describes a dynamically discovered constructor without constraining newer parameters. */
type NuxtArConstructor<TInstance extends object = object> = new (...args: unknown[]) => TInstance;

/** Narrows an unknown value to a property-readable object. */
function isModuleNamespace(value: unknown): value is NuxtArModuleNamespace {
  return typeof value === "object" && value !== null;
}

/** Converts a dynamic-import result into a namespace while preserving every export. */
function toModuleNamespace(engine: string, value: unknown): NuxtArModuleNamespace {
  if (!isModuleNamespace(value)) {
    throw new NuxtArCompatibilityError(engine, ["module namespace"]);
  }

  return value;
}

/** Reads a named export from either an ESM namespace or its CommonJS default object. */
function readModuleMember(namespace: NuxtArModuleNamespace, name: string): unknown {
  if (name in namespace) {
    return namespace[name];
  }

  const defaultExport = namespace.default;

  if (isModuleNamespace(defaultExport) && name in defaultExport) {
    return defaultExport[name];
  }

  return undefined;
}

/** Requires a callable constructor and reports an actionable compatibility failure. */
function requireConstructor<TInstance extends object>(
  engine: string,
  namespace: NuxtArModuleNamespace,
  name: string,
): NuxtArConstructor<TInstance> {
  const candidate = readModuleMember(namespace, name);

  if (typeof candidate !== "function") {
    throw new NuxtArCompatibilityError(engine, [name]);
  }

  return candidate as NuxtArConstructor<TInstance>;
}

/** Requires the current browser environment before loading a client-only engine. */
function requireBrowser(engine: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    throw new NuxtArCompatibilityError(engine, ["browser environment"]);
  }
}

export {
  NuxtArCompatibilityError,
  isModuleNamespace,
  readModuleMember,
  requireBrowser,
  requireConstructor,
  toModuleNamespace,
};
export type { NuxtArConstructor, NuxtArModuleNamespace };
