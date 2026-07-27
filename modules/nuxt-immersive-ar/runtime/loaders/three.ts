import {
  requireBrowser,
  requireConstructor,
  toModuleNamespace,
} from "./compatibility";
import type {
  NuxtArConstructor,
  NuxtArModuleNamespace,
} from "./compatibility";

/** Holds only the constructors needed when an adapter owns its Three.js context. */
interface NuxtArThreeModule {
  readonly namespace: NuxtArModuleNamespace;
  readonly Scene: NuxtArConstructor;
  readonly PerspectiveCamera: NuxtArConstructor;
  readonly WebGLRenderer: NuxtArConstructor;
  readonly Group: NuxtArConstructor;
}

/** Lazily loads Three.js only for adapters that were not given external scene objects. */
async function loadThree(): Promise<NuxtArThreeModule> {
  requireBrowser("three");

  const imported: unknown = await import("three");
  const namespace = toModuleNamespace("three", imported);

  return {
    namespace,
    Scene: requireConstructor("three", namespace, "Scene"),
    PerspectiveCamera: requireConstructor("three", namespace, "PerspectiveCamera"),
    WebGLRenderer: requireConstructor("three", namespace, "WebGLRenderer"),
    Group: requireConstructor("three", namespace, "Group"),
  };
}

export { loadThree };
export type { NuxtArThreeModule };
