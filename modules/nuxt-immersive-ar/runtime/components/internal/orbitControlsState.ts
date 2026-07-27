import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

/** Avoids toggling reset UI for insignificant floating-point control updates. */
const ORBIT_CONTROLS_STATE_EPSILON = 1e-6;

/**
 * Reports whether OrbitControls has moved away from its latest saved state.
 * Position covers orbit/dolly, target covers pan, and zoom covers orthographic
 * cameras without publishing hot camera values through Vue reactivity.
 */
function isOrbitControlsTransformed(instance: OrbitControls): boolean {
  const positionChanged = instance.object.position.distanceToSquared(
    instance.position0,
  ) > ORBIT_CONTROLS_STATE_EPSILON ** 2;
  const targetChanged = instance.target.distanceToSquared(
    instance.target0,
  ) > ORBIT_CONTROLS_STATE_EPSILON ** 2;
  const currentZoom = "zoom" in instance.object &&
    typeof instance.object.zoom === "number" ?
    instance.object.zoom :
    1;
  const zoomChanged = Math.abs(
    currentZoom - instance.zoom0,
  ) > ORBIT_CONTROLS_STATE_EPSILON;

  return positionChanged || targetChanged || zoomChanged;
}

export { isOrbitControlsTransformed };
