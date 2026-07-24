# Nuxt 4 + TresJS WebXR surface placement

A dependency-light starter that demonstrates the division of responsibility:

- **TresJS**: scene graph, model, lighting, and render-loop integration.
- **Three.js `WebXRManager`**: XR session injection, current frame, and reference space.
- **Native WebXR**: `immersive-ar`, hit testing, anchors, and DOM overlay.
- **Pointer Events**: horizontal drag rotation and tap-versus-drag classification.

## Run it

Use Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open the local page for the ordinary 3D preview. For AR on a physical phone, use
an HTTPS deployment or another secure-context URL reachable by the phone.

Then:

1. Press **Start AR**.
2. Move the phone slowly over a well-lit table or floor.
3. Wait for the mint reticle and model preview.
4. Drag horizontally to rotate.
5. Tap without dragging to place.
6. Use **Reposition** to delete the anchor and scan again.

The UI uses capability detection. A desktop browser can still display the normal
TresJS preview even when it cannot start `immersive-ar`.

## Project structure

```text
app/
├── components/ar/
│   ├── ArExperience.vue  # DOM overlay, controls, pointer gesture state
│   ├── ArScene.vue              # Tres scene + native WebXR runtime
│   ├── DemoProduct.vue          # dependency-free procedural sample model
│   └── GlbModel.vue             # optional GLB loader + bottom-centering
├── composables/
│   └── useArController.ts       # typed bridge across the Tres provide boundary
├── types/
│   └── webxr-dom-overlay.d.ts   # missing DOM-overlay TypeScript declarations
└── pages/
    └── index.vue
```

## The important scene hierarchy

```text
PlacementRoot       <- hit-test pose or anchor pose
└── RotationRoot    <- user-controlled yaw
    └── Model       <- scale, pivot, materials
```

Do not merge `PlacementRoot` and `RotationRoot`. The XR pose is refreshed while
tracking; assigning that matrix to the same object that stores user rotation
would overwrite the gesture rotation.

## Why placement is queued instead of done in `pointerup`

`XRHitTestResult` belongs to the XR frame in which it was produced. Anchor
creation can be rejected when that frame is no longer active.

The DOM handler therefore sets only:

```ts
placementRequested = true
```

On the next TresJS `onBeforeRender` callback, `ArScene.vue` consumes that boolean,
gets a fresh hit result, freezes its matrix, and invokes `result.createAnchor()`
while the XR frame is still active.

This is the most important correctness detail in the implementation.

## Required versus optional XR features

The session requests:

```ts
requiredFeatures: ['hit-test', 'dom-overlay']
optionalFeatures: ['anchors']
```

DOM overlay is required here because the requested UX explicitly depends on DOM
Pointer Events for dragging. Making it optional while assuming drag support is a
logic error. Anchors are optional because placement can still work with a frozen
pose in the session's local reference space, although that fallback may drift
more as tracking changes.

## Surface filtering

A hit-test pose uses its local Y axis as the surface normal. The example accepts
only surfaces whose normal has at least `0.85` alignment with world up:

```ts
surfaceNormal.dot(worldUp) >= 0.85
```

Lower the threshold to accept steeper surfaces. Remove it only when attaching the
product to walls actually makes sense.

## Use your own GLB

Copy the file to `public/models/product.glb`, then edit `app/pages/index.vue`:

```vue
<ArExperience
  model-src="/models/product.glb"
  :model-height="0.42"
/>
```

The included loader:

- scales the model to the requested real-world height;
- centres it on X and Z;
- places its lowest point at local Y = 0;
- disposes geometry, materials, and textures when replaced or unmounted.

It intentionally does not configure Draco, Meshopt, KTX2, animations, or a CDN.
Those are asset-pipeline decisions, not sensible defaults for every starter.

## Production limitations you should not ignore

- The example has no real-world occlusion or depth sensing. The virtual object can
  render over a real object that is physically in front of it.
- Anchors are session-scoped here. Reloading the page does not restore placement.
- Surface quality depends on the browser, XR runtime, lighting, texture, and device.
- A frozen local-space fallback is useful but is not equivalent to a native anchor.
- The sample model uses simple materials and lights rather than light estimation.
- Test on actual target devices; desktop emulation does not validate tracking.

## Performance rules for the real model

- Use metres consistently.
- Put the contact pivot at bottom-centre before export where possible.
- Prefer one GLB over many independent requests.
- Keep material count, draw calls, texture resolution, and transparent surfaces low.
- Do not put XR frame objects or matrices in Pinia or deep Vue reactivity.
- Mutate Three.js objects directly in the frame callback, as this starter does.

## Why a supported phone can still report AR unavailable

WebXR capability belongs to the current **browser + device + origin**, not only
the phone. A common failure is opening Nuxt on the phone through a LAN address:

```text
http://192.168.x.x:3000
```

That is not a secure context, so the browser may hide `navigator.xr`. Use one of
these development methods instead:

### HTTPS tunnel

```bash
npm run dev:ar
```

Open the HTTPS URL or QR code printed by Nuxt.

### USB port forwarding

Run the normal dev server, configure Chrome DevTools port forwarding from the
phone's `localhost:3000` to the development machine's port `3000`, then open:

```text
http://localhost:3000
```

`localhost` is treated as a secure context. Also verify that the page is opened
in Chrome itself rather than an in-app browser/WebView, and that Google Play
Services for AR is installed and enabled.

The UI now reports the actual failure category: insecure origin, blocked
permissions policy, missing WebXR API, or unsupported `immersive-ar` mode.
