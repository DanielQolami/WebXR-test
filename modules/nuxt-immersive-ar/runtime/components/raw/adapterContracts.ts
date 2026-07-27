import type {
  InjectionKey,
  ShallowRef,
} from "vue";

/** Identifies the lifecycle phase of an imperative AR engine adapter. */
type NuxtArRawAdapterStatus = "idle" |
  "loading" |
  "ready" |
  "starting" |
  "running" |
  "stopping" |
  "error" |
  "disposed";

/** Selects who advances and renders an imperative engine. */
type NuxtArRenderLoopMode = "auto" | "tres" | "engine" | "manual";

/** Immutable public state published at low frequency outside rendering hot paths. */
interface NuxtArRawAdapterState {
  readonly status: NuxtArRawAdapterStatus;
  readonly needsRestart: boolean;
  readonly error: Error | null;
}

/** Preserves an upstream event name and its original, unmodified payload. */
interface NuxtArRawEvent {
  readonly name: string;
  readonly payload: unknown;
}

/** Receives an upstream payload without narrowing or translating it. */
type NuxtArRawEventListener = (payload: unknown) => void;

/** Supports one or many handlers for every current or future upstream event name. */
type NuxtArRawEventListeners = Readonly<Record<
  string,
  NuxtArRawEventListener | readonly NuxtArRawEventListener[] | undefined
>>;

/** Describes optional renderer objects borrowed from a consuming TresJS/Three.js scene. */
interface NuxtArRendererLike {
  readonly domElement?: HTMLCanvasElement;
  render?(scene: object, camera: object): void;
  setSize?(width: number, height: number, updateStyle?: boolean): void;
  setAnimationLoop?(callback: ((time: number) => void) | null): void;
  dispose?(): void;
}

/** Describes the minimal scene-graph operations adapters use without coupling to Three.js. */
interface NuxtArObject3DLike {
  visible?: boolean;
  readonly parent?: NuxtArObject3DLike | null;
  add?(...objects: object[]): unknown;
  remove?(...objects: object[]): unknown;
  dispatchEvent?(event: Readonly<Record<string, unknown>>): void;
  addEventListener?(name: string, listener: (event: unknown) => void): void;
  removeEventListener?(name: string, listener: (event: unknown) => void): void;
}

/** Describes camera members needed by resize and AR.js projection synchronization. */
interface NuxtArCameraLike extends NuxtArObject3DLike {
  aspect?: number;
  readonly projectionMatrix?: {
    copy?(matrix: unknown): unknown;
  };
  updateProjectionMatrix?(): void;
}

/** Values supplied by an application are borrowed and are never disposed by an adapter. */
interface NuxtArExternalThreeContext {
  readonly container?: HTMLElement | null;
  readonly videoElement?: HTMLVideoElement | null;
  readonly renderer?: NuxtArRendererLike | null;
  readonly scene?: NuxtArObject3DLike | null;
  readonly camera?: NuxtArCameraLike | null;
}

/** Context passed before startup so consumers can access and customize raw instances. */
interface NuxtArRawAdapterContext<TNamespace extends object = object> extends NuxtArExternalThreeContext {
  readonly namespace: TNamespace;
  readonly engine: string;
}

/** Imperative hook that can configure every upstream member before permission is requested. */
type NuxtArRawConfigure<TInstance extends object, TNamespace extends object = object> = (
  instance: TInstance,
  context: NuxtArRawAdapterContext<TNamespace>,
) => void | Promise<void>;

/** Public controls shared by every permission-owning raw adapter. */
interface NuxtArRawAdapterExpose<TInstance extends object, TNamespace extends object = object> {
  readonly state: Readonly<ShallowRef<NuxtArRawAdapterState>>;
  readonly instance: Readonly<ShallowRef<TInstance | null>>;
  readonly namespace: Readonly<ShallowRef<TNamespace | null>>;
  whenReady(): Promise<TInstance>;
  start(): Promise<void>;
  stop(): Promise<void>;
  restart(): Promise<void>;
  resize(): void;
  update(delta?: number): void;
  dispose(): Promise<void>;
}

