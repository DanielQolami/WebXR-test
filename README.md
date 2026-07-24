# Nuxt 4 + TresJS WebXR surface placement

A dependency-light, reusable augmented-reality feature that keeps ownership
clear:

- **TresJS** owns the scene graph and normal page rendering.
- **Three.js** connects the renderer to the active WebXR session.
- **Native WebXR** owns camera access, hit testing, session anchors, and the DOM
  overlay.
- **Pointer Events** own tap-versus-drag classification and horizontal rotation.

**[Open the live demo](https://web-xr-test-gamma.vercel.app/)**

[![Homepage showing the WebXR placement demo and its AR support status panel](public/images/homepage-screenshot.png)](https://web-xr-test-gamma.vercel.app/)

## What it supports

- An SSR-rendered landing page and an ordinary desktop 3D preview.
- Capability-specific feedback for insecure contexts, permissions policy,
  missing WebXR APIs, and unsupported `immersive-ar` sessions.
- A centered, gaze-relative model while the camera first scans for a surface.
- One model on a horizontal real-world surface.
- A mint hit-test reticle at the true centre-aim surface pose.
- Tap placement and one-finger horizontal yaw rotation.
- An optional, session-scoped native anchor with a frozen local-space fallback.
- GLB height normalization, bottom-centering, loading feedback, fallback
  geometry, and owned Three.js resource disposal.
- A typed TresJS `model` slot for projects that render their own model component.

## Deliberately out of scope

This starter does not include:

- Real-world occlusion or depth sensing.
- Light estimation.
- Persistent anchors across page reloads.
- Multi-object placement.
- Pinch scaling.
- Two-finger translation.
- Mesh or semantic scene understanding.
- Draco, Meshopt, or KTX2 decoding.
- Automatic iOS Quick Look fallback.
- Application analytics or device-specific telemetry.

## Requirements

- Node.js `^22.19.0`, `^24.11.0`, or `>=26.0.0`.
- pnpm 11.
- A WebXR-capable browser and device for immersive AR.
- HTTPS or another browser-recognized secure context.

Desktop browsers can still render the ordinary TresJS preview when immersive AR
is unavailable.

## Quick start

```bash
pnpm install
pnpm dev
```

Open [http://localhost:2030](http://localhost:2030).

For a physical phone, start Nuxt with an HTTPS tunnel and QR code:

```bash
pnpm dev:ar
```

Then:

1. Press **Start AR**.
2. Allow camera access.
3. Move the phone slowly over a well-lit table or floor.
4. The temporary model remains centered until a horizontal surface is found.
5. Drag left or right to rotate.
6. Tap without dragging to place.
7. Use **Reposition** to remove the session anchor and scan again.

## Reusable feature boundary

The AR implementation is self-contained under `app/features/ar/`:

```text
app/features/ar/
├── components/
│   ├── ArExperience.vue
│   ├── ArScene.vue
│   ├── DemoProduct.vue
│   └── GlbModel.vue
├── runtime/
│   ├── arController.ts
│   ├── placementMath.ts
│   └── useWebXrPlacementRuntime.ts
├── index.ts
└── types.ts
```

- `ArExperience` owns the DOM overlay, accessible status, controls, and pointer
  gestures.
- `ArScene` is a thin TresJS adapter for scene refs, lighting, model content, and
  the reticle.
- `useWebXrPlacementRuntime` is the sole owner of WebXR resources, frame updates,
  render-loop handoff, and teardown.
- `placementMath` contains allocation-free surface and startup-framing math.
- `arController` bridges the page renderer and Tres custom renderer with
  readonly, session-local state. It is not a global store.
- `GlbModel` owns asynchronous model loading, normalization, stale-load
  rejection, and disposal.

Only `ArExperience` and its public prop/slot types are exported from the feature
barrel. Runtime mutation APIs remain private.

## Public component API

| Input | Type | Default | Contract |
| --- | --- | --- | --- |
| `model-src` | `string` | `""` | Public URL for an uncompressed GLB. Empty or failed sources use the procedural fallback. |
| `model-height` | `number` | `0.35` | Finite positive real-world height in metres. Used for GLB normalization and centered startup framing. |
| `model` slot | `ArModelSlotProps` | — | Replaces the built-in GLB/fallback content and renders below the placement and rotation roots. |

The model slot receives:

```ts
interface ArModelSlotProps {
  preview: boolean;
  targetHeight: number;
}
```

Example with a project-owned TresJS model:

```vue
<script setup lang="ts">
import MyProductModel from "~/components/MyProductModel.vue";
import { ArExperience } from "~/features/ar";
</script>

<template>
  <ArExperience :model-height="0.65">
    <template v-slot:model="{ preview, targetHeight }">
      <MyProductModel
        :preview="preview"
        :target-height="targetHeight"
      />
    </template>
  </ArExperience>
</template>
```

A slotted model must:

- use metres;
- have a bottom-centre contact pivot at local `y = 0`;
- match the declared `model-height`;
- leave hit-test, anchor, and yaw transforms to the feature roots.

## Scene hierarchy invariant

```text
PlacementRoot       <- current hit-test pose or session-anchor pose
└── RotationRoot    <- user-controlled yaw
    └── Model       <- normalized asset or custom model slot
```

Do not merge the placement and rotation roots. WebXR refreshes the placement
matrix while tracking. Applying user yaw to that same object would let the next
XR pose overwrite the gesture rotation.

## WebXR lifecycle

1. A Start AR button click synchronously validates the environment.
2. `requestSession()` is the first awaited browser operation, preserving
   transient user activation.
3. The session requires `hit-test` and `dom-overlay`; `anchors` is optional.
4. TresJS pauses its page animation loop and Three.js temporarily owns
   `WebGLRenderer.setAnimationLoop()`.
5. Before a surface is found, projection-aware math places the model's visual
   centre along the full viewer gaze direction.
6. A surface hit replaces that ghost with the true centre-aim hit pose.
7. A tap queues placement; the next XR frame consumes a fresh
   `XRHitTestResult` and invokes `createAnchor()` while that frame is active.
8. Reset, session end, component unmount, and stale async startup continuations
   cancel or delete every resource they own before TresJS rendering resumes.

Operation generations prevent a late support check, session, hit-test source, or
anchor from publishing state after unmount or a newer operation.

## Surface filtering

A hit pose's local Y axis represents its surface normal. Horizontal poses pass
when:

```ts
Math.abs(surfaceNormal.dot(worldUp)) >= 0.85
```

Downward-facing horizontal normals are flipped before use. Walls and steep
surfaces remain excluded. The pose is lifted by `0.004 m` to reduce visible
intersection with the detected plane.

## Use your own GLB

Copy a model into `public/models/`, then configure the page:

```vue
<ArExperience
  model-src="/models/product.glb"
  :model-height="0.42"
/>
```

The loader:

- scales the asset to the requested metre height;
- centres it on X and Z;
- moves its lowest point to local `y = 0`;
- rejects stale asynchronous loads;
- disposes owned geometry, materials, and textures.

The loader intentionally does not configure Draco, Meshopt, KTX2, animation
playback, or a CDN.

## Secure-context and device troubleshooting

WebXR capability belongs to the current browser, device, and origin—not just the
phone model.

An address such as `http://192.168.x.x:2030` is not a secure context, so the
browser may hide `navigator.xr`. Prefer `pnpm dev:ar`, an HTTPS deployment, or
USB port forwarding from the phone's `localhost:2030` to the development
machine's port `2030`.

Also verify:

- the page is open in the browser itself, not an in-app browser or WebView;
- Google Play Services for AR is installed and enabled;
- an embedding iframe includes `allow="xr-spatial-tracking"`;
- the deployed response preserves
  `Permissions-Policy: xr-spatial-tracking=(self)`.

Desktop emulation can validate UI states but cannot validate AR tracking,
projection, surface quality, or anchors.

## Performance guidance

- Use metres consistently and export a bottom-centre contact pivot when
  possible.
- Prefer one GLB over many independent requests.
- Keep draw calls, material count, texture resolution, and transparent surfaces
  low.
- Keep per-frame XR objects and matrices outside Vue reactivity.
- Preserve the existing DPR clamp on mobile.
- Test real target devices; the included uncompressed models are demonstration
  assets, not a production asset pipeline.

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm build
```

Run all three gates with:

```bash
pnpm verify
```

Physical-device acceptance should cover camera startup framing, portrait and
landscape orientation, phone pitch, surface acquisition, tap versus drag,
anchor fallback, repositioning, repeated enter/exit, permission denial, model
failure, visibility changes, and cleanup.

## Model credits

The model assets have licenses separate from the MIT-licensed source code:

- **Matilda** by [nicolekeane](https://sketchfab.com/nicolekeane) —
  [original model](https://sketchfab.com/3d-models/matilda-7ddedfb652bd4ea091bc3de27f98fc02),
  licensed under
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- **Scifi Girl v.01** by [patrix](https://sketchfab.com/patrix) —
  [original model](https://sketchfab.com/3d-models/scifi-girl-v01-96340701c2ed4d37851c7d9109eee9c0),
  licensed under
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
  This optional 25 MB asset is retained but is not loaded by the demo.

These Creative Commons assets are non-commercial and share-alike. Review their
license requirements or replace them before using this starter commercially.

## License

The source code is available under the [MIT License](LICENSE), copyright
2026 Daniel Qolami. Model assets remain governed by the licenses above.
