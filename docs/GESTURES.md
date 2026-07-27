# Pointer, gesture, placement, and input guide

`useNuxtArGestures` classifies DOM Pointer Events and emits incremental commands. `NuxtArGestureSurface` adds a focusable declarative surface and keyboard mappings. Neither API mutates Three.js objects: the scene owns transforms, world-unit conversion, placement, persistence, collisions, and undo. The composable can optionally constrain/snap command totals, arbitrate an OrbitControls-compatible owner, and maintain a shallow selection list from an application-supplied raycast.

## Choose one input owner

Avoid letting two controls interpret the same pointer stream.

| Context | Input owner | Arbitration rule |
| --- | --- | --- |
| Inline `NuxtArRoom`/`NuxtArPreview` | Three.js OrbitControls | Room disables OrbitControls while immersive WebXR is active. |
| WebXR DOM overlay | `NuxtArGestureSurface` or custom overlay | Prevent `beforexrselect` when the DOM action must not also become XR `select`. |
| Custom Tres scene | OrbitControls or `NuxtArGestureSurface` | Disable OrbitControls while manipulating a selected object, then re-enable it on gesture end. |
| `<model-viewer camera-controls>` | model-viewer's native controls | Do not place a competing full-size gesture surface over the element. |
| Scene Viewer / Quick Look | External native viewer | Its gesture policy is platform-owned and cannot be replaced by the web page. |
| XR controllers/hands | `XRSession` input events and `XRFrame` poses | Keep controller input separate from DOM Pointer Events and deduplicate deliberate actions. |

## Preview orbit and dolly

`NuxtArRoom` and `NuxtArPreview` use Three.js' addon `OrbitControls` directly. Orbiting moves the preview camera around the bounds-centered object; wheel/pinch dolly changes camera distance. It does not scale the model.

```vue
<NuxtArPreview
  ref="preview"
  :model="model"
  :orbit-controls="{
    enableRotate: true,
    enableZoom: true,
    enablePan: false,
    enableDamping: true,
    dampingFactor: 0.08,
    minDistance: 0.5,
    maxDistance: 8,
    minPolarAngle: 0.2,
    maxPolarAngle: Math.PI / 2,
    rotateSpeed: 0.75,
    zoomSpeed: 0.85,
  }"
/>
```

Pass `:orbit-controls="false"` to dispose controls. Pass `:controls-ui="false"` to `NuxtArPreview` to remove only its visible alternative buttons. The preview exposes `rotateLeft()`, `rotateRight()`, `zoomIn()`, `zoomOut()`, `recenter()`, `recomputeBounds()`, and readonly `isPreviewTransformed`. Its focus keyboard mappings are Left/Right to orbit, `+`/`-` to dolly, and Home to recenter. `preview-transform-change` fires only when controls cross between their saved home pose and a transformed pose; it is not a per-frame camera event. The built-in Recenter action follows that Boolean and remains hidden at home.

The module disables `autoRotate` when `prefers-reduced-motion: reduce` matches unless `respectReducedMotion: false` is explicitly configured. Direct user manipulation remains immediate. Do not reuse preview camera transforms for room placement: the placement root and preview camera have different ownership.

## Pointer classification and defaults

| Input | Phase | Published command |
| --- | --- | --- |
| First pointer down | `pending` | No transform until classified. |
| Short release below the threshold | `pending` → `idle` | `onTap(event)`. |
| One pointer beyond the threshold | `rotating` | Incremental `onRotate(deltaX, deltaY, event)`. |
| Second pointer down | `transforming` | Cancels tap candidacy and records distance/centroid baselines. |
| Two-pointer movement | `transforming` | Incremental `onScale(factor, event)` plus translation, or rotation when `twoPointerPan: "rotate"`. |
| Wheel | Current phase | Constrained `onScale(factor, event)` unless `wheelZoom` is false. |
| Cancel, lost capture, or final release | `idle` | Clears owned samples; `onEnd()` runs. |

Only tracked `pointerId` values participate. Geometry uses the first two tracked samples when more than two pointers are down. A two-to-one transition returns to `pending` with a fresh origin, so the remaining pointer does not jump into an old drag.

