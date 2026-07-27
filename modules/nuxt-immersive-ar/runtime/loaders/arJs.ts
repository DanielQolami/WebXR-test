// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- Keeps optional vendor declarations local when AR.js is disabled.
/// <reference path="./vendor-modules.d.ts" />

import {
  requireBrowser,
  requireConstructor,
  toModuleNamespace,
} from "./compatibility";
import type {
  NuxtArConstructor,
  NuxtArModuleNamespace,
} from "./compatibility";
import type {
  NuxtArArJsContext,
  NuxtArArJsContextOptions,
  NuxtArArJsMarkerControls,
  NuxtArArJsMarkerOptions,
  NuxtArArJsSource,
  NuxtArArJsSourceOptions,
  NuxtArObject3DLike,
} from "../components/raw/adapterContracts";

/** Constructor signatures used by the raw adapter at the supported baseline. */
interface NuxtArArToolkitSourceConstructor {
  new(options?: NuxtArArJsSourceOptions): NuxtArArJsSource;
}

interface NuxtArArToolkitContextConstructor {
  new(options?: NuxtArArJsContextOptions): NuxtArArJsContext;
}

interface NuxtArArMarkerControlsConstructor {
  new(
    context: NuxtArArJsContext,
    object: NuxtArObject3DLike,
    options: NuxtArArJsMarkerOptions,
  ): NuxtArArJsMarkerControls;
}

/** Full Three.js-facing module namespace, including future upstream exports. */
interface NuxtArArJsThreeNamespace extends NuxtArModuleNamespace {
  readonly ArMarkerControls: NuxtArArMarkerControlsConstructor;
  readonly ArMarkerHelper: NuxtArConstructor;
  readonly ArMultiMakersLearning: NuxtArConstructor;
  readonly ArMultiMarkerControls: NuxtArConstructor;
  readonly ArMultiMarkerUtils: NuxtArConstructor;
  readonly ArSmoothedControls: NuxtArConstructor;
  readonly ArToolkitContext: NuxtArArToolkitContextConstructor;
  readonly ArToolkitProfile: NuxtArConstructor;
  readonly ArToolkitSource: NuxtArArToolkitSourceConstructor;
}

/** Full higher-level ARjs namespace, including future upstream exports. */
interface NuxtArArJsApiNamespace extends NuxtArModuleNamespace {
  readonly Anchor?: NuxtArConstructor;
  readonly AnchorDebugUI?: NuxtArConstructor;
  readonly Context?: NuxtArConstructor;
  readonly HitTesting?: NuxtArConstructor;
  readonly Profile?: NuxtArConstructor;
  readonly Session?: NuxtArConstructor;
  readonly SessionDebugUI?: NuxtArConstructor;
  readonly Source?: NuxtArConstructor;
  readonly Utils?: NuxtArConstructor;
}

/** Untouched upstream namespaces grouped for raw bypass access. */
interface NuxtArArJsRawNamespace extends NuxtArModuleNamespace {
  readonly THREEx: NuxtArArJsThreeNamespace;
  readonly ARjs: NuxtArArJsApiNamespace;
}

/** Contains verified adapter constructors and both untouched AR.js namespaces. */
interface NuxtArArJsModule {
  readonly namespace: NuxtArArJsRawNamespace;
  readonly THREEx: NuxtArArJsThreeNamespace;
  readonly ARjs: NuxtArArJsApiNamespace;
  readonly ArToolkitSource: NuxtArArToolkitSourceConstructor;
  readonly ArToolkitContext: NuxtArArToolkitContextConstructor;
  readonly ArMarkerControls: NuxtArArMarkerControlsConstructor;
}

/** Loads AR.js's official ESM Three.js builds without importing its A-Frame entry. */
async function loadArJs(): Promise<NuxtArArJsModule> {
  const engine = "@ar-js-org/ar.js";

  requireBrowser(engine);

  const [threeImported, apiImported]: [unknown, unknown] = await Promise.all([
    import("@ar-js-org/ar.js/three.js/build/ar-threex.mjs"),
    import("@ar-js-org/ar.js/three.js/build/ar.mjs"),
  ]);
  const threeNamespace = toModuleNamespace(engine, threeImported);
  const apiNamespace = toModuleNamespace(engine, apiImported);
  const ArToolkitSource = requireConstructor(engine, threeNamespace, "ArToolkitSource") as
    NuxtArArToolkitSourceConstructor;
  const ArToolkitContext = requireConstructor(engine, threeNamespace, "ArToolkitContext") as
    NuxtArArToolkitContextConstructor;
  const ArMarkerControls = requireConstructor(engine, threeNamespace, "ArMarkerControls") as
    NuxtArArMarkerControlsConstructor;
  const THREEx = threeNamespace as NuxtArArJsThreeNamespace;
  const ARjs = apiNamespace as NuxtArArJsApiNamespace;
  const namespace = Object.freeze({
    THREEx,
    ARjs,
  }) as NuxtArArJsRawNamespace;

  return {
    namespace,
    THREEx,
    ARjs,
    ArToolkitSource,
    ArToolkitContext,
    ArMarkerControls,
  };
}

export { loadArJs };
export type {
  NuxtArArJsApiNamespace,
  NuxtArArJsModule,
  NuxtArArJsRawNamespace,
  NuxtArArJsThreeNamespace,
  NuxtArArMarkerControlsConstructor,
  NuxtArArToolkitContextConstructor,
  NuxtArArToolkitSourceConstructor,
};
