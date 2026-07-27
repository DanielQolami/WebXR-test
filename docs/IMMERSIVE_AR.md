# Nuxt Immersive AR

The local `modules/nuxt-immersive-ar` directory is the Nuxt 4 integration boundary for native WebXR, `<model-viewer>`, MindAR, AR.js, LocAR, TresJS previews, capability selection, resource ownership, and gestures. It has two complementary layers:

- Feature façades choose an ordered engine, expose one controller, and provide explicit fallback behavior.
- Transparent adapters expose each engine independently, including raw instances and future-compatible option/event escape hatches.

The module is intentionally Nuxt-specific. Copy the whole module into another Nuxt 4 application; do not copy individual runtime files into a plain Vue/Vite application and expect module aliases, generated exports, auto-registration, compiler configuration, or runtime config to work. A standalone Vue integration would need a separately designed package and is outside this module's contract.

## Install by capability

Use quoted open lower-bound ranges. Higher versions are allowed; the consuming application's lockfile records the exact resolution.

Every consuming project needs Nuxt 4 and the module's configuration merger:

```bash
pnpm add "nuxt@>=4.0.0" "defu@>=6.1.7"
```

For native WebXR and the centered TresJS preview/`NuxtArRoom`:

```bash
pnpm add \
  "three@>=0.185.1" \
  "@tresjs/core@>=5.8.3" \
  "@tresjs/nuxt@>=5.6.3"
```

Install only the independent engines the project enables:

```bash
pnpm add "@google/model-viewer@>=4.3.1"
pnpm add "mind-ar@>=1.2.5"
pnpm add "@ar-js-org/ar.js@>=3.4.8"
pnpm add "locar@>=0.2.3"
```

MindAR, AR.js, and LocAR need the consuming application's Three.js graph, so install `"three@>=0.185.1"` whenever any of those camera engines is enabled. The module adds Vite's `resolve.dedupe` entry for `three`, which redirects their bare application-facing imports to that dependency even when pnpm also records vendor-transitive Three versions. In `"auto"` mode an engine is excluded when the application dependency is absent; an explicitly enabled engine produces a module-setup error. Prebundled private engine internals can still contain their own implementation and must not be treated as transferable application `Object3D` instances.

Target compilation is build-time tooling, not a runtime dependency:

```bash
pnpm add -D \
  "sharp@>=0.35.3" \
  "@webarkit/nft-marker-creator-app@>=0.4.0"
```

A model-viewer-only project installs only Nuxt, defu, and model-viewer, disables WebXR and all camera engines, and uses `NuxtArModelViewer` or `NuxtArImmersiveAr`. It does not need Three.js or TresJS. See [example 3](./EXAMPLES.md#3-model-viewer-only-nuxt-installation).

## Copy and register the module

Copy `modules/nuxt-immersive-ar` without changing its internal structure, then register the local entry:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["./modules/nuxt-immersive-ar/module"],
  immersiveAr: {
    engines: {
      webxr: true,
      modelViewer: "auto",
      mindAr: "auto",
      arJs: "auto",
      locAr: "auto",
    },
    features: "auto",
    permissionsPolicy: "merge-self",
    debug: false,
  },
});
```

The module auto-registers the enabled `NuxtAr*` components and composables. It also generates a conditional `#nuxt-immersive-ar` barrel for explicit imports and types. Exports belonging to disabled engines/features are intentionally absent.

