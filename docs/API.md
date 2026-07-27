# API reference

The module exposes two intentionally different APIs:

- Feature façades own capability ordering and explicit fallback state.
- Transparent adapters expose one upstream engine without selecting a fallback.

Enabled components and composables are auto-registered by Nuxt. The generated `#nuxt-immersive-ar` alias exports public types, errors, composables, enabled components, and enabled engine loaders. Disabled engine/feature exports are absent so they cannot pull implementation chunks into a narrower project.

## Naming

Module option keys and runtime profile IDs differ where Vue/JavaScript naming requires it:

| Module option | Runtime engine ID |
| --- | --- |
| `webxr` | `webxr` |
| `modelViewer` | `model-viewer` |
| `mindAr` | `mindar` |
| `arJs` | `arjs` |
| `locAr` | `locar` |
| — | `inline` or `fallback` |

## Feature controller

Every feature façade slot-provides a controller with this contract:

```ts
interface NuxtArFeatureController {
  readonly state: Readonly<ShallowRef<NuxtArFeatureState>>;
  readonly capabilities: Readonly<ShallowRef<NuxtArCapabilitySnapshot>>;
  readonly activeEngine: Readonly<ShallowRef<NuxtArEngineId | null>>;
  readonly activeAdapter: Readonly<ShallowRef<unknown>>;
  check(options?: { force?: boolean }): Promise<NuxtArCapabilitySnapshot>;
  launch(): Promise<void>;
  launchEngine(engine: NuxtArEngineId): Promise<void>;
  launchFallback(): Promise<void>;
  stop(): Promise<void>;
  retry(): Promise<void>;
  invalidateCapabilities(reason?: string): void;
}
```

`state` is a discriminated union:

```text
idle
checking
ready
launching { engine }
active { engine }
stopping { engine }
fallback-ready { failedEngine, fallbackEngine, error }
error { code, error }
```

Capability results distinguish `available`, `unavailable`, `unknown`, and `misconfigured`. They include an engine ID and stable reason such as `insecure-context`, `permission-policy`, `api-unavailable`, `unsupported-session`, `probe-error`, `engine-disabled`, or `invalid-configuration`.

`launch()` never awaits a fresh capability probe. It uses the current advisory snapshot and chooses the first result that is not known `unavailable` or `misconfigured`. A failed asynchronous launch is stopped before the controller enters `fallback-ready`; only a later `launchFallback()` starts the next engine.

## Shared feature props, events, slot, and exposes

Except where the component-specific table says otherwise, feature façades accept:

| Prop | Type/default | Contract |
| --- | --- | --- |
| `engineOrder` | `readonly NuxtArEngineId[]`/profile default | Ordered strategy selection. IDs must be configured by the feature. |
| `engineBindings` | `Partial<Record<NuxtArEngineId, Record<string, unknown>>>`/`{}` | Passed through `v-bind` to the corresponding raw root. Feature-specific direct props win. |
| `autoCheck` | `boolean`/`true` | Runs a permission-free check after mount. |
| `autoRefresh` | `boolean`/`true` | Tracking/immersive façades refresh after visible/device changes. `NuxtArRoom` does not expose this prop. |
| `selectionMode` | `"fallback" \| "manual"`/`"fallback"` | Changes the built-in presentation: one ordered launch action or one action per engine. |
| `disabled` | `boolean`/`false` | Prevents launch and stops an active controller when it becomes true. |
| `ui` | `boolean` | Enables the minimal built-in presentation. Bind false as `:ui="false"`, not `ui="false"`. |
| `labels` | `NuxtArFeatureLabels`/`{}` | Overrides accessible launch/fallback/retry/stop/checking/unavailable/error text. |

Common events for `NuxtArImmersiveAr` and the four tracking/location façades are:

| Event | Payload |
| --- | --- |
| `capabilities` | `(snapshot)` |
| `state-change` | `(state)` |
| `engine-change` | `(engine \| null)` |
| `launched` | `(engine, adapter)` |
| `stopped` | `(previousEngine \| null)` |
| `fallback-ready` | `(failedEngine, fallbackEngine, error)` |
| `error` | `(error)` |

Their default scoped slot receives `{ controller, state, capabilities, activeEngine, activeAdapter }`, where all values except `controller` are current snapshots. The component expose proxy supplies `controller` plus `check()`, `launch()`, `launchEngine()`, `launchFallback()`, `stop()`, `retry()`, and `invalidateCapabilities()`.

In development builds, feature façades also render a non-interactive diagnostic badge for the current engine (`WebXR`, `model-viewer`, `MindAR`, `AR.js`, `LocAR`, inline TresJS, or the non-AR fallback). Room keeps it inside the WebXR DOM-overlay root. Scene Viewer and Quick Look cannot display page DOM, so their badge is visible only around the native handoff/return. The badge is compiled out of production behavior and does not change the controller contract.

## Feature components