/** Values supplied to default scoped slots for fully custom rendering and controls. */
interface NuxtArRawAdapterSlotProps<TInstance extends object, TNamespace extends object = object>
  extends NuxtArRawAdapterExpose<TInstance, TNamespace> {
  readonly currentState: NuxtArRawAdapterState;
  readonly currentInstance: TInstance | null;
  readonly currentNamespace: TNamespace | null;
}

/** Constructor options accepted by MindAR image tracking at the supported baseline. */
interface NuxtArMindArImageOptions extends Record<string, unknown> {
  container?: HTMLElement;
  environmentDeviceId?: string | null;
  imageTargetSrc?: string;
  maxTrack?: number;
  uiLoading?: string;
  uiScanning?: string;
  uiError?: string;
  filterMinCF?: number;
  filterBeta?: number;
  warmupTolerance?: number;
  missTolerance?: number;
  userDeviceId?: string | null;
}

/** Constructor options accepted by MindAR face tracking at the supported baseline. */
interface NuxtArMindArFaceOptions extends Record<string, unknown> {
  container?: HTMLElement;
  disableFaceMirror?: boolean;
  environmentDeviceId?: string | null;
  filterMinCF?: number;
  filterBeta?: number;
  uiLoading?: string;
  uiScanning?: string;
  uiError?: string;
  userDeviceId?: string | null;
}

/** Raw MindAR anchor with callbacks intentionally left open to upstream additions. */
interface NuxtArMindArAnchor extends Record<string, unknown> {
  css?: boolean;
  group?: NuxtArObject3DLike;
  cssGroup?: NuxtArObject3DLike;
  landmarkIndex?: number;
  onTargetFound?: () => void;
  onTargetLost?: () => void;
  onTargetUpdate?: (matrix: unknown) => void;
  targetIndex?: number;
  visible?: boolean;
}

/** Controller members needed for complete worker and face-processing teardown. */
interface NuxtArMindArControllerLike extends Record<string, unknown> {
  dispose?(): void;
  getLandmarkMatrix?(index: number): unknown;
  onUpdate?: (update: unknown) => void;
  stopProcessVideo?(): void;
}

/** Receives MindAR's original face-controller update object without translation. */
type NuxtArMindArTrackingCallback = (update: unknown) => void;

/** Runtime surface shared by MindAR image and face Three.js integrations. */
interface NuxtArMindArInstance extends Record<string, unknown> {
  renderer?: NuxtArRendererLike;
  cssRenderer?: NuxtArRendererLike;
  scene?: NuxtArObject3DLike;
  cssScene?: NuxtArObject3DLike;
  camera?: NuxtArCameraLike;
  video?: HTMLVideoElement;
  anchors?: NuxtArMindArAnchor[];
  controller?: NuxtArMindArControllerLike;
  faceMeshes?: NuxtArObject3DLike[];
  latestEstimate?: unknown;
  shouldFaceUser?: boolean;
  userDeviceId?: string | null;
  environmentDeviceId?: string | null;
  start(): void | Promise<void>;
  stop(): void | Promise<void>;
  switchCamera?(): void | Promise<void>;
  addAnchor?(index: number): NuxtArMindArAnchor;
  addCSSAnchor?(index: number): NuxtArMindArAnchor;
  addFaceMesh?(): NuxtArObject3DLike;
  getLatestEstimate?(): unknown;
  resize?(): void;
  _resize?(): void;
  _startVideo?(): void | Promise<void>;
}

/** AR.js camera-source options documented by its Three.js adapter. */
interface NuxtArArJsSourceOptions extends Record<string, unknown> {
  sourceType?: "webcam" | "image" | "video";
  sourceUrl?: string;
  deviceId?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  displayWidth?: number;
  displayHeight?: number;
}

/** AR.js tracking-context options documented by its Three.js adapter. */
interface NuxtArArJsContextOptions extends Record<string, unknown> {
  cameraParametersUrl?: string;
  detectionMode?: string;
  matrixCodeType?: string;
  labelingMode?: string;
  patternRatio?: number;
  canvasWidth?: number;
  canvasHeight?: number;
  maxDetectionRate?: number;
  imageSmoothingEnabled?: boolean;
}

/** Marker control options shared by pattern, barcode, unknown, and NFT modes. */
interface NuxtArArJsMarkerOptions extends Record<string, unknown> {
  type?: "pattern" | "barcode" | "unknown" | "nft";
  patternUrl?: string;
  barcodeValue?: number;
  descriptorsUrl?: string;
  size?: number;
  minConfidence?: number;
  changeMatrixMode?: "modelViewMatrix" | "cameraTransformMatrix";
}

