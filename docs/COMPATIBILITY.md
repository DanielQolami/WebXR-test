# Compatibility, engine selection, and device acceptance

Package compatibility and device support are different gates. Nuxt setup can verify installed versions, and a client loader can verify required API members, but only a physical-device run can verify permissions, tracking quality, native viewer handoff, sensors, physical scale, interruption, and cleanup.

## Open minimum versions

These are inclusive lower bounds with no maximum pin:

| Integration | Package | Supported range |
| --- | --- | --- |
| Framework | `nuxt` | `>=4.0.0` |
| Module configuration merging | `defu` | `>=6.1.7` |
| Three.js/WebXR | `three` | `>=0.185.1` |
| TresJS core | `@tresjs/core` | `>=5.8.3` |
| TresJS Nuxt | `@tresjs/nuxt` | `>=5.6.3` |
| Scene Viewer / Quick Look | `@google/model-viewer` | `>=4.3.1` |
| Image and face tracking | `mind-ar` | `>=1.2.5` |
| AR.js Three adapter | `@ar-js-org/ar.js` | `>=3.4.8` |
| Location AR | `locar` | `>=0.2.3` |
| Target-image processing only | `sharp` | `>=0.35.3` |
| NFT target compiler only | `@webarkit/nft-marker-creator-app` | `>=0.4.0` |

Install specifications should remain quoted, for example:

```bash
pnpm add "@google/model-viewer@>=4.3.1"
pnpm add "defu@>=6.1.7"
pnpm add "three@>=0.185.1" "@tresjs/core@>=5.8.3" "@tresjs/nuxt@>=5.6.3"
pnpm add "@ar-js-org/ar.js@>=3.4.8"
pnpm add -D "sharp@>=0.35.3" "@webarkit/nft-marker-creator-app@>=0.4.0"
```

The application-level `three` dependency is also required for MindAR, AR.js, and LocAR adapters. Only a model-viewer-only configuration can omit it.

The lockfile, not this table, records the exact version used by a particular application build.

## Last-verified versions

This table is informational. It records the repository lockfile inspected on 2026-07-26 and must never be converted into exact dependency pins.

| Package | Last verified resolution |
| --- | --- |
| `nuxt` | `4.5.0` |
| `defu` | `6.1.7` |
| `three` | `0.185.1` |
| `@tresjs/core` | `5.8.3` |
| `@tresjs/nuxt` | `5.6.3` |
| `@google/model-viewer` | `4.3.1` |
| `mind-ar` | `1.2.5` |
| `@ar-js-org/ar.js` | `3.4.8` |
| `locar` | `0.2.3` |
| `sharp` | `0.35.3` |
| `@webarkit/nft-marker-creator-app` | `0.4.0` |

“Last verified” means the repository resolved and built against that package graph. It does not claim every physical-device scenario below was run in this environment.

## Setup and upgrade behavior

| Configuration | Missing package | Below minimum | Compatible/higher package |
| --- | --- | --- | --- |
| Optional engine `true` | Nuxt setup error with an install command | Nuxt setup error with minimum range | Enabled without a version warning |
| Optional engine `"auto"` | Silently excluded | Silently excluded | Enabled |
| Optional engine `false` | Excluded | Excluded | Excluded even if installed |
| `webxr: true` | Fails if compatible Three.js is absent | Fails | Enabled |
| TresJS preview discovery | `NuxtArPreview`/`room` graph unavailable | Unavailable | Registered; `@tresjs/nuxt` is installed into Nuxt if needed |

Nuxt itself declares module compatibility `>=4.0.0`. An explicitly requested feature fails setup when its dependency graph is unavailable. With `features: "auto"`, only available feature graphs are registered.

Every compatible higher version is accepted at setup without a warning. On first lazy client load, the adapter normalizes expected ESM/CommonJS namespace shapes and checks only constructors or methods it calls. A missing required member throws `NuxtArCompatibilityError` with `code`, `engine`, and `missingMembers`; it never degrades to a warning. New unknown options/methods are still reachable through open bags, `configure`, raw exposes, and loader namespaces.

