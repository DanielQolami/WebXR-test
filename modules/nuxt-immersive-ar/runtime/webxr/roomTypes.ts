import type { ComputedRef, ShallowRef } from "vue";
import type { NuxtArModel } from "../types/model";

/**
 * Describes the placement-owned values passed to a custom TresJS model slot.
 *
 * The slotted model is mounted below the rotation root. It must not apply the
 * hit-test or anchor transform itself.
 */
interface ArModelSlotProps {
  preview: boolean;
  descriptor: NuxtArModel;
  targetHeight: number;
  targetWidth?: number;
  targetDepth?: number;
}

/** Names each user-visible stage in the AR session lifecycle. */
type ArPhase =
  | "checking" |
  "unsupported" |
  "ready" |
  "starting" |
  "scanning" |
  "previewing" |
  "placed" |
  "ending" |
  "error";

/** Identifies why the current browser environment cannot expose immersive AR. */
type ArSupportIssue =
  | "insecure-context" |
  "permissions-policy" |
  "api-unavailable" |
  "immersive-ar-unsupported";

/** Identifies a recoverable failure outside normal capability detection. */
type ArRuntimeIssue =
  | "renderer-unavailable" |
  "support-check-failed" |
  "session-start-failed" |
  "session-end-failed";

/** Describes how a placed object is being kept at its selected pose. */
type ArAnchorState = "pending" | "anchored" | "fallback";

/** Tells the overlay which recovery action is valid for an error state. */
type ArRecoveryAction = "check-support" | "start-ar";

/**
 * Keeps session state combinations valid by construction.
 *
 * Surface availability is represented by `previewing`, while placement and
 * anchor ownership live together in the `placed` variant.
 */
type ArSessionState =
  | { phase: "checking" } |
  {
    phase: "unsupported";
    issue: ArSupportIssue;
    message: string;
  } |
  { phase: "ready" } |
  { phase: "starting" } |
  { phase: "scanning" } |
  { phase: "previewing" } |
  {
    phase: "placed";
    anchorState: ArAnchorState;
  } |
  { phase: "ending" } |
  {
    phase: "error";
    issue: ArRuntimeIssue;
    message: string;
    recovery: ArRecoveryAction;
  };

/** Separates asynchronous model loading from the WebXR session lifecycle. */
type ArModelState =
  | { status: "idle" } |
  { status: "loading" } |
  { status: "ready" } |
  {
    status: "error";
    message: string;
  };

/** Defines the commands implemented by the native WebXR runtime. */
interface ArRuntimeCommands {
  checkSupport(): Promise<void>;
  start(overlayRoot: HTMLElement): Promise<void>;
  end(): Promise<void>;
  reset(): void;
  requestPlacement(): void;
  rotateByPixels(deltaX: number): void;
  scaleBy(factor: number): void;
  resetScale(): void;
  translateByPixels(deltaX: number, deltaY: number): void;
}

/**
 * Exposes readonly session state and user commands to the DOM overlay.
 *
 * Mutable resources, transitions, and Three.js frame state remain private to
 * the runtime port.
 */
interface ArController {
  readonly state: Readonly<ShallowRef<ArSessionState>>;
  readonly modelState: Readonly<ShallowRef<ArModelState>>;
  readonly phase: ComputedRef<ArPhase>;
  readonly isSessionActive: ComputedRef<boolean>;
  readonly gestureEnabled: ComputedRef<boolean>;
  readonly hasSurface: ComputedRef<boolean>;
  readonly placed: ComputedRef<boolean>;
  readonly scale: Readonly<ShallowRef<number>>;
  readonly scaleModified: ComputedRef<boolean>;
  readonly canStart: ComputedRef<boolean>;
  readonly canCheckAgain: ComputedRef<boolean>;
  checkSupport(): Promise<void>;
  start(overlayRoot: HTMLElement): Promise<void>;
  end(): Promise<void>;
  reset(): void;
  requestPlacement(): void;
  rotateByPixels(deltaX: number): void;
  scaleBy(factor: number): void;
  resetScale(): void;
  translateByPixels(deltaX: number, deltaY: number): void;
}

/** Gives the scene runtime exclusive authority to publish state transitions. */
interface ArRuntimePort {
  setState(state: ArSessionState): void;
  setModelState(state: ArModelState): void;
  setScale(scale: number): void;
  attachCommands(commands: ArRuntimeCommands): void;
  detachCommands(commands: ArRuntimeCommands): void;
}

/** Connects the DOM overlay and TresJS subtree without introducing global state. */
interface ArContext {
  controller: ArController;
  runtime: ArRuntimePort;
}

export type {
  ArAnchorState,
  ArContext,
  ArController,
  ArModelSlotProps,
  ArModelState,
  ArPhase,
  ArRecoveryAction,
  ArRuntimeCommands,
  ArRuntimeIssue,
  ArRuntimePort,
  ArSessionState,
  ArSupportIssue,
};
