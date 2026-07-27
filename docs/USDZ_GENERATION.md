# Real-scale USDZ authoring and generation

`NuxtArModel` dimensions can normalize a GLB inside TresJS, WebXR, and the
inline model-viewer renderer. They cannot rewrite an explicit `iosSrc` after
Quick Look takes ownership. A supplied USDZ is therefore a separately authored
deployment asset whose units, pivot, materials, and animation must be correct
before it reaches the browser.

The current Matilda example supplies `Matilda.usdz` so Quick Look works in
model-viewer-supported iPhone browsers that require an explicit iOS source. Its
authored physical scale has not been certified as 1.68 m. The GLB remains 1.68 m
in TresJS and WebXR; do not use the current USDZ as a physical-scale reference.

## Author a verified USDZ in Blender

1. Work in metres. Set the scene unit system to Metric with unit scale `1.0`.
2. Measure the final evaluated mesh, including armatures and modifiers. For a
   1.68 m character, the final bounds from the lowest visible point to the top
   must be 1.68 m.
3. Apply object scale and rotation before export. Keep mesh and armature
   transforms internally consistent; unapplied parent scale is a common source
   of Quick Look size errors.
4. Put the placement origin at the bottom centre of the visible model. If the
   exporter needs a wrapper/root transform, keep that transform explicit and
   uniform rather than baking different scale values into child nodes.
5. Validate textures, color space, alpha, normals, animation clips, and material
   fallbacks in an Apple-compatible USD/USDZ preview. WebGL material output is
   not evidence that Quick Look will render identically.
6. Export USDZ using a current exporter whose version is recorded with the
   asset. Preserve metres-per-unit metadata and avoid a second unit conversion
   in the export preset.
7. Inspect the exported package, then test placement beside a measured physical
   reference on at least one supported iPhone. Test Safari and every other
   iPhone browser claimed by the application.

Once the file is physically verified, developers may prevent native pinch
resizing when the product requires a fixed scale:

```vue
<NuxtArRoom
  :model="model"
  :engine-bindings="{
    'model-viewer': {
      arScale: 'fixed',
    },
  }"
/>
```

Do not set fixed scale to compensate for a wrongly authored file. It removes a
user escape hatch without correcting the asset units. Room intentionally leaves
model-viewer's default `ar-scale` behavior unchanged unless this binding is
explicit.

## Proposed reproducible generator

This repository does not yet add a USDZ build dependency or rewrite existing
assets. When a maintained generator is selected, implement it as build-time
tooling with the same provenance principles used by image targets:

- Add a project-owned `ar-models.json` input manifest. Each entry should name
  the source GLB/USD scene, output USDZ, expected dimensions in metres, expected
  bottom-centre pivot, generator, and exporter options.
- Install the chosen generator as a direct development dependency using an open
  lower-bound range. Record the actual resolved package and exporter versions
  in the generated manifest; do not encode them as required exact pins.
- Provide `pnpm ar:models:build` and a non-mutating
  `pnpm ar:models:check`. The checker must hash source models, external buffers,
  textures, the input manifest, and relevant generator configuration.
- Generate into a temporary directory, validate the USD/USDZ structure and
  measured bounds, then replace only the declared output atomically. A failed
  conversion must leave the last known-good deployed asset intact.
- Record source hashes, output hashes, generator name/version, effective
  metres-per-unit, measured bounds, pivot, material/animation warnings, and
  output path. Never infer success only from a zero exit code.
- Keep conversion out of runtime and server rendering. Nuxt should serve only
  the checked artifact with an accurate model/USDZ MIME type, deliberate cache
  invalidation, same-origin delivery where possible, and verified CORS/range
  behavior where cross-origin delivery is unavoidable.
- Add the non-mutating check to `pnpm verify`; do not make verification silently
  regenerate or modify assets.

Some generators create a USD stage whose default prim wraps the imported model.
If a normalization transform is necessary, prefer one explicit uniform wrapper
scale and a bottom-centre translation, then verify the package's default prim,
axis orientation, metres-per-unit, animation paths, skeleton bindings, texture
paths, and ZIP alignment. Repacking USDZ as an ordinary ZIP or renaming an
archive is not a valid compiler pipeline.

## Acceptance matrix

An automated structural check cannot prove physical placement. Before replacing
the Matilda USDZ or claiming exact native-viewer size, record:

- expected versus exported bounds and metres-per-unit;
- Safari Quick Look launch, visible model, placement, fixed/auto scaling, and
  cancel/return behavior;
- a supported non-Safari iPhone browser using the explicit `iosSrc`;
- portrait/landscape behavior, safe areas, low-memory interruption, and a cold
  uncached asset load;
- comparison against a measured physical object at the intended height/width;
- model-viewer `load`, `progress`, `error`, and `ar-status` behavior around the
  native handoff.

Keep the previous asset recoverable until this matrix passes. A desktop build,
model-viewer's inline preview, or a successfully opened Quick Look window is not
enough to certify real-world scale.
