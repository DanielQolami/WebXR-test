# Public AR models

Put browser-delivered GLB files and optional iOS USDZ files in this directory.
Describe them with a `NuxtArModelDescriptor`:

```vue
<script setup lang="ts">
const product = {
  src: "/models/product.glb",
  iosSrc: "/models/product.usdz",
  alt: "A preview of the product",
  realWorldHeight: 0.42,
};
</script>

<template>
  <NuxtArRoom :model="product" />
</template>
```

`realWorldHeight` is an optional height in metres. The room preview computes the
asset bounds, moves its visual center to the preview origin, frames the camera
from its bounding sphere, and uses a separate bottom-center transform for floor
placement.

Keep production assets within mobile GPU budgets. Prefer compressed textures,
few draw calls and materials, and an explicit bottom-center pivot. Configure
Draco, Meshopt, KTX2, animation, and CORS according to the consuming project.

The included Matilda files are CC-BY-NC-SA-4.0 assets and are not covered by the
source-code MIT license. See the repository README and the adjacent license
metadata before redistributing them.
