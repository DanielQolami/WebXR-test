# AR target assets

MindAR image tracking and AR.js pattern/NFT tracking consume precompiled target
data. This repository compiles project-owned source images only through explicit
development commands; none of the compiler packages or scripts are imported by
the Nuxt runtime.

## Install the build-only packages

Use open lower-bound ranges so compatible higher releases remain allowed:

```bash
pnpm add "mind-ar@>=1.2.5"
pnpm add -D "sharp@>=0.35.3" "@webarkit/nft-marker-creator-app@>=0.4.0"
```

The lockfile records the exact versions actually used. Every generated
provenance record also records that resolved version; changing the installed
generator version makes the read-only check fail until the targets are rebuilt.

## Configure sources and outputs

`ar-targets.json` is the source of truth. Keep build inputs outside `public/`
and place browser-served artifacts below `public/ar-targets/`:

```json
{
  "version": 1,
  "targets": {
    "mindArImage": [
      {
        "id": "poster",
        "source": "ar-target-sources/poster.jpg",
        "output": "public/ar-targets/poster/poster.mind"
      }
    ],
    "arJsPattern": [
      {
        "id": "card",
        "source": "ar-target-sources/card.png",
        "output": "public/ar-targets/card/card.patt"
      }
    ],
    "arJsNft": [
      {
        "id": "label",
        "source": "ar-target-sources/label.jpg",
        "outputBase": "public/ar-targets/label/label"
      }
    ]
  },
  "generatedManifest": "public/ar-targets/manifest.json"
}
```

Paths in the manifest must be project-relative and resolve inside the project,
including through symlinks. Target ids are globally unique and use letters,
numbers, dots, underscores, or hyphens. Two targets cannot own the same output,
and an output cannot overwrite any configured source or the provenance
manifest. The provenance path cannot double as a source.

Compiler commands are intentionally not configurable. Each target kind uses the
reviewed project-owned adapter under `scripts/ar-targets/`, which keeps the
generator identity in provenance honest. The default configuration contains no
targets; both commands succeed without creating files in that state.

## Build and check

Build every configured target and replace the complete provenance manifest:

```bash
pnpm ar:targets:build
```

Validate committed/deployed artifacts without changing any file:

```bash
pnpm ar:targets:check
```

`pnpm verify` runs the target check before lint, typecheck, and the production
build. Partial target arguments are deliberately unsupported: whole-manifest
builds prevent a partial run from erasing or silently retaining unrelated
provenance.

The deterministic `public/ar-targets/manifest.json` has no timestamp. For each
target it records:

- the kind and globally unique id;
- the canonical source path and source SHA-256;
- every exact output path and output SHA-256;
- the generator adapter name, package name, and actual resolved package version;
- supporting package names and resolved versions when they can affect generated
  bytes (MindAR records Sharp as its image decoder);
- a configuration SHA-256 covering the audited adapter revision.

The checker fails on a missing source, output, or manifest; changed source or
output bytes; changed output paths; missing, duplicate, or extra provenance;
changed adapter revision; or a changed installed generator/supporting-package
version. It never invokes a compiler, creates a directory, updates a hash, or
repairs an asset.

Each compiler writes into an in-project staging directory beside its output.
Only verified files are atomically moved to their configured paths, and the
manifest is replaced atomically after all targets succeed. Compiler processes
are spawned directly with `shell: false`.

## MindAR `.mind`

MindAR target compilation is preprocessing by design, but the minimum supported
`mind-ar` package does not provide a stable, universal Node CLI. This repository
therefore includes `scripts/ar-targets/compile-mind-target.mjs`. The adapter:

1. decodes the source with Sharp, applies EXIF orientation, converts to sRGB,
   resolves transparent pixels against black like a fresh canvas, and produces
   RGBA bytes;
2. feeds those bytes to MindAR's compiler base and CPU tracking kernels; and
3. atomically writes the resulting `.mind` data into the build's staging
   directory.

`pnpm ar:targets:build` invokes the adapter with Node and `shell: false`; no
native `canvas` binary or browser runtime is needed. For isolated diagnostics,
the same audited adapter can be invoked directly:

```bash
node scripts/ar-targets/compile-mind-target.mjs \
  --source ar-target-sources/poster.jpg \
  --output /tmp/poster.mind
```

Direct invocation intentionally does not update provenance, so use the full
build command for deployable project assets. Provenance names the
`mind-ar-sharp-node-v1` adapter, records the installed `mind-ar` generator
version, and records the installed `sharp` decoder version. There is no external
command/service escape hatch that could make those fields misleading.

The adapter guards every low-level member it calls and exits with an actionable
compatibility error if a higher MindAR release changes that internal shape.
Update and audit the adapter, increment its revision in `shared.mjs`, rebuild all
targets, and verify them after such a change.

See MindAR's official [target compilation guide](https://hiukim.github.io/mind-ar-js-doc/tools/compile/)
and treat its low-level compiler API as volatile.

## AR.js pattern `.patt`

Pattern targets use the built-in `sharp-artoolkit-pattern-v1` adapter. Sharp
applies EXIF orientation, converts the image to sRGB, resamples it to the fixed
16×16 ARToolKit pattern size, and writes all four rotations in BGR plane order.
The generator provenance records the resolved `sharp` version.

The `.patt` describes the marker's inner image; it does not create a printable
bordered marker. Print or display the same uncropped image inside a high-contrast
square border and keep the runtime `patternRatio` consistent with that layout.
The official [AR.js marker guide](https://ar-js-org.github.io/AR.js-Docs/marker-based/)
explains custom pattern markers and the runtime ratio.

## AR.js NFT files

The built-in `webarkit-nft-cli-v1` adapter invokes the installed
`@webarkit/nft-marker-creator-app` package with Node and no shell. NFT sources
must be JPEG or PNG. The upstream tool names files after the input image; the
adapter stages those files and installs them under the configured `outputBase`,
so the source and output base names do not have to match.

One NFT target always owns these three sibling files:

```text
<outputBase>.iset
<outputBase>.fset
<outputBase>.fset3
```

Keep all three together and pass the public base URL without an extension to
AR.js. Generation can be CPU- and memory-intensive and should run in local or CI
build tooling, never in a browser request. See the official [AR.js NFT guide](https://ar-js-org.github.io/AR.js-Docs/image-tracking/)
and the [WebARKit NFT marker creator](https://github.com/webarkit/NFT-Marker-Creator).

## Source quality and delivery

- Prefer detailed, asymmetric, high-contrast images with features across the
  whole frame.
- Avoid repeated patterns, flat regions, glare, blur, and artwork that changes
  after deployment.
- Preserve the printed/displayed aspect ratio and test the expected distance,
  angle, and lighting.
- Serve generated assets over HTTPS with correct CORS and cache headers.
- Use a versioned URL or deployment cache invalidation when output bytes change.
- Record ownership, licensing, and privacy constraints for every source image.

A successful compiler run proves only that artifacts were produced. Tracking
quality, reacquisition, camera denial, and low-end device behavior still require
physical-device testing.