### `NuxtArRoom`

Default chain: `webxr` → `model-viewer` → `inline`. Built-in UI defaults to on.

Additional props:

| Prop | Type/default |
| --- | --- |
| `model` | Required `NuxtArModel`; see the physical-size contract below. `NuxtArModelDescriptor` remains an equivalent compatibility name. |
| `orbitControls` | `boolean \| NuxtArOrbitControlsOptions`, default `true` |
| `gestures` | `NuxtArPointerGestureOptions`, default `{}` |
| `allowRotationAfterPlacement` | `boolean`, default `false`; enables WebXR user yaw after placement. |
| `allowScaleAfterPlacement` | `boolean`, default `false`; enables WebXR pinch, wheel, keyboard, and controller scale commands after placement. |
| `allowTranslationAfterPlacement` | `boolean`, default `false`; enables WebXR plane translation after placement. |
| `modelLoading` | Optional Boolean override for application-owned/custom model loading. Descriptor GLBs are tracked automatically. |

All three post-placement transform props default to false, so a placed WebXR model remains fixed until Reposition is used. They can be enabled independently. These policies govern module-provided pointer, touch, pen, keyboard, and exposed-controller commands; external Scene Viewer and Quick Look gestures remain platform-owned.

Room labels are `launch`, `fallback`, `retry`, `reposition`, `exit`, `rotateLeft`, `rotateRight`, `zoomIn`, `zoomOut`, `recenter`, `resetScale`, `loadingPreview`, `loadingImmersive`, and `preparingArModel`. Its lifecycle events follow the common contract, including `fallback-ready(failedEngine, fallbackEngine, error)`, plus `preview-transform-change(transformed)`. Its slots are:

| Slot | Props |
| --- | --- |
| `default` | Common feature slot props |
| `model` | `{ preview, descriptor, targetHeight, targetWidth, targetDepth }` for a custom Tres model |
| `status` | `{ content, activeEngine }` |
| `actions` | `{ launch, launchFallback, stop, recenter, isPreviewTransformed }` |
| `loading` | `{ phase, label, progress, activeEngine }`; `phase` is `preview`, `immersive`, or `model-viewer`, and progress is nullable. |

Room exposes `controller`, `webXrController`, `state`, `capabilities`, `activeEngine`, `activeAdapter`, readonly `isModelLoading`, readonly `isPreviewTransformed`, `modelViewerError`, `modelViewerProgress`, `modelViewerProgressReason`, all common action methods, `invalidateCapabilities()`, `recenter()`, `recomputeBounds()`, `rotatePreviewBy(radians)`, `zoomPreviewBy(factor)`, `resetScale()`, and `reposition()`. The Room-level reset methods synchronize the WebXR transform and gesture classifier. `webXrController` is the specialized placement controller with readonly `scale`/`scaleModified`, surface and placement state, rotation, scale, translation, raw transform resets, and model state. The built-in Reset size action appears while native WebXR scale differs from `1`, except after placement when scale is locked.

Descriptor loading displays an accessible, reduced-motion-safe spinner in both the TresJS preview and an active WebXR overlay. Room treats model-viewer's permission-free platform selection separately from loading its asset: capability probing shows “Checking AR support,” while “Preparing AR model…” and `isModelLoading` are reserved for a positively selected model-viewer AR mode whose asset is still loading. Room waits for that connected element and asset before enabling launch and forwards the upstream heuristic progress to the loading slot. The `aria-busy` state and polite status region remain available when the visual UI is replaced. A custom `model` slot must drive `modelLoading`; the component cannot infer an application-owned loader's lifecycle.

With `autoCheck: true`, the built-in “View in your space” action is withheld until WebXR or model-viewer reports `available`; the inline TresJS preview is not presented as an AR launch action. When every configured immersive engine is terminally unavailable, the default status reads “AR is not available on this device” and directs the visitor to Chrome on a supported Android phone or Safari on a supported iPhone. Terminal unsupported results expose no default retry action. “Check again” is reserved for a transient capability-probe error with `recovery: "check-support"`. Headless consumers retain `check()`, `retry()`, manual engine controls, and the status/actions slots; setting `autoCheck: false` keeps advisory-unknown launch control with the developer.

The descriptor-driven GLB is centered from its bounds for inline preview and shifted to a bottom-center floor transform for placement. Custom/animated slot content owns its graph and should call `recomputeBounds()`/`recenter()` after meaningful changes. The built-in Recenter preview action appears only after OrbitControls leaves its latest bounds-framed home state.

Room's shared TresJS/WebXR camera uses a `0.01 m` near plane so human-scale geometry remains visible when it is close to, but still outside, the viewer. Three.js propagates that camera range to the active WebXR render state. While hit testing has no horizontal result, Room uses `model.startupPreview` to position a gaze-relative model ghost and withholds the placement reticle until a real surface pose exists. Once a hit exists, the model and reticle use the detected surface pose without a screen-space offset. Physically crossing inside a normal one-sided mesh still exposes its authored interior/back-face behavior; Room does not rewrite asset materials.

