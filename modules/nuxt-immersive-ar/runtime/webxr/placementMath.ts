import type { Quaternion } from "three";
import { MathUtils, Matrix4, Vector3 } from "three";
import type { NuxtArResolvedStartupPreview } from "../core/modelDimensions";

const DEFAULT_MODEL_HEIGHT_METRES = 0.35;
const STARTUP_PREVIEW_OCCUPANCY = 0.65;
const MINIMUM_STARTUP_DISTANCE_METRES = 0.6;
const MAXIMUM_STARTUP_DISTANCE_METRES = 3;
const DEFAULT_VERTICAL_FIELD_OF_VIEW = MathUtils.degToRad(60);
const MINIMUM_UP_ALIGNMENT = 0.85;

const localUp = new Vector3(0, 1, 0);
const localRight = new Vector3(1, 0, 0);
const worldUp = new Vector3(0, 1, 0);
const localForward = new Vector3(0, 0, -1);
const invertedSurfaceCorrection = new Matrix4().makeRotationX(Math.PI);
const surfaceLift = new Matrix4().makeTranslation(0, 0.004, 0);

/** Stores caller-owned scratch values used to frame the startup preview. */
interface StartupPreviewScratch {
  viewerMatrix: Matrix4;
  viewerPosition: Vector3;
  viewerQuaternion: Quaternion;
  viewerScale: Vector3;
  viewerForward: Vector3;
  viewerRight: Vector3;
  viewerUp: Vector3;
}

/** Stores caller-owned scratch values used to validate a surface pose. */
interface SurfacePoseScratch {
  surfaceQuaternion: Quaternion;
  surfaceNormal: Vector3;
}

/**
 * Normalizes a public model-height value to a safe real-world metre value.
 *
 * Invalid configuration falls back rather than publishing a NaN matrix into
 * Three.js. Callers may warn developers when the returned value differs.
 */
function normalizeModelHeight(modelHeight: number | undefined): number {
  if (
    typeof modelHeight === "number" &&
    Number.isFinite(modelHeight) &&
    modelHeight > 0
  ) {
    return modelHeight;
  }

  return DEFAULT_MODEL_HEIGHT_METRES;
}

/** Copies an XRRigidTransform matrix without allocating an array per frame. */
function copyXrMatrix(target: Matrix4, source: Float32Array): Matrix4 {
  const elements = target.elements;

  for (let index = 0; index < 16; index += 1) {
    elements[index] = source[index] ?? 0;
  }

  return target;
}

/** Keeps accumulated pointer rotation inside a stable signed-radian range. */
function normalizeAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/**
 * Calculates an asymmetric XR projection's complete vertical field of view.
 *
 * WebXR projection matrices may shift the optical centre, so the calculation
 * includes both the top and bottom frustum angles instead of assuming symmetry.
 */
function calculateVerticalFieldOfView(
  projectionMatrix: Float32Array,
): number {
  const scaleY = Math.abs(projectionMatrix[5] ?? 0);
  const offsetY = projectionMatrix[9] ?? 0;

  if (scaleY <= Number.EPSILON) {
    return DEFAULT_VERTICAL_FIELD_OF_VIEW;
  }

  const topTangent = Math.max(0, (1 + offsetY) / scaleY);
  const bottomTangent = Math.max(0, (1 - offsetY) / scaleY);
  const verticalFieldOfView =
    Math.atan(topTangent) + Math.atan(bottomTangent);

  return verticalFieldOfView > Number.EPSILON ?
    verticalFieldOfView :
    DEFAULT_VERTICAL_FIELD_OF_VIEW;
}

/**
 * Chooses a bounded distance from the narrowest stereo vertical field of view.
 * Extreme developer-authored screen anchors may still intentionally crop.
 */
function calculateStartupPreviewDistance(
  modelHeight: number,
  views: readonly XRView[],
): number {
  let narrowestFieldOfView = Number.POSITIVE_INFINITY;

  for (const view of views) {
    narrowestFieldOfView = Math.min(
      narrowestFieldOfView,
      calculateVerticalFieldOfView(view.projectionMatrix),
    );
  }

  if (!Number.isFinite(narrowestFieldOfView)) {
    narrowestFieldOfView = DEFAULT_VERTICAL_FIELD_OF_VIEW;
  }

  const occupiedFieldOfView =
    narrowestFieldOfView * STARTUP_PREVIEW_OCCUPANCY;
  const distance =
    (modelHeight / 2) / Math.tan(occupiedFieldOfView / 2);

  return MathUtils.clamp(
    distance,
    MINIMUM_STARTUP_DISTANCE_METRES,
    MAXIMUM_STARTUP_DISTANCE_METRES,
  );
}

