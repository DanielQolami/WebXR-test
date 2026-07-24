# Models

Copy your GLB here, for example:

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