/** Structural shape of AR.js's source object, including newer unknown members. */
interface NuxtArArJsSource extends Record<string, unknown> {
  readonly domElement?: HTMLVideoElement | HTMLImageElement;
  readonly ready?: boolean;
  init?(onReady: () => void, onError?: (error: unknown) => void): void;
  onResizeElement?(): void;
  copyElementSizeTo?(element: Element): void;
  stop?(): void | Promise<void>;
  dispose?(): void;
}

/** Raw marker controller returned by AR.js for every supported marker mode. */
interface NuxtArArJsMarkerControls extends Record<string, unknown> {
  dispose?(): void;
}

/** Structural shape of AR.js's tracking context. */
interface NuxtArArJsContext extends Record<string, unknown> {
  readonly arController?: {
    readonly canvas?: HTMLCanvasElement;
    addEventListener?(name: string, listener: (event: unknown) => void): void;
    removeEventListener?(name: string, listener: (event: unknown) => void): void;
    dispose?(): void;
  };
  init?(onReady: () => void): void;
  update?(source: Element): boolean;
  getProjectionMatrix?(): unknown;
}

/** Raw objects owned or borrowed by the root AR.js adapter. */
interface NuxtArArJsInstance extends Record<string, unknown> {
  readonly source: NuxtArArJsSource;
  readonly context: NuxtArArJsContext;
  readonly renderer: NuxtArRendererLike;
  readonly scene: NuxtArObject3DLike;
  readonly camera: NuxtArCameraLike;
  readonly ownsRenderer: boolean;
  readonly ownsSource: boolean;
  readonly ownsContext: boolean;
  readonly borrowsVideoElement: boolean;
  contextInitialized: boolean;
  sourceInitialized: boolean;
  readonly container: HTMLElement;
  createGroup(): Promise<NuxtArObject3DLike>;
  createMarkerControls(
    root: NuxtArObject3DLike,
    options: NuxtArArJsMarkerOptions,
  ): NuxtArArJsMarkerControls;
  registerFrameCallback(callback: (delta: number) => void): () => void;
}

/** LocAR App options remain open so the adapter never filters newer upstream settings. */
interface NuxtArLocArOptions extends Record<string, unknown> {
  cameraOptions?: {
    hFov?: number;
    near?: number;
    far?: number;
  };
  canvas?: HTMLCanvasElement;
  gpsOptions?: {
    gpsMinDistance?: number;
    gpsMinAccuracy?: number;
  };
  videoConstraints?: MediaStreamConstraints;
  deviceOrientationOptions?: Readonly<Record<string, unknown>> & {
    enabled?: boolean;
    enablePermissionDialog?: boolean;
    enableStyling?: boolean;
    orientationChangeThreshold?: number;
    preferConfirmDialog?: boolean;
    smoothingFactor?: number;
  };
  rendererOptions?: Readonly<Record<string, unknown>>;
  serverLogger?: object | null;
  projection?: object;
}

/** Runtime LocAR manager returned by App.start(). */
interface NuxtArLocArManager extends Record<string, unknown> {
  readonly scene?: NuxtArObject3DLike;
  readonly camera?: NuxtArCameraLike;
  add?(
    object: object,
    longitude: number,
    latitude: number,
    elevation?: number,
    properties?: Record<string, unknown>,
  ): unknown;
  addGeoLine?(
    points: Array<[number, number, number?]>,
    material: object,
    lineWidth?: number,
  ): NuxtArObject3DLike;
  eastNorthToWorldCoords?(projectedPosition: [number, number]): [number, number];
  getLastKnownLocation?(): { latitude: number; longitude: number } | null;
  lonLatToWorldCoords?(longitude: number, latitude: number): [number, number];
  setGpsOptions?(options?: { gpsMinDistance?: number; gpsMinAccuracy?: number }): void;
  setProjection?(projection: object): void;
  setWorldPosition?(object: object, longitude: number, latitude: number, elevation?: number): unknown;
  setElevation?(elevation: number): void;
  startGps?(options?: PositionOptions): Promise<boolean>;
  stopGps?(): boolean;
  fakeGps?(
    longitude: number,
    latitude: number,
    elevation?: number | null,
    accuracy?: number,
  ): void;
  on?(name: string, listener: (payload: unknown) => void): void;
  off?(name: string, listener: (payload: unknown) => void): void;
}