After any engine upgrade:

1. Run the complete automated verification.
2. Exercise the engine's raw component and feature façade separately.
3. Confirm repeated start/stop/unmount cleanup.
4. Re-run that engine's physical-device rows.
5. Update the API baseline and this informational table only after verification.

## AR.js package and build choice

The module installs `@ar-js-org/ar.js >=3.4.8` and dynamically imports only its official `three.js/build/ar-threex.mjs` and `three.js/build/ar.mjs` files. It never imports the package's A-Frame application entry. Public components and runtime engine IDs remain `NuxtArArJs`, `NuxtArArJsMarker`, `NuxtArArJsNft`, and `arjs`.

AR.js currently declares A-Frame as a dependency even when only the Three.js build is consumed. This repository keeps pnpm's exotic-subdependency protection enabled and resolves A-Frame's Git-specified `three-bmfont-text` helper to an accepted registry release with the scoped open-range workspace override `"aframe>three-bmfont-text": ">=3.0.1"`. The lockfile records the release actually used. Applications enforcing the same pnpm policy need that override; applications that do not block exotic transitive dependencies need no special install setting. Revalidate this override whenever AR.js or A-Frame changes its dependency graph.

## Three.js and model-viewer renderer boundaries

Application-facing TresJS, native WebXR, AR.js, MindAR, and LocAR imports resolve the consuming application's compatible Three.js through the module's Vite `resolve.dedupe` entry. This is required because the AR.js and LocAR package graphs can also contain older transitive Three versions under pnpm. Dedupe governs bare imports in the client build; it does not rewrite a third party's prebundled private implementation. Pass only the documented renderer/scene/camera/anchor handles across an adapter boundary, avoid cross-engine `instanceof` assumptions, and re-run bundle plus physical-device checks after upgrades.

`<model-viewer>` is intentionally different. Its standard installed distribution normally owns a renderer and internal Three.js implementation separate from TresJS. The module does not vendor, checksum, patch, deduplicate, or force that implementation to share the application's Three.js. model-viewer's external-renderer API is an advanced rendering interface, not a promise that its asset is the same live TresJS `Object3D`.

Therefore, the shared Three.js guarantee applies to application-facing bare imports and the Tres/adapter scene boundary, not to prebundled engine internals or model-viewer's encapsulated renderer.

## Engine fit and honest limits

| Need | Preferred engine | Important limits |
| --- | --- | --- |
| Browser surface placement, hit testing, anchors, optional planes/light/depth | Native WebXR | Secure context/policy required; uneven browser/device/module support; permission and session availability can change after a positive check. |
| Android Scene Viewer or iOS Quick Look handoff | `<model-viewer>` | Separate renderer and usually an external/native presentation; `activateAR()` needs transient user activation; cancel/return behavior is platform-owned. |
| Compiled planar image tracking | MindAR image | Requires `.mind` preprocessing; source quality, lighting, angle, and camera performance dominate results. |
| Face anchors/landmarks/mesh | MindAR face | Processes a live face camera; low-level Three/controller APIs are volatile and require privacy review plus real-device performance testing. |
| Pattern/barcode/NFT markers | AR.js Three | Pattern requires a real `.patt`; NFT requires matching `.iset`, `.fset`, `.fset3`; camera calibration and image quality matter. |
| Geographic POIs | LocAR | Uses GPS and device orientation, not room SLAM or spatial anchors; drift, accuracy, compass interference, elevation, and sensor availability limit precision. |
| Non-AR inspection | TresJS inline preview or semantic fallback | Does not prove camera/device AR support; preserve accessible text/actions outside canvas. |

No capability result proves tracking quality. `available` means an advisory API/package requirement passed; the later user permission or launch can still fail.

## Physical-device matrix

