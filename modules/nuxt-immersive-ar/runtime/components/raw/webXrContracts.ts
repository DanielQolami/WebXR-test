import type {
  NuxtArCameraLike,
  NuxtArObject3DLike,
  NuxtArRendererLike,
} from "./adapterContracts";

/** Structural Three.js WebXR manager used without importing Three.js at runtime. */
interface NuxtArWebXrManagerLike {
  enabled: boolean;
  setReferenceSpaceType?(type: XRReferenceSpaceType): void;
  setSession?(session: XRSession | null): void | Promise<void>;
  getReferenceSpace?(): XRReferenceSpace | null;
}

/** Renderer surface optionally borrowed from TresJS for native session presentation. */
interface NuxtArWebXrRendererLike extends NuxtArRendererLike {
  readonly xr: NuxtArWebXrManagerLike;
}

/** Future-compatible session initialization plus transparent WebXR extension fields. */
interface NuxtArWebXrSessionInit extends XRSessionInit, Record<string, unknown> {}

/** Session extensions remain optional because browsers ship WebXR modules independently. */
interface NuxtArExtendedXrSession extends XRSession {
  requestLightProbe?(options?: Readonly<Record<string, unknown>>): Promise<unknown>;
}

/** Mutable raw session values are kept off Vue's per-frame reactivity path. */
interface NuxtArWebXrInstance extends Record<string, unknown> {
  container: HTMLElement | null;
  videoElement: HTMLVideoElement | null;
  renderer: NuxtArWebXrRendererLike | null;
  scene: NuxtArObject3DLike | null;
  camera: NuxtArCameraLike | null;
  session: NuxtArExtendedXrSession | null;
  referenceSpace: XRReferenceSpace | null;
  viewerSpace: XRReferenceSpace | null;
  hitTestSource: XRHitTestSource | null;
  frame: XRFrame | null;
  hitTestResults: readonly XRHitTestResult[];
  anchors: Set<XRAnchor>;
  planes: XRPlaneSet | null;
  lightProbe: unknown;
}

export type {
  NuxtArExtendedXrSession,
  NuxtArWebXrInstance,
  NuxtArWebXrManagerLike,
  NuxtArWebXrRendererLike,
  NuxtArWebXrSessionInit,
};