Room's native binding consumes `sessionInit`, `requiredFeatures`, `optionalFeatures`, `depthSensing`, `referenceSpaceType`, and `hitTestOptions`; the DOM-overlay root and Tres renderer/scene/camera remain Room-owned invariants. Use `NuxtArImmersiveAr` with `NuxtArWebXr`, or the raw adapter directly, when every WebXR listener/configure hook and handle must pass through unchanged.

#### `NuxtArModel` dimensions, startup preview, and floor offset

```ts
interface NuxtArModel {
  src: string;
  iosSrc?: string;
  alt: string;
  realWorldWidth?: number;
  realWorldHeight?: number;
  realWorldDepth?: number;
  placementOffset?: { x?: number; y?: number; z?: number };
  startupPreview?: {
    screenX?: number;
    screenY?: number;
    modelAnchor?: "center" | "bottom";
  };
}
```

Use `satisfies NuxtArModel` to validate a reusable descriptor without widening its literal fields. One real-world dimension produces an exact aspect-ratio-preserving size. When two or three are supplied, they describe a maximum bounding box and the smallest axis ratio wins. This prevents distortion; non-limiting axes can be smaller than their maximum.

TresJS preview and WebXR normalize the loaded GLB directly. Room applies the same uniform inline `scale` to model-viewer, but it does not infer `ar-scale="fixed"` from dimensions. That model-viewer option is a native-viewer interaction policy, not proof that an external asset has correct units, and forcing it can break an iOS Quick Look handoff. Set `engineBindings["model-viewer"].arScale` (or `"ar-scale"`) explicitly only after testing the authored native asset.

An explicit `iosSrc` is a separate, author-scaled asset and is required for Quick Look support in some iPhone browsers outside Safari. It must already have the intended physical dimensions; this repository's current Matilda USDZ is retained for compatibility but its authored scale is not claimed to be 1.68 m. Safari can omit `iosSrc` and let model-viewer generate a transformed USDZ from the inline GLB, but that generated path is not a broad-iOS-browser replacement. Scene Viewer likewise downloads the original GLB and cannot be assumed to apply the page's scene-graph normalization. See [USDZ_GENERATION.md](./USDZ_GENERATION.md).

The floor-placement pivot is bottom-centre by default. `placementOffset` moves the visible model from the detected hit pose in surface-local metres. For example, `{ y: -0.02 }` lowers it by two centimetres to compensate for geometry around the feet; excessive negative Y sinks geometry below the detected floor. This offset does not move the hit-test reticle or change native Scene Viewer/Quick Look placement.

`startupPreview` applies only before WebXR has a valid surface hit. `screenX` and `screenY` are normalized viewport coordinates measured from the top-left and clamped to `0–1`. The defaults are `0.5`, `0.5`, and `modelAnchor: "center"`. For example, `{ screenX: 0.5, screenY: 0.7, modelAnchor: "bottom" }` aligns the model's bottom centre 30% above the viewport bottom while scanning. It never offsets a real hit pose or changes model-viewer, Scene Viewer, or Quick Look.

The public helpers `resolveNuxtArModelDimensions()`, `resolveNuxtArModelScale()`, `hasNuxtArModelDimensions()`, `normalizeNuxtArPlacementOffset()`, and `normalizeNuxtArStartupPreview()` are available from `#nuxt-immersive-ar` for custom loaders and renderers.

### `NuxtArImmersiveAr`

Default chain: `webxr` → `model-viewer` → `fallback`. It is intentionally headless by default (`ui: false`). Additional prop: `autoRefresh`.

Slots:

- `default`: common feature slot.
- `webxr`: raw WebXR slot values plus `controller`.
- `model-viewer`: children of the connected model-viewer element.
- `fallback`: common feature slot.

Pass model-viewer properties/attributes/listeners through `engineBindings["model-viewer"]`. The element is connected before its action is enabled.

### `NuxtArImageTracking`

Default chain: `mindar` → `arjs` → `fallback`; built-in UI defaults to on.

| Additional prop | Default/purpose |
| --- | --- |
| `autoRefresh` | `true` |
| `imageTargetSrc` | MindAR `.mind` public URL |
| `targetIndex` | `0` |
| `anchorBindings` | `{}` passed to `NuxtArMindArImageAnchor` |
| `nftDescriptorsUrl` | AR.js NFT public base URL without an extension |
| `nftBindings` | `{}` passed to `NuxtArArJsNft` |

Slots are `default`, `mindar`, `arjs`, and `fallback`. `mindar` receives root and anchor values when a target is configured; `arjs` receives root and NFT marker values when an NFT base is configured. A missing target marks that engine `misconfigured` rather than starting it.

### `NuxtArFaceTracking`

