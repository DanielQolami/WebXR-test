# Nuxt 4 Immersive AR

A reusable local Nuxt module for progressively enhanced browser AR. It combines
native Three.js/WebXR room placement, `<model-viewer>`, MindAR, AR.js, and LocAR
without making any one engine mandatory.

The public API has two layers:

- `NuxtArRoom`, the other `NuxtAr*Tracking` façades, and `NuxtArProvider`
  select the richest advisory-available engine and coordinate explicit
  fallbacks.
- Transparent `NuxtArWebXr`, `NuxtArModelViewer`, `NuxtArMindAr*`,
  `NuxtArArJs*`, and `NuxtArLocAr*` adapters expose each engine independently,
  including raw handles, options, listeners, lifecycle controls, and slots.

The demo page uses `NuxtArRoom`: its TresJS preview is centered from model
bounds, framed from the bounding sphere, and controlled by disableable native
Three.js OrbitControls. Its primary action is **View in your space**.

## Run the demo

Requirements are Node.js `^22.19.0 || ^24.11.0 || >=26.0.0` and pnpm 11.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:2030](http://localhost:2030). For a physical device, use
an HTTPS origin:

```bash
pnpm dev:ar
```

Mounting or checking an experience never requests camera, XR, location,
orientation, or motion permission. A developer- or user-initiated launch owns
that boundary.

## Use the module in another Nuxt 4 project

1. Copy `modules/nuxt-immersive-ar/` into the target project.
2. Register `"./modules/nuxt-immersive-ar/module"` in `nuxt.config.ts`.
3. Install only the engines that project enables, using open lower bounds.

For the complete demo profile:

```bash
pnpm add "nuxt@>=4.0.0" "defu@>=6.1.7" "three@>=0.185.1" \
  "@tresjs/core@>=5.8.3" "@tresjs/nuxt@>=5.6.3" \
  "@google/model-viewer@>=4.3.1" "mind-ar@>=1.2.5" \
  "@ar-js-org/ar.js@>=3.4.8" "locar@>=0.2.3"
```

The module accepts higher versions without warning. Explicitly enabled missing
or below-minimum packages fail setup with an install command; `"auto"` engines
are simply omitted. AR.js loads only the package's official Three.js ESM builds;
its A-Frame application entry is never imported into a client chunk.

```ts
export default defineNuxtConfig({
  modules: ["@tresjs/nuxt", "./modules/nuxt-immersive-ar/module"],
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
  },
});
```

```vue
<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

const model = {
  src: "/models/product.glb",
  alt: "A preview of the product",
  realWorldHeight: 0.42,
} satisfies NuxtArModel;
</script>

<template>
  <NuxtArRoom :model="model" />
</template>
```

A model-viewer-only project installs Nuxt, defu, and model-viewer, can disable
WebXR, and can omit Three.js, TresJS, and every camera engine. Optional-engine
modules are client-only lazy chunks and are not evaluated during SSR.

## Documentation

- [Installation, architecture, engine choice, and deployment](docs/IMMERSIVE_AR.md)
- [Public API and passthrough contracts](docs/API.md)
- [Examples from one component through raw engine access](docs/EXAMPLES.md)
- [Pointer, gesture, XR input, and accessibility guide](docs/GESTURES.md)
- [Image-target generation](docs/TARGETS.md)
- [Real-scale USDZ authoring and future generation workflow](docs/USDZ_GENERATION.md)
- [Compatibility, tested versions, and device matrix](docs/COMPATIBILITY.md)
- [Migration from the removed `ArExperience` API](docs/EXAMPLES.md#12-migrate-from-the-removed-arexperience-api)

## Target artifacts and verification

Target compilation is an explicit build-time operation; no runtime compiler is
bundled.

```bash
pnpm ar:targets:build
pnpm ar:targets:check
pnpm verify
```

`pnpm verify` runs target freshness checking, ESLint, Nuxt type checking, and a
production build. Camera, tracking, sensor, native viewer, and XR behavior still
requires the physical-device matrix in the compatibility guide.

## Model credits

The model assets have licenses separate from the MIT-licensed source code:

- **Matilda** by [nicolekeane](https://sketchfab.com/nicolekeane) —
  [original model](https://sketchfab.com/3d-models/matilda-7ddedfb652bd4ea091bc3de27f98fc02),
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- **Scifi Girl v.01** by [patrix](https://sketchfab.com/patrix) —
  [original model](https://sketchfab.com/3d-models/scifi-girl-v01-96340701c2ed4d37851c7d9109eee9c0),
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

Review those non-commercial, share-alike licenses or replace the assets before
commercial use.

## License

Source code is available under the [MIT License](LICENSE), copyright 2026
Daniel Qolami. Model assets retain their own licenses.