Use `satisfies NuxtArModel` for reusable Room/Preview descriptors. `realWorldWidth`, `realWorldHeight`, and `realWorldDepth` normalize a GLB with one uniform scale; multiple dimensions are maximum constraints. `placementOffset` adjusts the WebXR bottom-centre floor pivot in metres, while `startupPreview` positions only the no-hit scanning ghost in normalized screen coordinates. See the [Room model contract](./API.md#nuxtarmodel-dimensions-startup-preview-and-floor-offset).

## Complete module options

```ts
interface NuxtImmersiveArModuleOptions {
  engines?: {
    webxr?: boolean;
    modelViewer?: boolean | "auto";
    mindAr?: boolean | "auto";
    arJs?: boolean | "auto";
    locAr?: boolean | "auto";
  };
  features?: "auto" | Array<
    | "room"
    | "immersive-ar"
    | "image-tracking"
    | "face-tracking"
    | "marker-tracking"
    | "location-ar"
  >;
  permissionsPolicy?: false | "merge-self";
  debug?: boolean;
}
```

| Option | Default | Behavior |
| --- | --- | --- |
| `engines.webxr` | `true` | Enables native WebXR. Requires compatible Three.js during Nuxt setup. |
| `engines.modelViewer` | `"auto"` | Enables model-viewer only when its compatible package is installed. |
| `engines.mindAr` | `"auto"` | Enables image/face adapters only when compatible MindAR is installed. |
| `engines.arJs` | `"auto"` | Enables AR.js marker/NFT adapters only when the Three.js distribution is installed. |
| `engines.locAr` | `"auto"` | Enables GPS/orientation adapters only when compatible LocAR is installed. |
| `features` | `"auto"` | Registers only façades whose dependency graph is available. |
| `permissionsPolicy` | `"merge-self"` | Adds only missing global `self` directives to a safely parseable `/**` header. |
| `debug` | `false` | Logs the resolved engine/feature list during Nuxt setup; it does not enable camera telemetry. |

For an optional engine, `true` means required: a missing or below-minimum package stops module setup with an actionable install range. `"auto"` silently excludes a missing or below-minimum package. `false` excludes that engine's loader, components, and generated exports. Compatible higher versions are accepted without warnings, then validated only for the API shape used when first loaded.

`features: "auto"` resolves these graphs:

| Feature | Required available graph |
| --- | --- |
| `room` | TresJS preview; WebXR/model-viewer are optional ordered launch engines and inline remains the final branch |
| `immersive-ar` | WebXR or model-viewer |
| `image-tracking` | MindAR or AR.js |
| `face-tracking` | MindAR |
| `marker-tracking` | AR.js |
| `location-ar` | LocAR |

An explicitly listed unavailable feature fails module setup instead of registering a façade that cannot run.

## Choose the correct API layer

| Product need | Use |
| --- | --- |
| Centered product preview, room placement, accessible action/status | `NuxtArRoom` |
| WebXR → model-viewer → custom fallback without prescribed styling | `NuxtArImmersiveAr` |
| Image, face, marker/NFT, or location fallback orchestration | Corresponding `NuxtAr*Tracking`/`NuxtArLocationAr` façade |
| One engine with direct options, events, instances, scenes, or cameras | A transparent raw adapter |
| Custom engine profile and presentation | `NuxtArProvider`, `defineNuxtArProfile()`, `useNuxtArController()` |
| Pointer classification without scene ownership | `NuxtArGestureSurface` or `useNuxtArGestures()` |
| Direct upstream library access without Vue | Client-only `loadModelViewer()`, `loadMindAr("image" \| "face")`, `loadArJs()`, or `loadLocAr()` |

Feature façades own selection and fallback. Raw adapters never pick another engine. See [API.md](./API.md) for the full contract and [EXAMPLES.md](./EXAMPLES.md) for progressive integrations.

## Permissions Policy without weakening the host

With `permissionsPolicy: "merge-self"`, the module inspects the string-valued global `/**` `Permissions-Policy` route header. It adds only an absent directive from this set:

```text
xr-spatial-tracking=(self)
camera=(self)
geolocation=(self)
accelerometer=(self)
gyroscope=(self)
magnetometer=(self)
```

Safety rules:

- An existing directive is preserved exactly, including `=()`, a narrower origin list, or another application-owned restriction.
- Existing directive casing/header-key casing is retained.
- A malformed, duplicate, non-string, or otherwise unsafe-to-parse header is left unchanged.
- The module never replaces the entire route rule or header collection.
- `permissionsPolicy: false` makes the host fully responsible for the policy.
- A more specific Nuxt route rule, CDN, reverse proxy, or embedding parent can still override/block the global policy; inspect the final response header in deployment.

Policy permission is not user permission. A permissive header does not grant camera, location, motion, or XR access; it only allows the browser to consider a user-initiated request.

## Permission and fallback boundaries

Mounting, SSR, preview rendering, `whenReady()`, and capability checks do not request camera, XR, location, orientation, or motion permission. Raw adapters default to `autoStart: false`.

The launch sequence is deliberate:

1. A permission-free check caches `available`, `unavailable`, `unknown`, or `misconfigured` per configured engine.
2. `launch()` selects the first advisory-usable engine in profile order without awaiting a new check.
3. A known-unavailable preferred engine can be skipped, allowing the same click to launch a connected fallback.
4. An asynchronous launch failure, denial, or cancellation is fully torn down and publishes `fallback-ready`.
5. `launchFallback()` requires a fresh user action; the controller never silently opens a second camera runtime or native viewer.

The model-viewer fallback remains registered, loaded, DOM-connected, and ready before its action is enabled so `activateAR()` can run in the browser's transient user-activation window.

## SSR and client chunks

Nuxt setup resolves package metadata and generates registration code, but it does not evaluate browser libraries. Runtime boundaries are:

| Phase | Allowed work |
| --- | --- |
| Server render | Unknown capability snapshot and semantic fallback/status HTML; no browser globals or engine imports. |
| Client mount | Register listeners and lazily import/construct enabled adapters without requesting permission. |
| Capability check | Inspect secure context, policy, API presence, and advisory support only. |
| Explicit launch/start | Acquire the shared lease and request XR/camera/location/orientation as configured. |
| Stop/unmount/route change | End sessions/tracks/watchers/loops and release adapter-owned resources. |

Each optional engine loader uses a separate dynamic client import. Feature façades resolve lazy raw components. The generated barrel omits disabled engines, so a model-viewer-only configuration does not import the module's TresJS, application-Three.js, WebXR, MindAR, AR.js, or LocAR implementation chunks. The standard model-viewer distribution is loaded dynamically with its encapsulated renderer; it is not vendored, checksummed, patched, or forced to use the application's Three.js.

Feature status belongs to the selected engine, not to the first capability probe. For example, iOS may correctly report native WebXR unavailable while the connected model-viewer fallback is ready or presenting Quick Look; Room reports the fallback as available/active instead of leaving a WebXR error in its live status region. Development-only engine badges make this ownership visible and are absent from production output.

Room and the standalone Preview publish loading independently of capability state. Descriptor GLBs are tracked automatically, custom slots may provide a `modelLoading` override, and a scoped loading slot can replace the default spinner. Room includes model-viewer registration/asset preparation in that state before enabling its action. Quick Look or Scene Viewer is an external presentation boundary, so page DOM cannot remain visible after the native viewer takes over.

## Security, privacy, assets, and deployment

### Secure transport and embedding

- Serve production AR over HTTPS. Localhost is the normal development exception.
- Verify the final Permissions Policy after Nuxt, a proxy/CDN, and any embedding iframe policy are combined.
- Treat `isSessionSupported()` and API presence as advisory, not authorization.
- Do not turn on `autoStart` for a route merely to prewarm camera engines.

### CORS and content delivery

- Prefer same-origin GLB, glTF dependencies, textures, USDZ, `.mind`, `.patt`, `.iset`, `.fset`, and `.fset3` assets.
- When assets are cross-origin, configure CORS for the deployed application origin and test redirects, range requests, CDN cache keys, and the final asset URL—not only the origin URL.
- Serve accurate MIME types. Keep glTF-relative buffers/textures together and keep all three NFT descriptor files beside the same public base path.
- Do not compile targets at runtime. Deploy generated outputs and their provenance manifest together.
- Use content hashes/versioned URLs or deliberate cache invalidation when a model or target changes.
- Author explicit USDZ/Reality assets in metres and validate them in Quick Look. See [USDZ_GENERATION.md](./USDZ_GENERATION.md) for the current manual workflow and the proposed reproducible build/check pipeline.

### Ownership and privacy

- Use only models, textures, audio, target images, printed markers, and locations the application is licensed and authorized to process.
- Treat face-camera frames, location, compass direction, device identifiers, and captured media as sensitive. This module does not upload or persist them, but application callbacks and third-party platform viewers can add data flows that require disclosure and consent.
- Avoid placing private target source images under `public/`; publish only the compiled output needed by the browser.
- Give a non-camera fallback for users who deny permission or cannot use spatial interaction.
- Do not log raw camera frames, exact GPS updates, face estimates, or persistent device identifiers through `debug` or analytics.

### Third-party notices

This repository integrates packages under their own licenses and notices. Preserve the dependency lockfile and third-party license/notice obligations when copying the module or distributing a product. model-viewer may hand off assets to Android Scene Viewer or iOS Quick Look; document that platform transition and review the platform's privacy/data behavior. The module does not vendor third-party distributions, so do not copy an upstream browser bundle into the module to bypass package or license review.

### Content Security Policy

Camera engines can use workers, WebAssembly, media/blob URLs, dynamic chunks, or platform viewers depending on their installed version. Start with the application's restrictive CSP, observe exact violations on a physical device, and add the narrowest required source. Do not document or deploy broad `*`, `unsafe-eval`, or unrestricted media policies as an AR shortcut.

## Device acceptance

Desktop builds cannot verify camera tracking, transient activation, physical scale, anchors, sensor availability, compass calibration, GPS drift, native viewer handoff, or interruption cleanup. Run the physical-device and error matrix in [COMPATIBILITY.md](./COMPATIBILITY.md) before claiming support.

Related documentation:

- [API.md](./API.md) — public components, composables, loaders, events, slots, exposes, and ownership.
- [EXAMPLES.md](./EXAMPLES.md) — simple room through fully raw integrations and migration.
- [GESTURES.md](./GESTURES.md) — pointer, placement, XR controller, and accessible alternatives.
- [TARGETS.md](./TARGETS.md) — build-time target provenance.
- [COMPATIBILITY.md](./COMPATIBILITY.md) — versions, engine limits, devices, and failure coverage.
