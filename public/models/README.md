# Models

## Add your own GLB

Copy a GLB here, for example:

```text
public/models/product.glb
```

Then change the page component to:

```vue
<ArExperience
  model-src="/models/product.glb"
  :model-height="0.42"
/>
```

`model-height` is in metres. The included loader scales the asset to that height,
centres it on X/Z, and moves its bottom to local `y = 0` for surface placement.

The minimal loader does not configure Draco, Meshopt, or KTX2 decoders. Add those
only when your production asset pipeline actually emits those formats.

## Included asset credits

The model files have licenses separate from the repository's MIT-licensed source
code:

- `matilda.glb` — **Matilda** by
  [nicolekeane](https://sketchfab.com/nicolekeane),
  [original model](https://sketchfab.com/3d-models/matilda-7ddedfb652bd4ea091bc3de27f98fc02),
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- `scifi_girl_v.01.glb` — **Scifi Girl v.01** by
  [patrix](https://sketchfab.com/patrix),
  [original model](https://sketchfab.com/3d-models/scifi-girl-v01-96340701c2ed4d37851c7d9109eee9c0),
  [CC-BY-NC-SA-4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).

Both licenses require attribution, prohibit commercial use, and apply
share-alike terms. Replace the models or obtain separate permission before
shipping a commercial product.
