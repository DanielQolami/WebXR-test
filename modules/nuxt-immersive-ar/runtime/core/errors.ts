import type { NuxtArEngineId } from "../types";

/** Stable controller failures allow feature facades to customize recovery UI. */
class NuxtArControllerError extends Error {
  readonly code: string;
  readonly engine: NuxtArEngineId | null;
  override readonly cause: unknown;

  constructor(
    code: string,
    message: string,
    options: { engine?: NuxtArEngineId; cause?: unknown } = {},
  ) {
    super(message);
    this.name = "NuxtArControllerError";
    this.code = code;
    this.engine = options.engine ?? null;
    this.cause = options.cause;
  }
}

export { NuxtArControllerError };
