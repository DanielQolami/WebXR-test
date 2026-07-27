<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

const matildaModel = {
  src: "/models/matilda/matilda.glb",
  iosSrc: "/models/matilda/Matilda.usdz",
  alt: "A full-height preview of the Matilda character",
  realWorldHeight: 1.68,
  placementOffset: { y: -0.02 },
  startupPreview: {
    screenX: 0.5,
    screenY: 0.7,
    modelAnchor: "bottom",
  },
} satisfies NuxtArModel;

useSeoMeta({
  title: "TresJS WebXR AR placement example",
  description:
    "Learn WebXR hit testing, anchors, and touch manipulation in a Nuxt 4 and TresJS application.",
});
</script>

<template>
  <main :class="$style.pageShell">
    <section :class="$style.hero">
      <p :class="$style.eyebrow">
        Nuxt 4 · TresJS · native WebXR
      </p>

      <h1>Place and rotate a 3D object on a real surface</h1>

      <p>
        Open AR and move the phone until a horizontal surface is detected. In
        WebXR, drag with one finger to rotate before placement, pinch to resize,
        use two fingers to move, then tap to place and lock the transform. Choose
        Reposition before adjusting it again; Quick Look and Scene Viewer provide
        their own native gestures.
      </p>
    </section>

    <!--
      NuxtArRoom provides a bounds-centered TresJS preview before launching the
      richest available room-placement runtime.
    -->
    <NuxtArRoom
      :model="matildaModel"
      :orbit-controls="{
        enableDamping: true,
        dampingFactor: 0.08,
        enablePan: false,
      }"
    />

    <section
      :class="$style.implementationNotes"
      aria-labelledby="notes-title"
    >
      <h2 id="notes-title">
        What this starter deliberately does
      </h2>

      <div :class="$style.notesGrid">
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

<style module>
.pageShell {
  width: min(1180px, calc(100% - 2rem));
  margin: 0 auto;
  padding: clamp(2rem, 5vw, 5.5rem) 0 5rem;
}

.hero {
  width: min(780px, 100%);
  margin-bottom: clamp(2rem, 5vw, 4rem);
}

.eyebrow {
  margin: 0 0 1rem;
  color: #75f3c8;
  font-size: 0.78rem;
  font-weight: 760;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}

.hero h1 {
  max-width: 12ch;
  margin: 0 0 1.25rem;
  font-size: clamp(2.4rem, 7vw, 5.7rem);
  line-height: 0.98;
  letter-spacing: -0.055em;
}

.hero > p:last-child {
  max-width: 62ch;
  margin: 0;
  color: #aab8cb;
  font-size: clamp(1rem, 2vw, 1.2rem);
  line-height: 1.7;
}

.implementationNotes {
  padding: clamp(3.5rem, 8vw, 7rem) 0 0;
}

.implementationNotes h2 {
  margin: 0 0 1.5rem;
  font-size: clamp(1.6rem, 4vw, 2.6rem);
  letter-spacing: -0.035em;
}

.notesGrid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}

.notesGrid article {
  min-height: 13rem;
  padding: 1.35rem;
  border: 1px solid rgb(255 255 255 / 9%);
  border-radius: 1.1rem;
  background: rgb(255 255 255 / 3%);
}

.notesGrid h3 {
  margin: 0 0 0.7rem;
  font-size: 1rem;
}

.notesGrid p {
  margin: 0;
  color: #93a3b8;
  line-height: 1.65;
}

@media (max-width: 760px) {
  .pageShell {
    width: min(100% - 1rem, 1180px);
    padding-top: 1.5rem;
  }

  .notesGrid {
    grid-template-columns: 1fr;
  }

  .notesGrid article {
    min-height: auto;
  }
}
</style>
