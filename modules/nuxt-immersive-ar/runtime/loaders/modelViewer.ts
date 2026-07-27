// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- Keeps optional vendor declarations local when disabled runtime roots are excluded.
/// <reference path="./vendor-modules.d.ts" />

import {
  NuxtArCompatibilityError,
  requireBrowser,
} from "./compatibility";
import type { ModelViewerElement } from "@google/model-viewer";
import type { ShallowRef } from "vue";
import type {
  ARStatusDetails,
  ARTrackingDetails,
} from "@google/model-viewer/lib/features/ar.js";
import type { CameraChangeDetails } from "@google/model-viewer/lib/features/controls.js";
import type { ProgressDetails } from "@google/model-viewer/lib/utilities/progress-tracker.js";

/** Exact upstream element constructor while retaining the platform constructor contract. */
type NuxtArModelViewerConstructor = CustomElementConstructor & {
  readonly prototype: ModelViewerElement;
};

/** Strict baseline property bindings derived from the installed upstream element type. */
type NuxtArModelViewerPropertyBindings = Partial<{
  [Key in keyof ModelViewerElement as ModelViewerElement[Key] extends (
    ...args: never[]
  ) => unknown ? never : Key]: ModelViewerElement[Key];
}> & Record<string, unknown>;

/** Error payload dispatched by model-viewer without translating the source failure. */
interface NuxtArModelViewerErrorDetails {
  readonly sourceError?: unknown;
  readonly type: string;
}

/** Animation loop payload dispatched by model-viewer's animation feature. */
interface NuxtArModelViewerLoopDetails {
  readonly count: number;
  readonly name: string;
  readonly uuid: string;
}

/** Renderer scale payload dispatched when model-viewer adapts its effective DPR. */
interface NuxtArModelViewerRenderScaleDetails {
  readonly reportedDpr: number;
  readonly renderedDpr: number;
  readonly minimumDpr: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly reason: string;
}

/** Known custom-element events; arbitrary newer listeners remain valid through `$attrs`. */
interface NuxtArModelViewerEventMap {
  "append-animation": CustomEvent<void>;
  "ar-status": CustomEvent<ARStatusDetails>;
  "ar-tracking": CustomEvent<ARTrackingDetails>;
  "before-render": CustomEvent<void>;
  "camera-change": CustomEvent<CameraChangeDetails>;
  "detach-animation": CustomEvent<void>;
  "environment-change": CustomEvent<void>;
  "error": CustomEvent<NuxtArModelViewerErrorDetails>;
  "finished": CustomEvent<void>;
  "interact-stopped": CustomEvent<CameraChangeDetails>;
  "load": CustomEvent<{ readonly url: string }>;
  "loop": CustomEvent<NuxtArModelViewerLoopDetails>;
  "model-visibility": CustomEvent<{ readonly visible: boolean }>;
  "pause": CustomEvent<void>;
  "play": CustomEvent<void>;
  "poster-dismissed": CustomEvent<void>;
  "progress": CustomEvent<ProgressDetails>;
  "quick-look-button-tapped": CustomEvent<void>;
  "render-scale": CustomEvent<NuxtArModelViewerRenderScaleDetails>;
  "variant-applied": CustomEvent<void>;
}

/** Typed listener conveniences preserve each original event object and detail payload. */
type NuxtArModelViewerEventListeners = Partial<{
  [Name in keyof NuxtArModelViewerEventMap]: (
    event: NuxtArModelViewerEventMap[Name],
  ) => void;
}> & Record<string, unknown>;

/** Fixed upstream slot names; arbitrary hotspot and future slots use the default Vue slot. */
type NuxtArModelViewerFixedSlot = "ar-button" |
  "canvas" |
  "exit-webxr-ar-button" |
  "finger0" |
  "finger1" |
  "interaction-prompt" |
  "pan-target" |
  "poster" |
  "progress-bar";

/** Contains the raw custom-element constructor registered by model-viewer. */
interface NuxtArModelViewerModule {
  readonly constructor: NuxtArModelViewerConstructor;
}

