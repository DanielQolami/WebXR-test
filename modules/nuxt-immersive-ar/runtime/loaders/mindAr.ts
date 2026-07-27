// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- Keeps optional vendor declarations local when disabled runtime roots are excluded.
/// <reference path="./vendor-modules.d.ts" />

import {
  NuxtArCompatibilityError,
  isModuleNamespace,
  requireBrowser,
  requireConstructor,
  toModuleNamespace,
} from "./compatibility";
import type {
  NuxtArConstructor,
  NuxtArModuleNamespace,
} from "./compatibility";

/** Selects the independently bundled MindAR tracking runtime. */
type NuxtArMindArMode = "image" | "face";

/** Preserves the raw MindAR namespace while exposing its verified constructor. */
interface NuxtArMindArModule<TInstance extends object = object> {
  readonly mode: NuxtArMindArMode;
  readonly namespace: NuxtArModuleNamespace;
  readonly MindARThree: NuxtArConstructor<TInstance>;
  validateInstance(value: unknown): TInstance;
}

/** Runtime methods guaranteed by each supported MindAR Three.js integration. */
const REQUIRED_METHODS: Readonly<Record<NuxtArMindArMode, readonly string[]>> = {
  image: ["start", "stop", "addAnchor", "addCSSAnchor"],
  face: ["start", "stop", "addAnchor", "addFaceMesh", "getLatestEstimate"],
};

/**
 * Verifies the constructed runtime before an adapter calls into it. This turns
 * upstream shape drift into the module's typed compatibility failure instead
 * of a later generic TypeError during a permission-bearing start.
 */
function validateMindArInstance<TInstance extends object>(
  mode: NuxtArMindArMode,
  value: unknown,
): TInstance {
  const engine = `mind-ar/${mode}`;

  if (!isModuleNamespace(value)) {
    throw new NuxtArCompatibilityError(engine, ["MindARThree instance"]);
  }

  const missingMembers = REQUIRED_METHODS[mode]
    .filter(name => typeof value[name] !== "function")
    .map(name => `MindARThree.${name}()`);

  for (const name of ["renderer", "scene", "camera"] as const) {
    if (!isModuleNamespace(value[name])) {
      missingMembers.push(`MindARThree.${name}`);
    }
  }

  if (missingMembers.length > 0) {
    throw new NuxtArCompatibilityError(engine, missingMembers);
  }

  return value as TInstance;
}

/** Creates the verified public loader result while preserving the raw namespace. */
function createMindArModule<TInstance extends object>(
  mode: NuxtArMindArMode,
  namespace: NuxtArModuleNamespace,
): NuxtArMindArModule<TInstance> {
  return {
    mode,
    namespace,
    MindARThree: requireConstructor<TInstance>(`mind-ar/${mode}`, namespace, "MindARThree"),
    validateInstance(value) {
      return validateMindArInstance<TInstance>(mode, value);
    },
  };
}

/** Loads only MindAR image tracking and verifies the Three.js integration entry point. */
async function loadMindArImage<TInstance extends object = object>(): Promise<NuxtArMindArModule<TInstance>> {
  requireBrowser("mind-ar/image");

  const imported: unknown = await import("mind-ar/dist/mindar-image-three.prod.js");
  const namespace = toModuleNamespace("mind-ar/image", imported);
  return createMindArModule<TInstance>("image", namespace);
}

/** Loads only MindAR face tracking and verifies the Three.js integration entry point. */
async function loadMindArFace<TInstance extends object = object>(): Promise<NuxtArMindArModule<TInstance>> {
  requireBrowser("mind-ar/face");

  const imported: unknown = await import("mind-ar/dist/mindar-face-three.prod.js");
  const namespace = toModuleNamespace("mind-ar/face", imported);
  return createMindArModule<TInstance>("face", namespace);
}

/** Loads one MindAR mode without pulling the other tracker into the same client chunk. */
async function loadMindAr<TInstance extends object = object>(
  mode: NuxtArMindArMode,
): Promise<NuxtArMindArModule<TInstance>> {
  if (mode === "image") {
    return loadMindArImage<TInstance>();
  }

  return loadMindArFace<TInstance>();
}

export { loadMindAr, loadMindArFace, loadMindArImage };
export type { NuxtArMindArMode, NuxtArMindArModule };