Default chain: `mindar` → `fallback`; built-in UI defaults to on.

| Additional prop | Default/purpose |
| --- | --- |
| `autoRefresh` | `true` |
| `landmarkIndex` | `1`; `null` disables the anchor child |
| `faceMesh` | `false` |
| `anchorBindings` | `{}` passed to `NuxtArMindArFaceAnchor` |
| `meshBindings` | `{}` passed to `NuxtArMindArFaceMesh` |

Slots are `default`, `mindar`, `anchor`, `mesh`, and `fallback`.

### `NuxtArMarkerTracking`

Default chain: `arjs` → `fallback`; built-in UI defaults to on.

| Additional prop | Default/purpose |
| --- | --- |
| `autoRefresh` | `true` |
| `markerType` | `"unknown"`; also accepts `"pattern"`, `"barcode"`, or `"nft"` |
| `patternUrl` | Required when `markerType` is `pattern` |
| `barcodeValue` | Required when `markerType` is `barcode` |
| `descriptorsUrl` | Required public base when `markerType` is `nft` |
| `markerBindings` | `{}` passed to the marker/NFT child |

Slots are `default`, `arjs`, `marker`, and `fallback`. Invalid target configuration reports `misconfigured` before camera launch.

### `NuxtArLocationAr`

Default chain: `locar` → `fallback`; built-in UI defaults to on.

Additional props are `autoRefresh` (default `true`) and `startGpsOnStart` (default `true` for this façade). Slots are `default`, `locar`, and `fallback`. The fallback should present the same places as a semantic list or map.

## Headless orchestration components and composables

### `NuxtArProvider`

Props are `profile` (required), `autoCheck` (`true`), `autoRefresh` (`true`), and `disabled` (`false`). It emits all common feature events and exposes the complete owned controller, including `invalidateCapabilities()` and `dispose()`. Its only scoped slot receives the common feature slot props. Descendants can call `useNuxtArController()` without arguments to inject this controller.

### `defineNuxtArProfile(profile)`

Preserves literal engine IDs and validates a non-empty profile ID, non-empty order, no duplicate ordered engines, a strategy for every ordered ID, and matching strategy IDs. A strategy contains:

```ts
interface NuxtArEngineStrategy<TAdapter = unknown> {
  readonly id: NuxtArEngineId;
  check?: NuxtArCapabilityProbe;
  launch(context: {
    engine: NuxtArEngineId;
    capability: NuxtArCapabilityResult;
    signal: AbortSignal;
  }): TAdapter | Promise<TAdapter>;
  stop?(context: {
    engine: NuxtArEngineId;
    adapter: unknown;
  }): void | Promise<void>;
  getAdapter?(): TAdapter | null;
}
```

Strategies own their vendor instances and must make `stop` idempotent. Observe `signal` and clean a late result before returning from a stale operation.

### `useNuxtArController(profile?, options?)`

With a profile, owns a controller. Without a profile, injects the nearest provider controller. Options include `autoCheck`, `autoRefresh`, `disabled` (Boolean or getter), and lifecycle callbacks matching the feature events.

The controller rejects concurrent launches, aborts stale operations, and disposes on scope teardown. It also rejects switching while an engine is active: call `stop()`, then launch the next engine from a fresh user action. It never queues a permission request or waits through teardown before another privileged request because either would lose user activation.

### `useNuxtArCapabilities(profile, options?)`

Returns readonly `capabilities`, `check()`, `invalidate()`, and `dispose()`. Results are immutable shallow snapshots. `check()` reuses a cached result unless `{ force: true }`; it never calls `requestSession()`, `getUserMedia()`, geolocation, or sensor permission APIs. With auto-refresh, a `devicechange` or return to a visible document invalidates and rechecks. Server snapshots remain `unknown`.

### `NuxtArPreview`

| Prop | Default |
| --- | --- |
| `model` | Required descriptor |
| `orbitControls` | `true` or an options object |
| `maxDpr` | `2` |
| `paused` | `false` |
| `controlsUi` | `true` |
| `modelLoading` | Automatic for descriptor GLBs; optional Boolean override for a custom model slot |
| `loadingUi` | `true`; false keeps loading state/slot available without the default spinner |

Events are `loaded(object)`, `bounds({ box, sphere })`, `error(error)`, and `preview-transform-change(transformed)`. Slots are `model({ descriptor, recomputeBounds })` and `loading({ phase, label, progress })`. Exposes are readonly `isVisible`, readonly `isModelLoading`, readonly `isPreviewTransformed`, `recenter()`, `recomputeBounds()`, `rotateLeft()`, `rotateRight()`, `zoomIn()`, and `zoomOut()`.

