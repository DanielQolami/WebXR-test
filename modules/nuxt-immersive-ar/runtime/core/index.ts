export {
  checkCameraApiCapability,
  checkLocationArCapability,
  checkWebXrCapability,
  createCapabilityResult,
  createNuxtArBrowserCapabilityProbe,
  isPolicyFeatureAllowed,
} from "./browserCapabilities";
export {
  injectNuxtArController,
  nuxtArControllerKey,
  provideNuxtArController,
} from "./context";
export { NuxtArControllerError } from "./errors";
export {
  hasNuxtArModelDimensions,
  normalizeNuxtArPlacementOffset,
  resolveNuxtArModelDimensions,
  resolveNuxtArModelScale,
} from "./modelDimensions";
export type {
  NuxtArModelSize,
  NuxtArResolvedModelDimensions,
} from "./modelDimensions";
export {
  NuxtArResourceBusyError,
  acquireNuxtArResourceLease,
  getNuxtArResourceLeaseSnapshot,
  releaseNuxtArResourceLease,
} from "./resourceLease";
export type {
  NuxtArResourceLeaseSnapshot,
  NuxtArResourceOwner,
} from "./resourceLease";
