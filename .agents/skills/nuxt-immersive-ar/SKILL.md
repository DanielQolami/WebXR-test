---
name: nuxt-immersive-ar
description: Nuxt 4 immersive AR workflow for this project. Use for WebXR, Three.js or TresJS AR, model-viewer, MindAR, AR.js, LocAR, AR feature fallbacks, previews, pointer gestures, image-target generation, camera or sensor lifecycle, and physical-device AR verification.
---

# Nuxt Immersive AR

Use `modules/nuxt-immersive-ar` as the project-owned integration boundary. Do
not recreate engine loaders, permission logic, resource leases, fallback state,
or pointer classification in application pages.

Also load `$vue-nuxt` for implementation work. Treat live source, installed
package types, and generated Nuxt declarations as more authoritative than prose.

## Establish the contract

Read the smallest relevant set before editing:

1. [Architecture and installation](../../../docs/IMMERSIVE_AR.md) for module
   configuration, SSR boundaries, permissions policy, and engine choice.
2. [API reference](../../../docs/API.md) for public components, composables,
   loaders, passthrough behavior, and ownership.
3. [Examples](../../../docs/EXAMPLES.md) for the integration style being changed.
4. [Gesture guide](../../../docs/GESTURES.md) for pointer, keyboard, placement,
   selection, or transform work.
5. [Target tooling](../../../docs/TARGETS.md) for MindAR or AR.js artifacts.
6. [Compatibility](../../../docs/COMPATIBILITY.md) for package and physical
   device coverage.

Inspect `nuxt.config.ts`, the relevant runtime component, generated
`.nuxt/nuxt-immersive-ar/runtime.ts`, and installed upstream types. Verify
unstable engine behavior against current official documentation.

## Choose the correct API layer

- Choose a feature facade (`NuxtArRoom`, `NuxtArImmersiveAr`, or a tracking
  facade) when the product needs capability ordering, explicit fallback,
  accessible default UI, or a shared headless controller.
- Choose a transparent raw adapter when the developer needs an engine directly,
  supplies an existing TresJS renderer/scene/camera, or needs upstream handles,
  options, listeners, methods, or slots without orchestration.
- Choose `NuxtArProvider`, `defineNuxtArProfile()`, and
  `useNuxtArController()` for a custom feature while retaining the standard
  state and cleanup contract.
- Choose `NuxtArModelViewer` alone for model-viewer-only projects. Never require
  TresJS or Three.js for that profile.

Do not add compatibility aliases for the removed `ArExperience` API.

## Preserve raw and future passthrough

- Keep every optional engine in its own lazy client import. Never evaluate
  `window`, `navigator`, custom-element registration, camera libraries, or
  sensor libraries during SSR.
- Keep explicit typed props aligned with the minimum supported upstream API.
  Apply them after the open `options` bag so explicit props win.
- Forward exact upstream listener names and original payload objects. Do not
  translate or clone raw events.
- Preserve `configure(instance, context)`, scoped raw handles, and the complete
  adapter expose contract when upstream APIs change.
- For `NuxtArModelViewer`, keep the actual `<model-viewer>` element as the only
  root. Do not declare Vue runtime props or emits that consume unknown bindings.
  Preserve `$attrs`, property bindings, native slots, events, classes, styles,
  CSS custom properties, `::part(...)`, and raw-element access.
- Validate only API members this module calls. Throw a typed
  `NuxtArCompatibilityError` for an incompatible loaded shape and update the API
  and compatibility docs in the same change.

## Keep permission and fallback boundaries explicit

- `autoStart` remains `false`. Mounting, SSR, capability checks, and preview
  rendering must never request camera, XR, location, orientation, or motion
  permission.
- Launch permission-bearing engines only from a direct developer/user action.
  Do not await a capability check before `requestSession()` or `activateAR()`.
- Select the first configured advisory-available engine in profile order.
  A known-unavailable preferred engine may launch its fallback from the same
  gesture.
- After asynchronous failure, denial, or cancellation, tear the failed engine
  down and publish `fallback-ready`. Require `launchFallback()` from a new
  gesture; never silently open a second camera runtime or external viewer.
- Keep the model-viewer fallback loaded, DOM-connected, and ready before its
  action becomes enabled.