The component uses `<ClientOnly>`, switches TresJS from continuous rendering to on-demand rendering when offscreen or explicitly paused, clamps DPR, derives bounds once per asset/request, frames the bounding sphere, and disposes OrbitControls when disabled. Its Recenter action is hidden at the bounds-framed home pose and appears after orbit, pan, or dolly changes. Its default spinner is rendered outside the client-only canvas so server/client boundaries remain explicit; controls stay inactive until the model is ready.

Both `NuxtArPreview` and `NuxtArRoom` accept normal Vue `class` and `style` attributes on their root. Their transparent TresJS canvases reveal the themed root surface. Stable variables are `--nuxt-ar-preview-background`, `--nuxt-ar-preview-border-color`, `--nuxt-ar-preview-border-width`, `--nuxt-ar-preview-border-style`, `--nuxt-ar-preview-border-radius`, `--nuxt-ar-preview-box-shadow`, and `--nuxt-ar-preview-min-height`. Use slots or the headless façade when presentation changes extend beyond this surface contract.

### `NuxtArGestureSurface` and `useNuxtArGestures()`

Gesture-surface props are `options`, `disabled` (`false`), `ariaLabel`, and `keyboardStep` (`12`). It emits `tap`, `rotate`, `scale`, `translate`, `selection-change`, `gesture-start`, and `gesture-end`; its slot receives `{ phase, pointerCount, selection }`; it exposes readonly `phase`, readonly `pointerCount`, readonly `selection`, `replaceSelection()`, `clearSelection()`, `resetScale()`, and `reset()`. `resetScale()` changes only the cumulative scale clamp; `reset()` clears all active/cumulative gesture state. Enter/Space provides the keyboard-equivalent tap action.

The composable returns the same pointer/wheel handlers and readonly state without owning DOM or Three.js transforms. Optional command snapping/clamping, application-supplied raycast selection, replace/append/toggle selection, and structural OrbitControls arbitration remain engine-independent. See [GESTURES.md](./GESTURES.md).

## Transparent raw-adapter contract

### Common state and controls

Permission-owning imperative roots implement:

```ts
interface NuxtArRawAdapterExpose<TInstance, TNamespace> {
  readonly state: Readonly<ShallowRef<{
    status:
      | "idle"
      | "loading"
      | "ready"
      | "starting"
      | "running"
      | "stopping"
      | "error"
      | "disposed";
    needsRestart: boolean;
    error: Error | null;
  }>>;
  readonly instance: Readonly<ShallowRef<TInstance | null>>;
  readonly namespace: Readonly<ShallowRef<TNamespace | null>>;
  whenReady(): Promise<TInstance>;
  start(): Promise<void>;
  stop(): Promise<void>;
  restart(): Promise<void>;
  resize(): void;
  update(delta?: number): void;
  dispose(): Promise<void>;
}
```

`autoStart` defaults to false. `whenReady()` imports, validates, constructs, and runs `configure` without starting permission-bearing work. `start()` acquires the single application-level camera/XR lease. `stop()` releases permission-bearing work and the lease but retains the configured instance for reuse. `dispose()` stops and releases the instance; unmount calls it. `restart()` is always an explicit developer action. The WebXR adapter rebuilds to `ready` but does not implicitly request another session after an asynchronous stop; call `start()` from a fresh user gesture.

Constructor-bound prop changes set `state.needsRestart` and emit `restart-required`; they never silently restart a root camera/session. AR.js marker children may rebuild their own non-camera marker controls when marker props change.

### Options, listeners, and configure

- `options`/engine-specific option bags extend `Record<string, unknown>` so newer constructor fields pass through.
- Explicit typed convenience props are applied after an option bag and take precedence when defined.
- `listeners` uses exact upstream names and receives the original payload object; one or multiple handlers can be supplied per name.
- `raw-event` emits `{ name, payload }` without cloning or translation.
- Vue-friendly event aliases are additional conveniences and do not replace raw names.
- `configure(instance, context)` runs after construction and before `start()`. Context contains the full verified namespace, engine label, and borrowed external handles.

For a future event source the adapter does not yet subscribe to, use `configure` or an exposed raw handle to attach/remove the upstream listener directly.

### External object ownership

`container`, `videoElement`, `renderer`, `scene`, `camera`, AR.js `source`/`context`, and other explicitly supplied objects are borrowed. An adapter never disposes them. It may attach and later detach a developer-owned object when that attachment is the adapter's responsibility.

Adapter-created renderers, streams, videos, source/context objects, controls, listeners, workers, anchors, hit-test sources, loops, observers, and DOM nodes are released by their owner. Developer-created geometry, materials, textures, and Object3D graphs remain the developer's disposal responsibility.

### Render-loop ownership

MindAR, AR.js, and LocAR accept `renderLoop: "auto" | "tres" | "engine" | "manual"` (default `"auto"`).

- `auto`: an injected TresJS loop owns updates inside `TresCanvas`; otherwise the adapter owns requestAnimationFrame, including standalone use with a borrowed renderer.
- `tres`: TresJS owns rendering; the adapter does not start a second loop.
- `engine`: adapter owns its update loop.
- `manual`: developer calls `update(delta)`.

