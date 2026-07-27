/** Represents an opaque owner that can hold the single camera/XR resource lease. */
type NuxtArResourceOwner = object | symbol;

/** Describes the active browser resource without exposing its owner token. */
interface NuxtArResourceLeaseSnapshot {
  active: boolean;
  label: string | null;
}

/** Reports an attempted second camera or immersive session before prompting. */
class NuxtArResourceBusyError extends Error {
  readonly code = "resource-busy";
  readonly activeLabel: string;

  constructor(activeLabel: string) {
    super(`The AR resource is already owned by "${activeLabel}".`);
    this.name = "NuxtArResourceBusyError";
    this.activeLabel = activeLabel;
  }
}

/**
 * Camera-backed AR runtimes and immersive WebXR share one process-local lease.
 *
 * The lease intentionally rejects instead of queuing: a queued launch would run
 * after the original browser user-activation window and could trigger confusing
 * permission behavior.
 */
let activeLease: { owner: NuxtArResourceOwner; label: string } | null = null;

/** Acquires exclusive camera/XR ownership for one mounted raw adapter. */
function acquireNuxtArResourceLease(
  owner: NuxtArResourceOwner,
  label = "AR experience",
): void {
  if (!activeLease) {
    activeLease = { owner, label };
    return;
  }

  if (activeLease.owner === owner) {
    return;
  }

  throw new NuxtArResourceBusyError(activeLease.label);
}

/** Releases the lease only when the caller still owns it. */
function releaseNuxtArResourceLease(owner: NuxtArResourceOwner): void {
  if (activeLease?.owner === owner) {
    activeLease = null;
  }
}

/** Reads diagnostic lease state without revealing or transferring ownership. */
function getNuxtArResourceLeaseSnapshot(): NuxtArResourceLeaseSnapshot {
  return {
    active: activeLease !== null,
    label: activeLease?.label ?? null,
  };
}

export {
  NuxtArResourceBusyError,
  acquireNuxtArResourceLease,
  getNuxtArResourceLeaseSnapshot,
  releaseNuxtArResourceLease,
};
export type { NuxtArResourceLeaseSnapshot, NuxtArResourceOwner };