- Keep model-viewer platform capability probing separate from asset loading.
  Capability checks must not set `aria-busy` or display a model loader. Enable
  the automatic AR action only for a positively available immersive engine;
  terminal unsupported states show device guidance without a launch or retry
  action. Reserve “Check again” for transient probe failures.

## Respect lifecycle and object ownership

- One application-level camera/session lease owns all managed permission-bearing
  runtimes. Never start competing camera, sensor, or XR sessions.
- Treat injected renderer, scene, camera, container, video, stream, and other
  developer-supplied objects as borrowed. Never dispose them.
- Adapters dispose only what they create: tracks, sessions, listeners, workers,
  anchors, hit-test sources, textures, render loops, observers, and owned DOM.
- Constructor-only option changes set `needsRestart` and emit
  `restart-required`; never silently restart a permission-bearing runtime.
- Respect `renderLoop` ownership. Do not replace an existing TresJS or engine
  animation loop, and restore any loop paused for immersive WebXR.
- Make stop/dispose idempotent and guard stale async continuations with an
  operation generation or abort signal.

## Keep tracking and gestures composable

- Separate tracker-owned pose nodes from user-owned rotation, scale, and
  translation nodes.
- Keep hot frame matrices and pointer coordinates outside deep Vue reactivity.
- Preserve pointer capture, mouse/touch/pen parity, tap-versus-drag thresholds,
  pinch scaling, two-pointer translation, wheel support, cancellation, and
  OrbitControls arbitration.
- Provide keyboard/button alternatives for essential manipulation and placement,
  a polite status region, visible focus, and reduced-motion behavior.
- Recompute model bounds only when the asset or developer request changes.
  Keep bounds-centering distinct from bottom-center room placement, cap DPR,
  pause offscreen previews, dispose OrbitControls when disabled, and publish
  preview reset state only when controls cross their saved home pose.
- Preserve the preview surface CSS-variable contract and transparent canvas;
  normal Vue class/style passthrough must remain sufficient for background,
  border, radius, shadow, and minimum-height customization.
- Preserve `NuxtArModel`'s uniform physical-size contract across TresJS and
  WebXR. Treat an explicit `iosSrc` and Scene Viewer source as author-scaled
  assets; never claim a web transform changes those external files. Preserve
  explicit `iosSrc` when broad supported-iPhone-browser Quick Look coverage is
  required, and never infer `ar-scale="fixed"` from dimension metadata.
- Keep descriptor loading state, `aria-busy`, polite status, reduced-motion-safe
  presentation, scoped loading slots, and custom-loader overrides aligned.
  Native-viewer handoff cannot keep page DOM visible after presentation starts.
- Keep Room's user scale and gesture classifier reset together. Respect
  `twoPointerPan`, placement offsets, startup screen anchors, and independent
  rotation/scale/translation-after-placement policies in pointer, keyboard,
  controller, status, and documentation paths. Startup screen anchors affect
  only the no-hit ghost; never detach a hit-tested model from its real surface.
- Keep the development engine badge accurate for every feature façade and
  absent from production behavior.

## Maintain target provenance

- Compile MindAR `.mind`, AR.js `.patt`, and NFT `.iset/.fset/.fset3` only at
  build time from project-owned sources.
- Update `ar-targets.json` and its generated provenance manifest together.
  The read-only checker must fail for missing outputs or a changed source hash.
- Record the exact resolved generator version. Never fabricate or rename target
  artifacts and never bundle a runtime compiler.

## Verify proportionally

Run:

```text
pnpm ar:targets:check
pnpm lint
pnpm typecheck
pnpm build
pnpm verify
```

For optional-engine changes, also verify a copied model-viewer-only fixture has
no TresJS, Three.js, or camera-engine implementation chunk. For runtime work,
record the relevant physical-device results: Android Chrome WebXR/Scene Viewer,
iOS Safari/Quick Look, MindAR image/face, AR.js marker/NFT, LocAR GPS/orientation,
permission denial, insecure context, restrictive policy, missing sensors, poor
GPS, suspension, interruption, repeated start/stop, and mouse/touch/pen plus
keyboard input. A desktop production build cannot replace that matrix.

Update the related docs and this skill when a public contract, minimum API
shape, package boundary, target format, or acceptance requirement changes.