Adapters do not replace an existing animation loop. WebXR uses the supplied renderer's `WebXRManager` and a separate session animation callback only to observe frame/module data.

### Common root events and slot values

MindAR, AR.js, and LocAR roots emit `ready`, `start`, `stop`, `disposed`, `error`, `restart-required`, and `raw-event`. Their default slots include the common expose refs/methods plus snapshot fields `currentState`, `currentInstance`, and `currentNamespace`; engine roots add their raw handles.

## `NuxtArWebXr`

This adapter exposes the native browser API; it does not select model-viewer.

Props and defaults:

| Prop | Default/contract |
| --- | --- |
| `container`, `videoElement`, `renderer`, `scene`, `camera` | Explicit borrowed handles; otherwise inherited structurally from the nearest TresJS context when available |
| `sessionMode` | `"immersive-ar"` |
| `sessionInit` | Open session-init bag; explicit feature props override it |
| `requiredFeatures` | `["hit-test"]` |
| `optionalFeatures` | `anchors`, `plane-detection`, `light-estimation`, `depth-sensing` |
| `depthSensing` | GPU-first usage and broad data-format preferences; explicit values override `sessionInit.depthSensing` |
| `referenceSpaceType` | `"local"` |
| `hitTest` | `true` |
| `hitTestOptions` | `{}`; the adapter supplies viewer space |
| `domOverlayRoot` | Adds `dom-overlay` and `domOverlay.root` when provided |
| `lightProbeOptions` | `{}` |
| `listeners` | Exact raw event listener map |
| `configure` | `(instance, context)` before session request |
| `autoStart` | `false` |

Events are `ready(instance)`, `start(session)`, `stop(sessionOrNull)`, `frame(frame)`, `hit-test(results)`, `session-end(session)`, `error(error)`, `restart-required(instance)`, and `raw-event({ name, payload })`.

The slot provides common raw controls plus `currentSession` and `currentReferenceSpace`. Exposes add:

- `session`, `referenceSpace`, `viewerSpace`, and `hitTestSource`.
- `anchors`, detected `planes`, and `lightProbe`.
- `getFrame()` and `getHitTestResults()` for hot data without per-frame Vue writes.
- `checkSupport()` without a session request.
- `createAnchor(hitTestResult)` with tracked cleanup.
- `getDepthInformation(view)` for the current frame.

The mutable raw instance contains the borrowed container/video/renderer/scene/camera, renderer manager, session, reference spaces, hit-test source/results, current frame, anchors, planes, and light probe. Optional modules can remain null even after a successful base session. Move a desired optional feature to `requiredFeatures` when the experience cannot operate without it.

## `NuxtArModelViewer`

`NuxtArModelViewer` is deliberately different from every Vue wrapper:

- The real `<model-viewer>` is its only DOM root.
- It declares no public runtime props and no Vue emits, so it cannot consume/filter unknown bindings or listeners.
- Every `$attr`, native property binding, listener, class, style, ARIA/data attribute, and original `Event`/`CustomEvent` is forwarded.
- The standard installed `@google/model-viewer` distribution is dynamically imported and registered only on the client.
- The module recognizes `model-viewer` as a custom element while preserving Nuxt's existing `isCustomElement` predicate.
- There is no invented `v-model`, wrapper style, or behavioral default.

The default slot is canonical: use native `slot="poster"`, `slot="ar-button"`, dynamic `slot="hotspot-*"`, or any future slot. Vue named slots are mapped to the same native slot name as a convenience. CSS custom properties and `::part(...)` selectors target the actual element.

Exposes:

| Expose | Contract |
| --- | --- |
| `element` | Readonly ref to the exact custom element |
| `constructor` | Readonly ref to the registered upstream constructor |
| `error` | Registration/compatibility failure |
| `whenReady()` | Resolves the connected raw element after registration |

The raw element carries all present/future properties and methods, including `activateAR()`. Cache it before a click and call `activateAR()` synchronously inside that click; do not await `whenReady()` or a capability check first.

Strict convenience types include `NuxtArModelViewerPropertyBindings`, `NuxtArModelViewerEventMap`, `NuxtArModelViewerEventListeners`, `NuxtArModelViewerFixedSlot`, `NuxtArModelViewerExpose`, and the constructor/module/error/loop/render-scale detail types. Known fixed slots are `canvas`, `poster`, `ar-button`, `pan-target`, `interaction-prompt`, `finger0`, `finger1`, `progress-bar`, and `exit-webxr-ar-button`; names such as `default-ar-button` are CSS parts, not slots. The generated barrel also re-exports upstream `ModelViewerElement`, `RGB`, `RGBA`, annotation/hotspot, animation, AR, controls, environment, loading, scene-graph, staging, camera/renderer, vector, framing, and progress types. Property and listener bindings retain permissive record escape hatches for newer APIs; the canonical default slot preserves future slot names.

