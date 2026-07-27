/** Identifies every optional runtime that the module can register. */
type NuxtArOptionalEngineId = "modelViewer" | "mindAr" | "arJs" | "locAr";

/** Enables an engine explicitly or discovers it from the consuming project. */
type NuxtArEngineToggle = boolean | "auto";

/** Defines which engines are available to generated runtime code. */
interface NuxtArEngineOptions {
  webxr?: boolean;
  modelViewer?: NuxtArEngineToggle;
  mindAr?: NuxtArEngineToggle;
  arJs?: NuxtArEngineToggle;
  locAr?: NuxtArEngineToggle;
}

/** Identifies the declarative feature facades supplied by the module. */
type NuxtArFeatureId = "room" |
  "immersive-ar" |
  "image-tracking" |
  "face-tracking" |
  "marker-tracking" |
  "location-ar";

/** Configures the reusable Nuxt immersive-AR module. */
interface NuxtImmersiveArModuleOptions {
  engines?: NuxtArEngineOptions;
  features?: "auto" | NuxtArFeatureId[];
  permissionsPolicy?: false | "merge-self";
  debug?: boolean;
}

/** Records why and at which version an engine was included in the client. */
interface NuxtArResolvedEngine {
  enabled: boolean;
  request: boolean | "auto";
  packageName: string | null;
  minimumVersion: string | null;
  installedVersion: string | null;
}

/** Contains only serializable module state exposed through public runtime config. */
interface NuxtImmersiveArPublicRuntimeConfig {
  engines: {
    webxr: NuxtArResolvedEngine;
    modelViewer: NuxtArResolvedEngine;
    mindAr: NuxtArResolvedEngine;
    arJs: NuxtArResolvedEngine;
    locAr: NuxtArResolvedEngine;
  };
  features: NuxtArFeatureId[];
  debug: boolean;
}

export type {
  NuxtArEngineOptions,
  NuxtArEngineToggle,
  NuxtArFeatureId,
  NuxtArOptionalEngineId,
  NuxtArResolvedEngine,
  NuxtImmersiveArModuleOptions,
  NuxtImmersiveArPublicRuntimeConfig,
};