Record browser/app version, OS/device, installed module versions, connection/security context, permission state, and observed cleanup for each run. “Required checks” below are acceptance tasks, not claims that this workstation performed them.

| Device/runtime | Required checks | Pass evidence |
| --- | --- | --- |
| Desktop/non-AR browser | Complete TresJS preview load; WebXR absence; model-viewer platform probe; terminal unsupported copy; transient probe failure | Preview remains interactive; capability probing never appears as model loading; no false launch or terminal retry action; status directs visitors to Chrome on supported Android or Safari on supported iPhone |
| Android Chrome native WebXR | WebXR selected ahead of model-viewer; normalized startup screen anchor; hit-test reticle; near-camera rendering; tap/place; fixed-pose and anchor paths; default transform lock and each opt-in transform; optional module absence; exit/re-enter | Session starts from click, the scanning ghost uses its configured screen anchor, a real hit remains surface-attached, the model remains visible when approached outside its mesh, placement locks reject accidental changes, optional absence is nonfatal, tracks/session/anchors end cleanly |
| Android model-viewer / Scene Viewer | Known-unsupported WebXR launches connected fallback from same click; Scene Viewer handoff; cancel/back/return; author-scaled GLB/material/scale | No lost activation, understandable external transition, return leaves page/controller consistent |
| iOS Safari and supported iPhone browsers / Quick Look | Explicit author-scaled `iosSrc`; Safari generated-USDZ path; Quick Look handoff; default and explicit `ar-scale`; asset preparation; cancel/return; status ownership; orientation; safe areas; no WebXR assumption | Native viewer opens from click and displays the model, authored size is correct when claimed, loading is visible before handoff, Room does not retain a WebXR-unavailable status while model-viewer owns launch, page remains usable after return |
| MindAR image | Target acquisition, loss/reacquisition, multiple targets/maxTrack, distance/angle/glare, front/rear switch, interruption | Correct anchor visibility/events, no stale worker/listener/track after repeated cycles |
| MindAR face | Face acquire/loss, landmark anchor, face mesh, mirror/camera switch, low-end frame rate, privacy copy | Stable alignment, raw updates cease on stop, camera track and worker/controller are released |
| AR.js pattern/barcode | Hiro/custom pattern/barcode, calibration URL, size/confidence, loss/reacquisition | Marker events and visibility are correct; source/context/control cleanup is repeatable |
| AR.js NFT | All three descriptor files, base URL, target quality, distance/angle, CDN caching | No descriptor 404/CORS mismatch, stable acquisition, controller/source cleanup works |
| LocAR | GPS permission, orientation permission, compass calibration/interference, poor accuracy, movement threshold, fakeGps vs real GPS | UI reports uncertainty, POIs move plausibly, watchers/orientation/camera stop cleanly |
| Mouse/touch/pen and keyboard | Tap/drag threshold, pointer capture/loss, pinch, two-pointer pan, wheel, OrbitControls arbitration, conditional preview Recenter, placed-transform policies, Place/Reposition/Reset buttons | No duplicate gesture owner, no trapped page scroll, Recenter follows the saved home pose, locks apply equally to every input path, focus and alternatives remain operable |

Test portrait and landscape, reduced motion, browser zoom/text scaling, high-DPR and low-end hardware where relevant.

## Environment and failure matrix

