/** Offsets the bottom-centre model pivot from a detected placement surface. */
interface NuxtArModelPlacementOffset {
  /** Horizontal surface-space offset in metres. */
  x?: number;
  /** Surface-normal offset in metres. Negative values lower the model. */
  y?: number;
  /** Surface-space depth offset in metres. */
  z?: number;
}

/** Positions the no-hit WebXR model ghost relative to the device viewport. */
interface NuxtArStartupPreview {
  /** Normalized horizontal viewport position measured from the left edge. */
  screenX?: number;
  /** Normalized vertical viewport position measured from the top edge. */
  screenY?: number;
  /** Model point aligned with the requested screen position. */
  modelAnchor?: "center" | "bottom";
}

/** Describes a portable 3D asset used by preview and immersive feature facades. */
interface NuxtArModel {
  src: string;
  /**
   * Optional author-scaled USDZ/Reality asset for Quick Look.
   *
   * Quick Look uses this file as authored and cannot apply the GLB dimension
   * normalization below. Supply it for Quick Look compatibility across iPhone
   * browsers. Safari can let model-viewer generate a transformed USDZ when
   * runtime dimension normalization is more important than broad iOS support.
   */
  iosSrc?: string;
  alt: string;
  /** Exact height, or maximum height when another dimension is also supplied. */
  realWorldHeight?: number;
  /** Exact width, or maximum width when another dimension is also supplied. */
  realWorldWidth?: number;
  /** Exact depth, or maximum depth when another dimension is also supplied. */
  realWorldDepth?: number;
  /** Optional room-placement adjustment relative to the detected surface. */
  placementOffset?: NuxtArModelPlacementOffset;
  /** WebXR-only framing used while the runtime searches for a surface. */
  startupPreview?: NuxtArStartupPreview;
}

/** Compatibility name retained for existing module consumers. */
type NuxtArModelDescriptor = NuxtArModel;

/** Identifies which presentation boundary is waiting for model data. */
type NuxtArModelLoadingPhase = "preview" | "immersive" | "model-viewer";

/** Scoped values supplied when developers replace a feature's loading UI. */
interface NuxtArModelLoadingSlotProps {
  phase: NuxtArModelLoadingPhase;
  label: string;
  /** Upstream heuristic progress from zero to one, or null when indeterminate. */
  progress: number | null;
}

/** Configures the preview camera controller without adding another dependency. */
interface NuxtArOrbitControlsOptions {
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  dampingFactor?: number;
  enableDamping?: boolean;
  enablePan?: boolean;
  enableRotate?: boolean;
  enableZoom?: boolean;
  maxDistance?: number;
  maxPolarAngle?: number;
  minDistance?: number;
  minPolarAngle?: number;
  /** Disables automatic rotation for reduced-motion users unless explicitly false. */
  respectReducedMotion?: boolean;
  rotateSpeed?: number;
  zoomSpeed?: number;
}

/** Configures pointer gesture thresholds and transform constraints. */
interface NuxtArGestureOptions {
  enabled?: boolean;
  dragThreshold?: number;
  rotationSpeed?: number;
  minimumScale?: number;
  maximumScale?: number;
  scaleStep?: number;
  translationSpeed?: number;
  /** Maps two-pointer centroid movement to plane translation or rotation. */
  twoPointerPan?: NuxtArTwoPointerPanAction;
  wheelZoom?: boolean;
  capturePointer?: boolean;
  /** Quantizes accumulated rotation commands in post-speed pointer units. */
  rotationSnap?: number;
  /** Quantizes accumulated two-pointer translation commands. */
  translationSnap?: number | { x?: number; y?: number };
  /** Constrains accumulated two-pointer translation commands. */
  translationBounds?: NuxtArGestureTranslationBounds;
  /** Optional application raycast/selection resolver invoked for classified taps. */
  hitTest?: (event: PointerEvent) => unknown | readonly unknown[] | null;
  selectionMode?: NuxtArGestureSelectionMode;
  /** OrbitControls-compatible owner disabled while this gesture owns input. */
  orbitControls?: NuxtArGestureArbitrationTarget | null;
}

/** Minimal structural contract used to arbitrate pointer ownership with controls. */
interface NuxtArGestureArbitrationTarget {
  enabled: boolean;
}

/** Clamps accumulated translation while keeping the scene transform external. */
interface NuxtArGestureTranslationBounds {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

/** Controls how hit-tested objects update the composable's selection list. */
type NuxtArGestureSelectionMode = "replace" | "append" | "toggle";

/** Selects the transform produced by a two-pointer centroid pan. */
type NuxtArTwoPointerPanAction = "translate" | "rotate";

/** Mutable transform values produced by the framework-independent gesture core. */
interface NuxtArGestureTransform {
  rotation: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  scale: number;
}

export type {
  NuxtArGestureArbitrationTarget,
  NuxtArGestureOptions,
  NuxtArGestureSelectionMode,
  NuxtArGestureTransform,
  NuxtArGestureTranslationBounds,
  NuxtArModel,
  NuxtArModelDescriptor,
  NuxtArModelLoadingPhase,
  NuxtArModelLoadingSlotProps,
  NuxtArModelPlacementOffset,
  NuxtArStartupPreview,
  NuxtArOrbitControlsOptions,
  NuxtArTwoPointerPanAction,
};