| Option | Effective default | Meaning |
| --- | --- | --- |
| `enabled` | `true` | Ignore new input when false. |
| `dragThreshold` | `9` CSS px | Travel before one-pointer rotation. |
| `tapMaxDuration` | `500` ms | Longest tap. |
| `rotationSpeed` | `1` | Multiplier for incremental pointer deltas. |
| `translationSpeed` | `1` | Multiplier for two-pointer centroid deltas. |
| `twoPointerPan` | `"translate"` | Map two-pointer centroid movement to `onTranslate` or `onRotate`; pinch scaling remains active in both modes. |
| `minimumScale` | `0.25` | Lower virtual-scale clamp. |
| `maximumScale` | `4` | Upper virtual-scale clamp. |
| `wheelScaleSpeed` | `0.0015` | Converts wheel delta with an exponential curve. |
| `wheelZoom` | enabled unless `false` | Publish wheel scale commands. |
| `capturePointer` | `true` | Capture pointers when the current target is an `HTMLElement`. |
| `preventDefault` | `true` | Prevent browser handling for consumed pointer/wheel input. |
| `rotationSnap` | unset | Quantize accumulated post-speed rotation command units. |
| `translationSnap` | unset | Quantize accumulated translation units; use one number or `{ x, y }`. |
| `translationBounds` | unbounded | Clamp accumulated `{ minX, maxX, minY, maxY }` commands. |
| `hitTest` | unset | Resolve a classified tap to one object, many objects, or `null`. |
| `selectionMode` | `"replace"` | Apply `"replace"`, `"append"`, or `"toggle"` semantics to hits. |
| `orbitControls` | unset | Temporarily disable a structural `{ enabled }` controls owner. |

`scaleStep` is used by `NuxtArGestureSurface`'s `+`/`-` keyboard mapping. The continuous classifier does not quantize pinch or wheel factors.

## Declarative surface and keyboard alternatives

`NuxtArGestureSurface` binds all pointer handlers, applies `touch-action: none`, captures pointers by default, exposes `reset()`, and renders its default slot.

```vue
<NuxtArGestureSurface
  ref="surface"
  aria-label="Rotate, resize, move, or select the product"
  :options="{
    dragThreshold: 10,
    minimumScale: 0.4,
    maximumScale: 3,
    wheelZoom: true,
  }"
  @tap="selectOrPlace"
  @rotate="rotateSelected"
  @scale="scaleSelected"
  @translate="translateSelected"
  @gesture-start="disableOrbit"
  @gesture-end="enableOrbitAndPersist"
>
  <canvas aria-hidden="true" />
</NuxtArGestureSurface>
```

Built-in keyboard commands are:

- Arrow keys: rotate.
- Shift+Arrow keys: translate.
- `+`/`=`: scale up by `scaleStep` (default `0.08`).
- `-`/`_`: scale down by the reciprocal step.
- Enter/Space: publish the same `tap` action used for placement or selection.

These are transform alternatives, not a complete placement UI. Add semantic buttons for Place, Reposition, Reset, Select next object, and Stop AR. Announce only mode/placement results through a polite live region; per-pixel announcements are unusable.

For `NuxtArRoom`, the default overlay maps tap to placement, one pointer to yaw, pinch to scale, and two pointers to horizontal translation. Set `gestures.twoPointerPan` to `"rotate"` when a two-finger left/right slide should rotate instead. The built-in Reset size button appears when WebXR's object scale differs from `1` and resets both the Three.js transform and the gesture classifier's cumulative scale. It is withheld after placement when scale is locked.

Room uses a `0.01 m` near plane for its shared TresJS/WebXR camera. This keeps a correctly placed model rendered when the viewer approaches much closer than the bounds-framed desktop camera distance. Before hit testing finds a horizontal surface, `model.startupPreview` can align the scanning ghost's centre or bottom with normalized screen coordinates; the placement reticle stays hidden. For example, `{ screenX: 0.5, screenY: 0.7, modelAnchor: "bottom" }` puts the bottom 30% above the viewport bottom. A reticle is shown only for a real placeable pose, and that real surface pose never receives the startup screen offset. Crossing the physical camera through a one-sided mesh is different from near-plane clipping and can reveal the asset's interior. Do not force every material to render both sides as a clipping workaround.

`allowRotationAfterPlacement`, `allowScaleAfterPlacement`, and `allowTranslationAfterPlacement` all default to false. A placed WebXR object therefore ignores module-provided pointer, pen, touch, wheel, keyboard, and exposed-controller transform commands. Enable only the transforms the product needs. When all three remain false, Room disables the full-screen gesture surface after placement so it does not capture irrelevant input. Reposition deletes the old anchor, resets yaw/scale/translation and the gesture classifier, returns to scanning, and permits adjustment for the next placement. Scene Viewer and Quick Look retain their platform-owned gesture policy.