model-viewer normally owns a renderer and internal Three.js implementation separate from the TresJS application. Its external-renderer registration is an advanced rendering interface; it does not make model-viewer's loaded asset the same live TresJS `Object3D` or share scene ownership.

## MindAR adapters

### `NuxtArMindArImage`

Props: open `options`; `listeners`; `configure`; `autoStart`; `renderLoop`; borrowed `container`, `videoElement`, `renderer`, `scene`, `camera`; and typed conveniences `imageTargetSrc`, `maxTrack`, `uiLoading`, `uiScanning`, `uiError`, `filterMinCF`, `filterBeta`, `warmupTolerance`, `missTolerance`, `userDeviceId`, and `environmentDeviceId`. UI Booleans map to MindAR's `"yes"`/`"no"` values.

Common root events/exposes apply. Additional exposes/slot values include anchors, camera, controller, WebGL/CSS renderers and scenes, scene, video, `switchCamera()`, and the untouched upstream namespace.

### `NuxtArMindArImageAnchor`

Props: required `targetIndex`, optional `css`, `listeners`, and `configure(anchor, instance)`. Events: `ready`, `target-found`, `target-lost`, `target-update`, `error`, and `raw-event`; exact listener names are `targetFound`, `targetLost`, and `targetUpdate`. Exposes and slot props: `anchor`, `group`, `whenReady()`, `restart()`, and `dispose()`. Target/CSS changes recreate only the child anchor, never the camera root.

The slot does not automatically parent an arbitrary Tres object. Attach/reparent developer content to the exposed group deliberately.

### `NuxtArMindArFace`

Props: open `options`; common root props; borrowed external context; and `uiLoading`, `uiScanning`, `uiError`, `filterMinCF`, `filterBeta`, `userDeviceId`, `environmentDeviceId`, and `disableFaceMirror`. Additional exposes/slot values include anchors, controller, camera, WebGL/CSS renderers and scenes, face meshes, video, upstream namespace, `registerTrackingCallback()`, and `switchCamera()`.

### `NuxtArMindArFaceAnchor`

Props: required `landmarkIndex`, `listeners`, and `configure(anchor, instance)`. Events/exposes/slot props match the image anchor. Face target-found/lost/update aliases are derived from the untouched controller update object.

### `NuxtArMindArFaceMesh`

Props: `addToScene` (`true`), `listeners`, and `configure(mesh, instance)`. Events: `ready`, `error`, and `raw-event`. Exposes/slot props: `mesh`, `whenReady()`, `restart()`, and `dispose()`. Cleanup detaches the mesh; geometry/material disposal remains the developer's responsibility.

MindAR's low-level Three integration is less stable than its high-level examples. Use raw handles intentionally and retest the installed version after upgrades.

## AR.js adapters

The implementation loads the Three.js ESM builds shipped by `@ar-js-org/ar.js >=3.4.8`; it never imports the package's A-Frame entry. Public names remain AR.js.

### `NuxtArArJs`

Props: `sourceOptions`, `contextOptions`, `rendererOptions`, `listeners`, `configure`, `autoStart`, `renderLoop`, borrowed `container`/`videoElement`/`renderer`/`scene`/`camera`, and optionally borrowed `source` and tracking `context`.

Common root events apply. Additional exposes/slot values include source, tracking context, renderer, scene, camera, untouched module namespace, `THREEx`, and `ARjs`. A standalone root creates its own renderer/scene/camera/source/context; external objects are borrowed. The source and tracking context initialize only in `start()`.

### `NuxtArArJsMarker`

Props: open `options`, `listeners`, `configure(controls, object, root)`, optional developer `object`, `addToScene` (`true`), `type`, `patternUrl`, `barcodeValue`, `size`, `minConfidence`, and `changeMatrixMode`.

Events: `ready`, `marker-found`, `marker-lost`, `error`, and `raw-event`; raw names are `markerFound` and `markerLost`. Exposes/slot values: readonly `controls`, `object`, `visible`, `error`, plus `whenReady()`, `restart()`, and `dispose()`; current snapshot aliases are also slot-provided.

### `NuxtArArJsNft`

Required prop: `descriptorsUrl` without `.iset`, `.fset`, or `.fset3`. It otherwise accepts the marker's options/listeners/configure/object/add-to-scene/size/confidence/matrix-mode props, forces `type: "nft"`, and has the same events/exposes/slot.

Marker controls are created only after the root context is running. Cleanup removes ARController listeners, suppresses the upstream initialization poll, terminates NFT workers, and disposes controls and an attachment it created. It never disposes a developer Object3D's geometry/materials.

## LocAR adapters

### `NuxtArLocAr`

Props: open `options`, `listeners`, `configure`, `autoStart`, `renderLoop`, `startGpsOnStart` (`false` on the raw root), and borrowed `container`, `videoElement`, `renderer`, `scene`, and `camera`. If either external scene/camera is supplied, both are required.