/**
 * Writes an upright, bottom-pivot model transform at a normalized viewport
 * anchor while the runtime searches for a surface.
 *
 * Projection values are averaged across XR views so handheld single-view
 * sessions hit the requested screen point exactly while stereo sessions use a
 * stable head-centred approximation. Model fitting still uses the narrowest
 * vertical field of view so neither eye receives an oversized preview.
 */
function writeStartupPreview(
  target: Matrix4,
  viewerPose: XRViewerPose,
  modelHeight: number,
  preview: NuxtArResolvedStartupPreview,
  scratch: StartupPreviewScratch,
): Matrix4 {
  copyXrMatrix(scratch.viewerMatrix, viewerPose.transform.matrix);
  scratch.viewerMatrix.decompose(
    scratch.viewerPosition,
    scratch.viewerQuaternion,
    scratch.viewerScale,
  );

  scratch.viewerForward
    .copy(localForward)
    .applyQuaternion(scratch.viewerQuaternion)
    .normalize();
  scratch.viewerRight
    .copy(localRight)
    .applyQuaternion(scratch.viewerQuaternion)
    .normalize();
  scratch.viewerUp
    .copy(localUp)
    .applyQuaternion(scratch.viewerQuaternion)
    .normalize();

  const distance = calculateStartupPreviewDistance(
    modelHeight,
    viewerPose.views,
  );
  let projectionScaleX = 0;
  let projectionScaleY = 0;
  let projectionOffsetX = 0;
  let projectionOffsetY = 0;
  let projectionCount = 0;

  for (const view of viewerPose.views) {
    const scaleX = Math.abs(view.projectionMatrix[0] ?? 0);
    const scaleY = Math.abs(view.projectionMatrix[5] ?? 0);

    if (scaleX <= Number.EPSILON || scaleY <= Number.EPSILON) {
      continue;
    }

    projectionScaleX += scaleX;
    projectionScaleY += scaleY;
    projectionOffsetX += view.projectionMatrix[8] ?? 0;
    projectionOffsetY += view.projectionMatrix[9] ?? 0;
    projectionCount += 1;
  }

  if (projectionCount > 0) {
    projectionScaleX /= projectionCount;
    projectionScaleY /= projectionCount;
    projectionOffsetX /= projectionCount;
    projectionOffsetY /= projectionCount;
  }
  else {
    const defaultProjectionScale = 1 / Math.tan(
      DEFAULT_VERTICAL_FIELD_OF_VIEW / 2,
    );
    projectionScaleX = defaultProjectionScale;
    projectionScaleY = defaultProjectionScale;
  }

  const normalizedDeviceX = preview.screenX * 2 - 1;
  const normalizedDeviceY = 1 - preview.screenY * 2;
  const horizontalOffset =
    distance * (normalizedDeviceX + projectionOffsetX) / projectionScaleX;
  const verticalOffset =
    distance * (normalizedDeviceY + projectionOffsetY) / projectionScaleY;

  scratch.viewerPosition
    .addScaledVector(scratch.viewerForward, distance)
    .addScaledVector(scratch.viewerRight, horizontalOffset)
    .addScaledVector(scratch.viewerUp, verticalOffset);

  if (preview.modelAnchor === "center") {
    scratch.viewerPosition.addScaledVector(worldUp, -modelHeight / 2);
  }

  return target.makeTranslation(
    scratch.viewerPosition.x,
    scratch.viewerPosition.y,
    scratch.viewerPosition.z,
  );
}

/**
 * Accepts table-like hit poses and makes their local +Y axis point upward.
 *
 * Some runtimes report the same horizontal plane with a downward-facing normal.
 * Flipping that pose keeps valid surfaces available without accepting walls.
 */
function normalizeHorizontalSurfacePose(
  matrix: Matrix4,
  scratch: SurfacePoseScratch,
): boolean {
  scratch.surfaceQuaternion.setFromRotationMatrix(matrix);
  scratch.surfaceNormal
    .copy(localUp)
    .applyQuaternion(scratch.surfaceQuaternion)
    .normalize();

  const upAlignment = scratch.surfaceNormal.dot(worldUp);

  if (Math.abs(upAlignment) < MINIMUM_UP_ALIGNMENT) {
    return false;
  }

  if (upAlignment < 0) {
    matrix.multiply(invertedSurfaceCorrection);
  }

  matrix.multiply(surfaceLift);

  return true;
}

export {
  DEFAULT_MODEL_HEIGHT_METRES,
  copyXrMatrix,
  normalizeAngle,
  normalizeHorizontalSurfacePose,
  normalizeModelHeight,
  writeStartupPreview,
};
export type { StartupPreviewScratch, SurfacePoseScratch };
