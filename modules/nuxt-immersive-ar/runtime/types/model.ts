/** Describes a portable 3D asset used by preview and immersive feature facades. */
interface NuxtArModelDescriptor {
  src: string;
  iosSrc?: string;
  alt: string;
  /** Real-world model height in metres. */
  realWorldHeight?: number;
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
  NuxtArModelDescriptor,
  NuxtArOrbitControlsOptions,
};