A custom button can use the exposed specialized controller:

```ts
interface RoomExpose {
  reposition(): void;
  resetScale(): void;
  webXrController: {
    hasSurface: Readonly<{ value: boolean }>;
    placed: Readonly<{ value: boolean }>;
    scale: Readonly<{ value: number }>;
    scaleModified: Readonly<{ value: boolean }>;
    requestPlacement(): void;
    reset(): void;
    resetScale(): void;
  };
}

function placeFromButton(room: RoomExpose | null): void {
  if (room?.webXrController.hasSurface.value) {
    room.webXrController.requestPlacement();
  }
}

function replaceFromButton(room: RoomExpose | null): void {
  room?.reposition();
}

function resetSize(room: RoomExpose | null): void {
  room?.resetScale();
}
```

Prefer Room's `reposition()` and `resetScale()` exposes because they synchronize the scene transform and gesture classifier. When bypassing Room and wiring the specialized controller directly, also call the gesture surface's `reset()` or `resetScale()` as appropriate.

## Headless event binding

Bind every returned handler to the same semantic surface. The options object is read for each event; use reactive properties or getter-backed options when enabling/disabling it dynamically.

```vue
<script setup lang="ts">
const gestures = useNuxtArGestures(
  {
    dragThreshold: 9,
    minimumScale: 0.5,
    maximumScale: 2,
    wheelZoom: true,
    capturePointer: true,
    preventDefault: true,
    rotationSnap: 6,
    translationBounds: { minX: -240, maxX: 240, minY: -160, maxY: 160 },
    hitTest: raycastSelectable,
    selectionMode: "replace",
    orbitControls,
  },
  {
    onTap: selectOrPlace,
    onRotate: rotateSelected,
    onScale: scaleSelected,
    onTranslate: translateSelected,
    onSelectionChange: publishSelection,
    onStart: arbitrateControls,
    onEnd: persistTransform,
  },
);
</script>

<template>
  <div
    class="gesture-surface"
    @beforexrselect.prevent
    @pointerdown="gestures.onPointerDown"
    @pointermove="gestures.onPointerMove"
    @pointerup="gestures.onPointerUp"
    @pointercancel="gestures.onPointerCancel"
    @lostpointercapture="gestures.onLostPointerCapture"
    @wheel="gestures.onWheel"
  />
</template>
```

The returned `selection` ref, `replaceSelection(value)`, and `clearSelection()` are optional low-frequency helpers. Call `gestures.reset()` when disabling input, replacing the selected object, stopping an engine, suspending the page, changing routes, or unmounting custom integration code. Reset clears samples, phase, pointer count, pair geometry, virtual scale, accumulated rotation/translation constraints, and any controls arbitration; it deliberately preserves selection.

## Tap versus drag and long press

Choose `dragThreshold` in CSS pixels after testing touch jitter and pen precision. A tap requires all of these:

- It is the only remaining pointer.
- The phase never left `pending`.
- Elapsed time is at most `tapMaxDuration`.
- Travel is strictly below `dragThreshold`.
- It was not cancelled and capture was not lost.

The composable has no long-press command. Implement one separately only if it has a visible, keyboard-accessible alternative, and cancel its timer on movement, second-pointer entry, pointer cancel, visibility change, or engine stop.

## Yaw rotation versus free rotation

For a floor-placed object, yaw is usually the least surprising mapping. Apply only horizontal delta and preserve tracker-owned pose:

```ts
import { MathUtils, type Object3D } from "three";

function rotateYaw(object: Object3D, deltaX: number): void {
  const radiansPerPixel = 0.006;
  object.rotation.y = MathUtils.euclideanModulo(
    object.rotation.y - deltaX * radiansPerPixel + Math.PI,
    Math.PI * 2,
  ) - Math.PI;
}
```

For inspection tools, free rotation can map vertical movement to pitch. Clamp pitch to prevent inversion unless tumbling is intentional:

```ts
import { MathUtils, type Object3D } from "three";

function rotateFreely(
  object: Object3D,
  deltaX: number,
  deltaY: number,
): void {
  object.rotation.order = "YXZ";
  object.rotation.y -= deltaX * 0.006;
  object.rotation.x = MathUtils.clamp(
    object.rotation.x - deltaY * 0.006,
    -Math.PI / 2,
    Math.PI / 2,
  );
}
```

Keep tracking and manipulation on different nodes:

```text
TrackingRoot       <- WebXR/MindAR/AR.js/LocAR pose
└── TranslationRoot  <- user surface translation
    └── RotationRoot <- user yaw/free rotation
        └── ScaleRoot
            └── Content
```

Never write yaw/scale onto a node whose matrix is replaced every tracker frame.

## Pinch scale, wheel zoom, and snapping

`onScale` receives an incremental positive factor. Multiply the current object scale rather than assigning the factor. The composable clamps its virtual cumulative scale, but the application must also validate its own state, especially after loading persisted transforms.

```ts
import { MathUtils, type Object3D } from "three";

let logicalScale = 1;

function scaleObject(object: Object3D, factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0) {
    return;
  }

  logicalScale = MathUtils.clamp(logicalScale * factor, 0.5, 2.5);
  const snapped = Math.round(logicalScale / 0.05) * 0.05;
  object.scale.setScalar(snapped);
}
```

Use snapping only when it serves the task; continuous pinch generally feels better. `rotationSnap`, `translationSnap`, and `translationBounds` constrain the composable's accumulated command stream without taking ownership of an object transform. Scale remains multiplicative and uses `minimumScale`/`maximumScale`; snap a logical absolute scale in the handler when needed. Wheel zoom should be disabled (`wheelZoom: false`) when the page should scroll, or limited to a focused/hovered bounded surface. OrbitControls wheel dolly changes camera distance; gesture wheel zoom changes the object. Never run both for the same wheel event.

## Two-pointer pan and surface translation

`onTranslate` publishes incremental centroid deltas in CSS pixels. Project those pixels onto the intended world plane. This camera-relative floor-plane mapping remains stable as the camera turns:

```ts
import {
  MathUtils,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from "three";

const cameraRight = new Vector3();
const cameraForward = new Vector3();

function translateOnFloor(
  object: Object3D,
  camera: PerspectiveCamera,
  viewportHeight: number,
  deltaX: number,
  deltaY: number,
): void {
  const distance = Math.max(0.01, camera.position.distanceTo(object.position));
  const visibleHeight = 2 * distance * Math.tan(MathUtils.degToRad(camera.fov) / 2);
  const metresPerPixel = visibleHeight / Math.max(1, viewportHeight);

  cameraRight.setFromMatrixColumn(camera.matrixWorld, 0);
  cameraForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  cameraRight.y = 0;
  cameraForward.y = 0;
  cameraRight.normalize();
  cameraForward.normalize();

  object.position.addScaledVector(cameraRight, deltaX * metresPerPixel);
  object.position.addScaledVector(cameraForward, -deltaY * metresPerPixel);
  object.position.x = MathUtils.clamp(object.position.x, -2, 2);
  object.position.z = MathUtils.clamp(object.position.z, -2, 2);
}
```

For wall placement, derive axes from the hit surface normal instead of forcing Y-up. For a constrained product configurator, project onto a finite polygon and reject/clamp points outside it. `NuxtArRoom` uses a simpler fixed conversion and clamps X/Z translation to a safe local range.

## Coordinate conversion and raycasting

Convert `clientX/clientY` through the interaction surface's bounding rect, not through the full window. This remains correct for inset, responsive, and high-DPR canvases because pointer coordinates and the rect are both CSS pixels.

```ts
import {
  Raycaster,
  Vector2,
  type Camera,
  type Object3D,
} from "three";

const pointerNdc = new Vector2();
const raycaster = new Raycaster();

function raycast(
  event: PointerEvent,
  surface: HTMLElement,
  camera: Camera,
  selectable: readonly Object3D[],
): Object3D | null {
  const rect = surface.getBoundingClientRect();
  pointerNdc.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(pointerNdc, camera);

  return raycaster.intersectObjects([...selectable], true)[0]?.object ?? null;
}
```

Keep a dedicated, small selectable array or layer instead of raycasting the whole scene. Resolve child hits to an application selection root through `userData.selectionId` or a parent walk.

Pass that function as `hitTest` to let the composable update its readonly `selection` using `selectionMode`. It never imports Three.js or performs a scene traversal itself, so raycast layers, ownership roots, transparency policy, and camera choice remain application-controlled.

