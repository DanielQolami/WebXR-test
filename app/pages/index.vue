<script setup lang="ts">
import ArExperience from "~/components/ar/ArExperience.vue";

useSeoMeta({
  title: "TresJS WebXR AR placement example",
  description:
    "Learn WebXR hit testing, anchors, and touch rotation in a Nuxt 4 and TresJS application.",
});
</script>

<template>
  <main class="page-shell">
    <section class="hero-copy">
      <p class="eyebrow">Nuxt 4 · TresJS · native WebXR</p>

      <h1>Place and rotate a 3D object on a real surface</h1>

      <p>
        Open AR, move the phone until a horizontal surface is detected, drag
        left or right to rotate the object, and tap to place it.
      </p>
    </section>

    <!--
      The procedural model makes this repository run without an external asset.
      To use your own file, copy it to public/models/product.glb and pass:

      model-src="/models/product.glb"
    -->
    <ArExperience
      model-src="/models/matilda.glb"
      :model-height="1.68"
    />

    <section class="implementation-notes" aria-labelledby="notes-title">
      <h2 id="notes-title">What this starter deliberately does</h2>

      <div class="notes-grid">
        <article>
          <h3>TresJS owns rendering</h3>
          <p>
            The camera, scene graph, lighting, model groups, and frame callback
            remain inside the TresJS canvas.
          </p>
        </article>

        <article>
          <h3>WebXR owns reality</h3>
          <p>
            Native hit testing finds surfaces. Native anchors are attempted
            after placement and a local-space transform is retained as the
            fallback.
          </p>
        </article>

        <article>
          <h3>DOM Pointer Events own gestures</h3>
          <p>
            A DOM overlay classifies a gesture as either a tap or a drag,
            avoiding duplicate placement caused by click-after-drag behavior.
          </p>
        </article>
      </div>
    </section>
  </main>
</template>