/** Managed LocAR graph plus an optional caller-owned upstream App escape hatch. */
interface NuxtArLocArInstance extends Record<string, unknown> {
  app: (Record<string, unknown> & {
    start?(): Promise<NuxtArLocArManager>;
    stop?(): void | Promise<void>;
    update?(): void;
  }) | null;
  locar: NuxtArLocArManager;
  renderer: NuxtArRendererLike | null;
  scene: NuxtArObject3DLike | null;
  camera: NuxtArCameraLike | null;
  video: HTMLVideoElement | null;
  mediaStream: MediaStream | null;
  orientationControls: (Record<string, unknown> & {
    init?(): void;
    connect?(): void;
    disconnect?(): void;
    update?(): void;
    dispose?(): void;
    on?(name: string, listener: (payload: unknown) => void): void;
    off?(name: string, listener: (payload: unknown) => void): void;
  }) | null;
  readonly ownsRenderer: boolean;
  ownsVideoElement: boolean;
  ownsMediaStream: boolean;
  readonly container: HTMLElement;
}

/** Context inherited by MindAR image anchors. */
interface NuxtArMindArImageContext {
  readonly adapter: NuxtArRawAdapterExpose<NuxtArMindArInstance>;
}

/** Context inherited by MindAR face anchors and meshes. */
interface NuxtArMindArFaceContext {
  readonly adapter: NuxtArRawAdapterExpose<NuxtArMindArInstance>;
  registerTrackingCallback(callback: NuxtArMindArTrackingCallback): () => void;
}

/** Context inherited by AR.js marker and NFT controls. */
interface NuxtArArJsRootContext {
  readonly adapter: NuxtArRawAdapterExpose<NuxtArArJsInstance>;
}

/** Context inherited by geographic places. */
interface NuxtArLocArRootContext {
  readonly adapter: NuxtArRawAdapterExpose<NuxtArLocArInstance>;
  whenManagerReady(): Promise<NuxtArLocArManager>;
}

/** Injection keys are symbols so parallel roots cannot leak state across scenes. */
const nuxtArMindArImageContextKey: InjectionKey<NuxtArMindArImageContext> = Symbol("nuxt-ar-mind-image");
const nuxtArMindArFaceContextKey: InjectionKey<NuxtArMindArFaceContext> = Symbol("nuxt-ar-mind-face");
const nuxtArArJsContextKey: InjectionKey<NuxtArArJsRootContext> = Symbol("nuxt-ar-arjs");
const nuxtArLocArContextKey: InjectionKey<NuxtArLocArRootContext> = Symbol("nuxt-ar-locar");

export {
  nuxtArArJsContextKey,
  nuxtArLocArContextKey,
  nuxtArMindArFaceContextKey,
  nuxtArMindArImageContextKey,
};
export type {
  NuxtArArJsContext,
  NuxtArArJsContextOptions,
  NuxtArArJsInstance,
  NuxtArArJsMarkerOptions,
  NuxtArArJsMarkerControls,
  NuxtArArJsRootContext,
  NuxtArArJsSource,
  NuxtArArJsSourceOptions,
  NuxtArCameraLike,
  NuxtArExternalThreeContext,
  NuxtArLocArInstance,
  NuxtArLocArManager,
  NuxtArLocArOptions,
  NuxtArLocArRootContext,
  NuxtArMindArAnchor,
  NuxtArMindArFaceContext,
  NuxtArMindArFaceOptions,
  NuxtArMindArImageContext,
  NuxtArMindArImageOptions,
  NuxtArMindArInstance,
  NuxtArMindArTrackingCallback,
  NuxtArObject3DLike,
  NuxtArRawAdapterContext,
  NuxtArRawAdapterExpose,
  NuxtArRawAdapterSlotProps,
  NuxtArRawAdapterState,
  NuxtArRawAdapterStatus,
  NuxtArRawConfigure,
  NuxtArRawEvent,
  NuxtArRawEventListener,
  NuxtArRawEventListeners,
  NuxtArRendererLike,
  NuxtArRenderLoopMode,
};