## One or many selected objects

Keep selection low-frequency and transforms non-deep-reactive:

```ts
import { shallowRef, type ShallowRef } from "vue";
import type { Object3D } from "three";

const selected: ShallowRef<readonly Object3D[]> = shallowRef([]);

function replaceSelection(object: Object3D | null): void {
  selected.value = object ? [object] : [];
}

function toggleSelection(object: Object3D): void {
  selected.value = selected.value.includes(object) ?
      selected.value.filter(candidate => candidate !== object) :
      [...selected.value, object];
}
```

The built-in shallow list offers replace/append/toggle behavior through `selectionMode`; `replaceSelection()` also resets virtual transform constraints for the new target set. Mouse/pen can use Ctrl/Meta/Shift to choose a mode in application state. Touch needs an explicit “Add to selection” mode or checkboxes/list controls; do not require a hidden modifier. For group transforms, compute a temporary pivot and preserve each object's offset. Call `reset()` when changing transform ownership so old pointer samples cannot leak to the next object.

## Place, re-place, reticles, and anchors

Placement is a deliberate state transition, not merely a tap callback:

1. Show a reticle only while a fresh hit-test result has a valid pose.
2. A tap or Place button commits the current pose.
3. Attempt an anchor only after the deliberate commit.
4. If anchors are unavailable, retain a fixed local-reference-space matrix.
5. Reposition deletes the old anchor, returns to scanning, and waits for another deliberate commit.
6. Stop/unmount deletes anchors and cancels hit-test sources.

`NuxtArRoom` implements this flow and supplies a ring reticle. Its built-in Reposition button calls the specialized controller's `reset()`. Raw `NuxtArWebXr` exposes `frame`, `referenceSpace`, `hitTestResults`, and `anchors` on its instance plus `hit-test` events for custom reticles.

```ts
import { Matrix4, type Object3D } from "three";
import type { NuxtArWebXrInstance } from "#nuxt-immersive-ar";

const hitMatrix = new Matrix4();

function updateReticle(
  instance: NuxtArWebXrInstance,
  reticle: Object3D,
): XRHitTestResult | null {
  const result = instance.hitTestResults[0];
  const space = instance.referenceSpace;
  const pose = result && space ? result.getPose(space) : null;

  reticle.visible = Boolean(pose);

  if (!result || !pose) {
    return null;
  }

  hitMatrix.fromArray(pose.transform.matrix);
  reticle.matrix.copy(hitMatrix);
  reticle.matrixAutoUpdate = false;
  reticle.matrixWorldNeedsUpdate = true;
  return result;
}
```

`XRHitTestResult.createAnchor()` is optional. Guard it, catch denial/failure, and keep the fixed pose. Do not silently restart another camera runtime if placement or anchoring fails.

## XR controller and hand input

Pointer Events cover the DOM overlay, not tracked controllers. Bind native session input only after the adapter emits `start`, then remove the exact listeners on `stop`, `session-end`, and unmount.

```ts
let activeSession: XRSession | null = null;

function onSelect(event: XRInputSourceEvent): void {
  // Use event.inputSource.targetRaySpace on the next XRFrame to select/place.
  console.info("XR select", event.inputSource.handedness);
}

function bindSession(session: XRSession): void {
  unbindSession();
  activeSession = session;
  session.addEventListener("select", onSelect);
}

function unbindSession(): void {
  activeSession?.removeEventListener("select", onSelect);
  activeSession = null;
}
```

During `frame`, call `frame.getPose(inputSource.targetRaySpace, referenceSpace)` to update a controller ray or hand cursor. Use `selectstart`/`selectend` for grab lifecycles and `squeezestart`/`squeezeend` only when the device exposes them. Provide DOM/button equivalents because not every AR device has a tracked controller.

If one physical action can hit both the overlay and XR session, call `preventDefault()` on `beforexrselect` for the DOM-owned target. Do not suppress XR input globally.

## model-viewer-native gestures

With `camera-controls`, `<model-viewer>` owns orbit, zoom, pan policy, interaction prompts, camera limits, and its `camera-change`/`interact-stopped` events. Configure its documented attributes/properties and use the raw element methods; do not treat it as a TresJS `Object3D`.