/** Public bridge controls with the complete upstream element type at the verified baseline. */
interface NuxtArModelViewerExpose {
  readonly element: Readonly<ShallowRef<ModelViewerElement | null>>;
  readonly constructor: Readonly<ShallowRef<NuxtArModelViewerConstructor | null>>;
  readonly error: Readonly<ShallowRef<Error | null>>;
  whenReady(): Promise<ModelViewerElement>;
}

let loadTask: Promise<NuxtArModelViewerModule> | null = null;

/**
 * Loads model-viewer only in a browser and returns its real custom-element constructor.
 * Repeated calls share both the browser registration and this loader promise.
 */
async function loadModelViewer(): Promise<NuxtArModelViewerModule> {
  requireBrowser("@google/model-viewer");

  if (loadTask) {
    return loadTask;
  }

  loadTask = (async () => {
    // The published distribution is already bundled for custom-element use.
    // Loading it avoids coupling the runtime to the application's Three.js
    // graph while the upstream declarations remain available to consumers.
    await import("@google/model-viewer/dist/model-viewer.min.js");
    await customElements.whenDefined("model-viewer");

    const constructor = customElements.get("model-viewer");

    if (!constructor) {
      throw new NuxtArCompatibilityError("@google/model-viewer", [
        "customElements['model-viewer']",
      ]);
    }

    const missingMembers = ["activateAR", "getDimensions"].filter(
      member => typeof constructor.prototype[member as keyof HTMLElement] !== "function",
    );

    if (!("scale" in constructor.prototype)) {
      missingMembers.push("scale");
    }

    if (missingMembers.length > 0) {
      throw new NuxtArCompatibilityError("@google/model-viewer", missingMembers);
    }

    return { constructor: constructor as NuxtArModelViewerConstructor };
  })().catch((cause) => {
    loadTask = null;
    throw cause;
  });

  return loadTask;
}

export { loadModelViewer };
export type {
  ModelViewerElement,
  RGB,
  RGBA,
} from "@google/model-viewer";
export type {
  AnnotationInterface,
  HotspotData,
} from "@google/model-viewer/lib/features/annotation.js";
export type {
  AnimationInterface,
} from "@google/model-viewer/lib/features/animation.js";
export type {
  ARInterface,
  ARMode,
  ARStatusDetails,
  ARTrackingDetails,
} from "@google/model-viewer/lib/features/ar.js";
export type {
  A11yTranslationsInterface,
  CameraChangeDetails,
  ControlsInterface,
  Finger,
  InteractionPromptStrategy,
  InteractionPromptStyle,
  SphericalPosition,
  TouchAction,
} from "@google/model-viewer/lib/features/controls.js";
export type {
  EnvironmentInterface,
  ToneMappingValue,
} from "@google/model-viewer/lib/features/environment.js";
export type {
  LoadingAttributeValue,
  LoadingInterface,
  LoadingStaticInterface,
  ModelViewerGlobalConfig,
  RevealAttributeValue,
} from "@google/model-viewer/lib/features/loading.js";
export type {
  SceneGraphInterface,
} from "@google/model-viewer/lib/features/scene-graph.js";
export type {
  StagingInterface,
} from "@google/model-viewer/lib/features/staging.js";
export type {
  Camera,
  EffectComposerInterface,
  FramingInfo,
  RendererInterface,
  Vector2D,
  Vector3D,
} from "@google/model-viewer/lib/model-viewer-base.js";
export type {
  ProgressDetails,
} from "@google/model-viewer/lib/utilities/progress-tracker.js";
export type {
  NuxtArModelViewerConstructor,
  NuxtArModelViewerErrorDetails,
  NuxtArModelViewerEventMap,
  NuxtArModelViewerEventListeners,
  NuxtArModelViewerFixedSlot,
  NuxtArModelViewerLoopDetails,
  NuxtArModelViewerModule,
  NuxtArModelViewerPropertyBindings,
  NuxtArModelViewerRenderScaleDetails,
  NuxtArModelViewerExpose,
};