The managed component intentionally composes LocAR's lower-level `LocAR`, `DeviceOrientationControls`, and camera APIs so construction stays permission-free and every stream, loop, listener, and DOM node can be released. Its exposes and slot include all documented runtime constructors (`App`, `ClickHandler`, `DeviceOrientationControls`, `EventEmitter`, `LocAR`, `SphMercProjection`, and `Webcam`) plus the managed manager/renderer/scene/camera/video/stream/controls. Upstream `App` starts webcam work from its constructor and does not provide an equivalent complete stop contract at the supported baseline. `loadLocAr()` exposes those constructors with their upstream types and retains the untouched namespace for developers who deliberately choose upstream ownership; those instances and their cleanup then belong to the caller.

Typed options cover camera, GPS accuracy/distance, video constraints, device-orientation behavior, renderer, logger, and projection; unknown fields pass through.

Events: common root events plus `gps-update`, `gps-error`, `device-orientation-granted`, and `device-orientation-error`; raw manager/orientation names such as `gpsupdate` are preserved through `listeners`/`raw-event`.

Additional exposes/slot values include manager, renderer, scene, camera, video, media stream, orientation controls, upstream namespace, `whenManagerReady()`, `startGps()`, `stopGps()`, and `fakeGps(longitude, latitude, elevation?, accuracy?)`.

### `NuxtArLocArPlace`

Props: required developer-owned `object`, `longitude`, and `latitude`; optional `elevation`, `properties`, `listeners`, and `configure(object, manager)`. Events: `ready`, `placed`, `error`, and `raw-event`. Exposes/slot props: object, manager, ready, `whenReady()`, `restart()`, and `dispose()`. Coordinate changes reposition the same object; cleanup detaches without disposing it.

LocAR is geographic GPS/orientation placement, not surface detection, world SLAM, or a spatial anchor.

## Client-only loaders

The following helpers bypass Vue and are exported only when their engine is enabled:

- `loadModelViewer()`
- `loadMindAr("image" | "face")`
- `loadMindArImage()`
- `loadMindArFace()`
- `loadArJs()`
- `loadLocAr()`

Call them only after client hydration. Each preserves the complete imported namespace and verifies only the constructor/member shape used by this module. Repeated model-viewer loads share registration; other bundler imports share the module chunk normally.

## Errors

### `NuxtArCompatibilityError`

Thrown on first client load/use when an installed package lacks an API member this adapter requires. Fields are `code: "engine-api-incompatible"`, `engine`, and `missingMembers`. This is a hard typed error, not a console warning. Unknown/new members are not rejected merely because the baseline types do not know them.

### `NuxtArControllerError`

Represents orchestration errors such as disabled features, absent strategies, adapter-not-ready, concurrent launch, no usable engine, and engine launch failure. It carries a stable code and optional engine/cause context.

### `NuxtArResourceBusyError`

Thrown before prompting when another managed camera or XR adapter owns the application-level lease. It uses `code: "resource-busy"` and reports the active label. Launches are rejected rather than queued because a queued launch would lose browser user activation.

## Lifecycle and SSR invariants

- No raw engine library, custom-element registration, `window`, `navigator`, camera, location, motion, or XR request runs during SSR.
- Component mount may lazy-load/construct an enabled client engine, but default mount never requests permission.
- Capability snapshots start unknown on the server, preventing device-dependent hydration markup.
- Low-frequency status uses shallow refs; XR frames, matrices, raw instances, controllers, scene graphs, and pointer samples stay out of deep Vue reactivity.
- One managed camera/XR lease prevents simultaneous permission-bearing runtimes.
- A supplied external object is never disposed. An owned object is released on dispose/unmount.
- `stop()` is reusable; `dispose()` ends ownership. Route unmount invokes cleanup.
- Constructor changes announce `restart-required`; permission-bearing roots never silently restart.
- Capability caches invalidate on device changes, a return to visibility, explicit configuration/profile remount, or developer request.

## Public runtime config

`useRuntimeConfig().public.nuxtImmersiveAr` is serializable, readonly application metadata:

```ts
interface NuxtImmersiveArPublicRuntimeConfig {
  engines: {
    webxr: NuxtArResolvedEngine;
    modelViewer: NuxtArResolvedEngine;
    mindAr: NuxtArResolvedEngine;
    arJs: NuxtArResolvedEngine;
    locAr: NuxtArResolvedEngine;
  };
  features: NuxtArFeatureId[];
  debug: boolean;
}

interface NuxtArResolvedEngine {
  enabled: boolean;
  request: boolean | "auto";
  packageName: string | null;
  minimumVersion: string | null;
  installedVersion: string | null;
}
```

Do not mutate runtime config to enable an engine after build; its loader/component/export may not exist in that build.