Do not overlay `NuxtArGestureSurface` on a model-viewer that still has native camera controls. If the application deliberately replaces native control, disable `camera-controls`, provide equivalent focus/keyboard/buttons, and test screen readers and touch scrolling. Once Scene Viewer or Quick Look opens, the native app owns placement and gestures.

Room normalizes model-viewer's inline GLB when physical dimensions are declared, but an external native viewer cannot host the page's Reset size control and an explicit `iosSrc` always owns its authored dimensions. Room does not force `ar-scale="fixed"`; set it explicitly through `engineBindings` only for a physically verified native asset. If native user scaling is required, keep model-viewer's default or integrate `NuxtArModelViewer` directly and accept the platform viewer's own reset/placement UX.

## Scroll, browser zoom, and pointer capture

`NuxtArGestureSurface` uses `touch-action: none`, so keep it bounded to the visible manipulation region. Do not wrap the whole page unless the whole page is an immersive surface.

For a custom surface that should preserve vertical scrolling:

- Use `touch-action: pan-y` or `manipulation` as appropriate.
- Set `preventDefault: false`.
- Disable wheel scaling outside explicit focus/hover with `wheelZoom: false`.
- Start object manipulation only after the drag threshold and a selectable hit.
- Never block browser zoom across the whole document.

Pointer capture keeps move/up delivery when a pointer leaves the element. The composable captures only when `currentTarget` is an `HTMLElement`; custom SVG/canvas wrappers need their own tested policy. Always handle `pointercancel` and `lostpointercapture`. Cancellation ends the gesture without publishing a tap.

## Accessibility and reduced motion

- Give every focusable surface a specific accessible name and concise instructions.
- Provide visible Place, Reposition, Rotate, Zoom, Move, Reset, and Stop buttons for essential actions.
- Keep touch targets at least the application's minimum accessible size and preserve visible focus.
- Announce engine state, surface found, placed, anchored/fixed fallback, and errors in a polite live region.
- Do not announce pointer deltas, GPS updates, or every hit-test frame.
- Use semantic lists/forms for multiple-object and location selection.
- Respect reduced motion by disabling automatic orbit/turntable movement and nonessential easing.
- Preserve direct manipulation without decorative inertia when reduced motion is requested.
- Never make a gesture the only route to a destructive or important state change.

## Cleanup and performance

- Keep pointer samples, matrices, rays, and per-frame poses outside Vue deep reactivity.
- Reuse `Vector2`, `Vector3`, `Matrix4`, `Plane`, and `Raycaster` instances in hot paths.
- Raycast only selectable roots/layers and only when needed, not on every frame by default.
- Mutate Three.js transforms directly during a gesture; publish UI state at phase boundaries.
- Persist/network-sync on `gesture-end`, not on every move.
- Clamp and reject non-finite scale, rotation, and translation values.
- Dispose OrbitControls when disabled and stop competing control listeners during object manipulation.
- Reset gestures on object replacement, engine stop, visibility loss, route change, and unmount.
- Release pointer capture, XR session listeners, controller listeners, hit-test sources, and anchors.
- Let adapters dispose only the renderers, streams, loops, and DOM nodes they created; developer-supplied objects remain developer-owned.

## Scenario matrix

Test at least:

- Mouse click/drag, wheel, leaving the surface, modifier selection, and keyboard alternatives.
- Touch tap/drag, one-to-two and two-to-one transitions, pinch limits, two-finger pan, page scroll near surface edges, and OS interruption.
- Pen hover/down/move/up, pressure-independent behavior, barrel-button policy, cancellation, and capture loss.
- Threshold-edge movement, long press, extra pointers, rapid object replacement, repeated place/re-place, and engine stop during input.
- Raycast selection with nested objects, transparent meshes, occlusion, multiple selection, and an empty hit.
- Reticle loss/reacquisition, anchor success/failure, fixed-pose fallback, device rotation, and page suspension.
- XR controller select/squeeze, no-controller devices, overlay/native input deduplication, and handedness.
- model-viewer inline controls, Scene Viewer, Quick Look, browser back/cancel, and native viewer return.
- Screen-reader instructions, focus order, zoomed text, reduced motion, high contrast, and all button alternatives.
- Low-end device frame time, allocation profiles, repeated mount/unmount, and route-change cleanup.

Desktop automation can validate classification and cleanup, but physical-device acceptance remains mandatory for touch, tracking, anchors, controller input, native viewers, camera interruption, sensors, and permission denial.