| Scenario | Expected module behavior | Application acceptance |
| --- | --- | --- |
| Server render | No browser engine/global evaluation; capabilities unknown | Useful semantic status/fallback HTML; no hydration mismatch |
| All configured immersive engines unavailable | Inline preview remains available; no model-loading state, AR launch, or terminal retry is exposed | Show the supported Android Chrome/iPhone Safari guidance without a permission prompt |
| model-viewer capability selection pending | Capability remains unknown and the Room reports support checking | Do not set `aria-busy` or show “Preparing AR model…” until an AR mode is positively selected |
| model-viewer AR mode selected, asset pending | Capability remains advisory-unknown until the connected asset is ready | Show model preparation progress, then enable the action without losing transient user activation |
| Transient capability probe failure | Engine remains unknown with `probe-error` and an explicit retry path | “Check again” performs a fresh permission-free probe |
| Insecure HTTP context | Capability unavailable with `insecure-context` | Explain HTTPS; do not show a permission loop |
| `xr-spatial-tracking=()` | WebXR unavailable | Preserve restriction; offer configured fallback |
| `camera=()` or iframe camera block | Camera engines unavailable/launch denied | No silent second engine; accessible non-camera fallback |
| `geolocation=()` | LocAR unavailable | Show the same POIs in list/map form |
| Missing accelerometer/gyroscope/magnetometer or denied orientation | Location orientation cannot initialize fully | Report actionable sensor state; retain map/list |
| Malformed application Permissions Policy | Module leaves header unchanged | Host fixes policy intentionally; module never weakens it |
| Camera/XR/location permission denial | Failed runtime tears down and enters error/fallback-ready as appropriate | Fresh action required for fallback; denial is not repeatedly prompted |
| User cancels native viewer | No automatic relaunch | Restore page focus/status when the platform returns control |
| Preferred async launch failure | Failed resources stop before `fallback-ready` | Render explicit fallback/retry buttons |
| Second managed runtime starts | `NuxtArResourceBusyError` before prompt | Stop the active engine or tell the user which experience owns it |
| Engine package has incompatible shape | `NuxtArCompatibilityError` | Log/report engine and missing members; do not continue with partial state |
| Model/target CORS, MIME, redirect, or 404 failure | Adapter/model event reports error | Show fallback/retry; inspect final asset URL and all dependent files |
| NFT one-of-three file missing/stale | Tracking cannot initialize/acquire | `pnpm ar:targets:check` fails before deployment; fix artifact set/cache |
| Poor GPS accuracy or compass interference | LocAR may update imprecisely | Display accuracy/limitations; never imply precision anchoring |
| Page hidden/suspended then visible | Capability cache invalidates/rechecks; runtime/browser may interrupt media | Reconcile state, avoid duplicate loop/listener/session |
| Camera interruption (call, another app/tab, device removal) | Engine error/stop path releases owned work | Offer deliberate retry; verify no dead camera lease |
| Route change/unmount during start | Late work is ignored/cleaned and adapter disposes | No tracks, workers, anchors, observers, or loops remain |
| Repeated start/stop/restart | Stop remains idempotent and reusable; explicit restart reconstructs constructor state | No duplicated listeners/DOM/canvas/RAF or escalating memory use |
| WebGL context loss/runtime failure | 3D path may become unavailable | Preserve accessible non-canvas product/target/location content |
| Reduced motion | No automatic orbit/turntable motion | Direct input and essential status remain immediate and operable |

## Automated verification

Run the repository gates after module, dependency, API, or target changes:

```bash
pnpm ar:targets:check
pnpm lint
pnpm typecheck
pnpm build
pnpm verify
```

For engine registration changes, also build a copied model-viewer-only fixture and inspect its production chunks for absence of TresJS, application Three.js, WebXR, MindAR, AR.js, and LocAR implementation code.

These commands do not replace the physical-device matrix.

## Official behavior baselines

- [WebXR Device API](https://immersive-web.github.io/webxr/)
- [model-viewer API](https://modelviewer.dev/docs/index.html)
- [MindAR documentation](https://hiukim.github.io/mind-ar-js-doc/)
- [AR.js documentation](https://ar-js-org.github.io/AR.js-Docs/)
- [LocAR API](https://ar-js-org.github.io/locar.js/api/)
- [Vue custom-element interoperability](https://vuejs.org/guide/extras/web-components.html)

When documentation and the installed runtime disagree, treat live source and installed upstream types as authoritative, then update this module's adapter/API documentation together.
