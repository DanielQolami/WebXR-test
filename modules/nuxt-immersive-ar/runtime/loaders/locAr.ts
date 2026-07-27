import {
  requireBrowser,
  requireConstructor,
  toModuleNamespace,
} from "./compatibility";
import type {
  NuxtArModuleNamespace,
} from "./compatibility";
import type {
  App as UpstreamApp,
  ClickHandler as UpstreamClickHandler,
  DeviceOrientationControls as UpstreamDeviceOrientationControls,
  EventEmitter as UpstreamEventEmitter,
  LocAR as UpstreamLocAr,
  SphMercProjection as UpstreamSphMercProjection,
  Webcam as UpstreamWebcam,
} from "locar";

/** Supports LocAR 0.2's App façade while retaining verified access to lower-level exports. */
interface NuxtArLocArModule {
  readonly namespace: NuxtArModuleNamespace;
  readonly App: typeof UpstreamApp;
  readonly ClickHandler: typeof UpstreamClickHandler;
  readonly DeviceOrientationControls: typeof UpstreamDeviceOrientationControls;
  readonly EventEmitter: typeof UpstreamEventEmitter;
  readonly LocAR: typeof UpstreamLocAr;
  readonly SphMercProjection: typeof UpstreamSphMercProjection;
  readonly Webcam: typeof UpstreamWebcam;
}

/** Loads LocAR's normal package entry so it shares the consuming application's Three.js. */
async function loadLocAr(): Promise<NuxtArLocArModule> {
  requireBrowser("locar");

  const imported: unknown = await import("locar");
  const namespace = toModuleNamespace("locar", imported);

  return {
    namespace,
    App: requireConstructor(
      "locar",
      namespace,
      "App",
    ) as unknown as typeof UpstreamApp,
    ClickHandler: requireConstructor(
      "locar",
      namespace,
      "ClickHandler",
    ) as unknown as typeof UpstreamClickHandler,
    DeviceOrientationControls: requireConstructor(
      "locar",
      namespace,
      "DeviceOrientationControls",
    ) as unknown as typeof UpstreamDeviceOrientationControls,
    EventEmitter: requireConstructor(
      "locar",
      namespace,
      "EventEmitter",
    ) as unknown as typeof UpstreamEventEmitter,
    LocAR: requireConstructor(
      "locar",
      namespace,
      "LocAR",
    ) as unknown as typeof UpstreamLocAr,
    SphMercProjection: requireConstructor(
      "locar",
      namespace,
      "SphMercProjection",
    ) as unknown as typeof UpstreamSphMercProjection,
    Webcam: requireConstructor(
      "locar",
      namespace,
      "Webcam",
    ) as unknown as typeof UpstreamWebcam,
  };
}

export { loadLocAr };
export type {
  App,
  AppOptions,
  ClickHandler,
  DeviceOrientationControls,
  DeviceOrientationControlsOptions,
  DeviceOrientationErrorEvent,
  DeviceOrientationGrantedEvent,
  EventEmitter,
  GpsOptions,
  GpsReceivedEvent,
  LocAR,
  LonLat,
  Projection,
  ServerLogger,
  SphMercProjection,
  Webcam,
  WebcamErrorEvent,
  WebcamStartedEvent,
} from "locar";
export type { NuxtArLocArModule };
