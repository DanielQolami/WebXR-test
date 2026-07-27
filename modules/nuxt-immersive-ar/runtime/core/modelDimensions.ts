import type {
  NuxtArModel,
  NuxtArModelPlacementOffset,
} from "../types/model";

/** Structural dimensions keep this helper usable without importing Three.js. */
interface NuxtArModelSize {
  x: number;
  y: number;
  z: number;
}

/** Normalized metre constraints mapped to Three.js/model-viewer axes. */
interface NuxtArResolvedModelDimensions {
  x?: number;
  y?: number;
  z?: number;
}

/** Returns only finite positive physical dimensions from a model descriptor. */
function resolveNuxtArModelDimensions(
  model: NuxtArModel,
): NuxtArResolvedModelDimensions {
  return {
    x: normalizePositiveDimension(model.realWorldWidth),
    y: normalizePositiveDimension(model.realWorldHeight),
    z: normalizePositiveDimension(model.realWorldDepth),
  };
}

/**
 * Computes one aspect-ratio-preserving scale.
 *
 * A single configured axis is exact. Multiple axes are treated as a maximum
 * bounding box and the smallest ratio wins, preventing distortion.
 */
function resolveNuxtArModelScale(
  source: NuxtArModelSize,
  model: NuxtArModel,
): number {
  const target = resolveNuxtArModelDimensions(model);
  const ratios: number[] = [];

  appendAxisRatio(ratios, source.x, target.x);
  appendAxisRatio(ratios, source.y, target.y);
  appendAxisRatio(ratios, source.z, target.z);

  return ratios.length > 0 ? Math.min(...ratios) : 1;
}

/** Reports whether the descriptor requests runtime dimension normalization. */
function hasNuxtArModelDimensions(model: NuxtArModel): boolean {
  const dimensions = resolveNuxtArModelDimensions(model);
  return dimensions.x !== undefined ||
    dimensions.y !== undefined ||
    dimensions.z !== undefined;
}

/** Replaces invalid placement values with zero before they reach a hot frame loop. */
function normalizeNuxtArPlacementOffset(
  offset: NuxtArModelPlacementOffset | undefined,
): Required<NuxtArModelPlacementOffset> {
  return {
    x: normalizeFiniteOffset(offset?.x),
    y: normalizeFiniteOffset(offset?.y),
    z: normalizeFiniteOffset(offset?.z),
  };
}

function normalizePositiveDimension(value: number | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ?
    value :
    undefined;
}

function normalizeFiniteOffset(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function appendAxisRatio(
  ratios: number[],
  source: number,
  target: number | undefined,
): void {
  if (
    target !== undefined &&
    Number.isFinite(source) &&
    source > Number.EPSILON
  ) {
    ratios.push(target / source);
  }
}

export {
  hasNuxtArModelDimensions,
  normalizeNuxtArPlacementOffset,
  resolveNuxtArModelDimensions,
  resolveNuxtArModelScale,
};
export type {
  NuxtArModelSize,
  NuxtArResolvedModelDimensions,
};
