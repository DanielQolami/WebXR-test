# Examples: simple to fully controlled

All permission-bearing adapters default to `autoStart: false`. Keep `start()`, `launch()`, `launchEngine()`, `launchFallback()`, `activateAR()`, GPS startup, and device-orientation permission requests in an explicit user event. A capability check is advisory and must never be awaited inside that privileged event before launch.

Components are auto-registered only when their engine or feature is enabled. Types, components, loaders, and errors can also be imported from `#nuxt-immersive-ar`.

## 1. One-component room placement

`NuxtArRoom` supplies the centered TresJS preview, OrbitControls, status UI, room gestures, and the WebXR → model-viewer → inline chain.

```vue
<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

const model = {
  src: "/models/chair.glb",
  iosSrc: "/models/chair.usdz",
  alt: "A walnut dining chair",
  realWorldHeight: 0.9,
} satisfies NuxtArModel;
</script>

<template>
  <NuxtArRoom :model="model" />
</template>
```

The primary action reads “View in your space.” With automatic checks enabled, it appears only after WebXR or model-viewer is positively available and its required model asset is ready. A known-unavailable WebXR result can launch the already-connected model-viewer fallback from that click. An asynchronous WebXR failure instead enters `fallback-ready`; the developer or user must call `launchFallback()` from a fresh click. On a desktop or another device where all configured immersive engines are unavailable, Room keeps the inline preview interactive, shows mobile browser guidance, and exposes neither a false AR action nor a terminal “Check again” action.

The explicit `iosSrc` supports Quick Look across model-viewer-supported iPhone browsers. Export it at the intended physical scale because Quick Look uses that asset as authored. Safari-only deployments may omit it and let model-viewer generate USDZ from the transformed inline GLB; do not treat that path as equivalent browser coverage. Room deliberately leaves native `ar-scale` at model-viewer's default unless the developer supplies it through `engineBindings`.

## 2. Configure or disable OrbitControls and gestures

Set either API to `false`/disabled independently. Disabling OrbitControls disposes its listeners and control instance; room controls are also disabled while immersive WebXR owns the renderer.

```vue
<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

const model = {
  src: "/models/lamp.glb",
  alt: "A brass table lamp",
  realWorldHeight: 0.62,
  placementOffset: { y: -0.015 },
  startupPreview: {
    screenX: 0.5,
    screenY: 0.7,
    modelAnchor: "bottom",
  },
} satisfies NuxtArModel;

const orbitControls = {
  enableDamping: true,
  dampingFactor: 0.06,
  enablePan: false,
  enableZoom: true,
  minDistance: 0.7,
  maxDistance: 6,
  minPolarAngle: 0.35,
  maxPolarAngle: Math.PI / 2,
  rotateSpeed: 0.65,
  zoomSpeed: 0.8,
};

const gestures = {
  dragThreshold: 12,
  rotationSpeed: 0.8,
  translationSpeed: 0.75,
  minimumScale: 0.5,
  maximumScale: 2.25,
  scaleStep: 0.1,
  twoPointerPan: "translate",
  wheelZoom: true,
  capturePointer: true,
};
</script>

<template>
  <NuxtArRoom
    :model="model"
    :orbit-controls="orbitControls"
    :gestures="gestures"
    :allow-rotation-after-placement="true"
    :allow-scale-after-placement="false"
    :allow-translation-after-placement="false"
  />

  <NuxtArRoom
    :model="model"
    :orbit-controls="false"
    :gestures="{ enabled: false }"
  />
</template>
```

`NuxtArPreview` exposes `recenter()` and `recomputeBounds()` for animated or programmatically changed models. `NuxtArRoom` exposes the same two methods. Their Recenter action is hidden at the bounds-framed home pose, appears after orbit, pan, or dolly input, and disappears after reset or reframing. Listen for `preview-transform-change` or read exposed `isPreviewTransformed` when custom controls need the same state.

Both components display a loading spinner for descriptor GLBs. Replace it without losing state or accessibility metadata:

```vue
<NuxtArRoom :model="model">
  <template v-slot:loading="{ label, phase, progress }">
    <AppModelLoader
      :label="label"
      :phase="phase"
      :progress="progress"
    />
  </template>
</NuxtArRoom>
```

For an asynchronous custom `model` slot, bind `:model-loading="isCustomModelLoading"`. `NuxtArPreview` also accepts `:loading-ui="false"` when an application wants the reactive/exposed state without built-in presentation.

All three post-placement transforms are locked by default. Set `allowRotationAfterPlacement`, `allowScaleAfterPlacement`, or `allowTranslationAfterPlacement` independently when a placed WebXR object should remain editable. Reposition clears the placement transform and gesture classifier, then permits pre-placement adjustment again. The built-in Reset size action appears when WebXR scale differs from the descriptor-authored size, except while placed scale is locked.

### Customize the preview surface

Normal Vue `class` and `style` attributes reach the root of both preview components. Use the stable CSS variables from a CSS Module rather than targeting internal generated class names:

```vue
<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

defineProps<{ model: NuxtArModel }>();
</script>

<template>
  <NuxtArRoom
    :class="$style.customPreview"
    :model="model"
  />
</template>

<style module>
.customPreview {
  --nuxt-ar-preview-background: linear-gradient(145deg, #16243b, #070b12);
  --nuxt-ar-preview-border-color: #75f3c8;
  --nuxt-ar-preview-border-width: 2px;
  --nuxt-ar-preview-border-style: solid;
  --nuxt-ar-preview-border-radius: 0.9rem;
  --nuxt-ar-preview-box-shadow: 0 1.5rem 4rem rgb(0 0 0 / 35%);
  --nuxt-ar-preview-min-height: 32rem;
}
</style>
```

The TresJS canvas is transparent, so solid colors and gradients remain visible. Use the status, actions, model, and loading slots—or `NuxtArImmersiveAr` headlessly—when the complete presentation must be replaced.

### Width, depth, and multi-axis constraints

```ts
import type { NuxtArModel } from "#nuxt-immersive-ar";

const widthDrivenModel = {
  src: "/models/sofa.glb",
  alt: "A three-seat sofa",
  realWorldWidth: 2.1,
} satisfies NuxtArModel;

const fittedModel = {
  src: "/models/storage.glb",
  alt: "A storage cabinet",
  realWorldWidth: 1.2,
  realWorldHeight: 1.8,
  realWorldDepth: 0.55,
} satisfies NuxtArModel;

const tallFloorModel = {
  src: "/models/person.glb",
  alt: "A full-height person",
  realWorldHeight: 1.68,
  startupPreview: {
    screenX: 0.5,
    screenY: 0.7,
    modelAnchor: "bottom",
  },
} satisfies NuxtArModel;
```

The width-only example is exactly 2.1 m wide. Multiple dimensions form a maximum box and preserve aspect ratio, so the model fits every constraint rather than being stretched independently. `placementOffset.y` adjusts the bottom-centre contact pivot; use small values to correct asset geometry, not to replace surface hit testing. The tall model aligns its bottom at 70% of the viewport height only while WebXR searches for a surface. A real hit remains attached to the detected surface and reticle.

## 3. Model-viewer-only Nuxt installation

Copy `modules/nuxt-immersive-ar` into the consuming Nuxt 4 project, then install only Nuxt and model-viewer with open lower bounds:

```bash
pnpm add "nuxt@>=4.0.0" "defu@>=6.1.7" "@google/model-viewer@>=4.3.1"
```

Do not install TresJS, Three.js, MindAR, AR.js, or LocAR for this profile. Disable WebXR explicitly because its native adapter requires Three.js.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["./modules/nuxt-immersive-ar/module"],
  immersiveAr: {
    engines: {
      webxr: false,
      modelViewer: true,
      mindAr: false,
      arJs: false,
      locAr: false,
    },
    features: ["immersive-ar"],
    permissionsPolicy: false,
  },
});
```

Use the raw element when no fallback coordinator is needed:

```vue
<template>
  <NuxtArModelViewer
    src="/models/chair.glb"
    ios-src="/models/chair.usdz"
    alt="A walnut dining chair"
    ar
    camera-controls
    ar-modes="scene-viewer quick-look webxr"
  />
</template>
```

`NuxtArRoom` is intentionally unavailable in this installation because its inline preview requires TresJS. `NuxtArImmersiveAr` remains available for a model-viewer → fallback profile.

## 4. Lossless model-viewer access

`NuxtArModelViewer` renders the real `<model-viewer>` as its only DOM root. It declares no public runtime props or emits, so attributes, property bindings, listeners, classes, styles, ARIA/data attributes, and original events pass through. The default slot is the canonical path for native fixed, dynamic `hotspot-*`, and future slots.

```vue
<script setup lang="ts">
import { onMounted, shallowRef } from "vue";
import type {
  ModelViewerElement,
  NuxtArModelViewerConstructor,
  NuxtArModelViewerEventMap,
} from "#nuxt-immersive-ar";

interface ModelViewerBridgeExpose {
  readonly constructor: NuxtArModelViewerConstructor | null;
  whenReady(): Promise<ModelViewerElement>;
}

const bridge = shallowRef<ModelViewerBridgeExpose | null>(null);
const element = shallowRef<ModelViewerElement | null>(null);

function onCameraChange(event: Event): void {
  const original = event as NuxtArModelViewerEventMap["camera-change"];
  console.info("camera-change", original.detail);
}

function onFutureEvent(event: Event): void {
  console.info("unmodified future event", event);
}

function launchAr(): void {
  // Do not await here: activateAR() must run in the trusted click.
  void element.value?.activateAR();
}

function changeCameraProperty(): void {
  if (!element.value) {
    return;
  }

  // Direct property and method access remains available on the raw element.
  element.value.cameraOrbit = "30deg 70deg 130%";
  element.value.jumpCameraToGoal();

  // Escape hatch for an API added after this module's typed baseline.
  Reflect.set(element.value, "futureUpstreamProperty", { enabled: true });
}

onMounted(async () => {
  element.value = await bridge.value?.whenReady() ?? null;
  console.info("registered constructor", bridge.value?.constructor);
});
</script>

<template>
  <div>
    <NuxtArModelViewer
      ref="bridge"
      :class="$style.viewer"
      src="/models/robot.glb"
      ios-src="/models/robot.usdz"
      alt="An articulated service robot"
      ar
      camera-controls
      autoplay
      exposure="1.1"
      shadow-intensity="1"
      data-product-id="robot-42"
      aria-describedby="viewer-help"
      @camera-change="onCameraChange"
      @future-upstream-event="onFutureEvent"
    >
      <template v-slot:default>
        <button
          slot="ar-button"
          type="button"
        >
          Place robot
        </button>

        <button
          slot="hotspot-tool"
          type="button"
          data-position="0.15m 0.5m 0m"
          data-normal="0m 1m 0m"
        >
          Tool arm
        </button>

        <p slot="poster">
          Loading the interactive robot…
        </p>
      </template>
    </NuxtArModelViewer>

    <p id="viewer-help">
      Drag to orbit and use the placement button to open the platform AR viewer.
    </p>

    <button
      type="button"
      @click="launchAr"
    >
      View in your space
    </button>
    <button
      type="button"
      @click="changeCameraProperty"
    >
      Change camera
    </button>
  </div>
</template>

<style module>
.viewer {
  inline-size: 100%;
  block-size: 32rem;
  --poster-color: #eef4ff;
  --progress-bar-color: #2563eb;
}

.viewer::part(default-ar-button) {
  border-radius: 999px;
  font: inherit;
}
</style>
```

Vue named slots are also mapped to the same native slot name, but default-slot children with `slot="..."` are the future-proof mechanism. Native `.prop` bindings are forwarded too. model-viewer normally owns a renderer separate from TresJS; raw external-renderer registration is an advanced escape hatch, not a way to share a live TresJS `Object3D`.

## 5. Headless immersive coordinator with custom controls

Use `:ui="false"`—a bound Boolean, not the string `ui="false"`—and consume the controller from the default scoped slot. The model-viewer binding is mounted and connected before its action becomes available.

```vue
<script setup lang="ts">
const engineBindings = {
  "model-viewer": {
    src: "/models/chair.glb",
    "ios-src": "/models/chair.usdz",
    alt: "A walnut dining chair",
    ar: true,
    "camera-controls": true,
    "ar-modes": "webxr scene-viewer quick-look",
  },
};
</script>

<template>
  <NuxtArImmersiveAr
    :ui="false"
    :engine-bindings="engineBindings"
  >
    <template
      v-slot:default="{
        controller,
        state,
        capabilities,
        activeEngine,
      }"
    >
      <section aria-labelledby="custom-ar-title">
        <h2 id="custom-ar-title">
          Custom AR controls
        </h2>

        <p
          role="status"
          aria-live="polite"
        >
          {{ state.status }}
          <span v-if="activeEngine">
            — {{ activeEngine }}
          </span>
        </p>

        <button
          v-if="state.status !== 'active' && state.status !== 'fallback-ready'"
          type="button"
          :disabled="['checking', 'launching', 'stopping'].includes(state.status)"
          @click="controller.launch()"
        >
          View in your space
        </button>

        <button
          v-if="state.status === 'fallback-ready'"
          type="button"
          @click="controller.launchFallback()"
        >
          Use {{ state.fallbackEngine }}
        </button>

        <button
          v-if="state.status === 'fallback-ready'"
          type="button"
          @click="controller.retry()"
        >
          Retry {{ state.failedEngine }}
        </button>

        <button
          v-if="state.status === 'active'"
          type="button"
          @click="controller.stop()"
        >
          Stop AR
        </button>

        <details>
          <summary>Capability details</summary>
          <pre>{{ capabilities }}</pre>
        </details>
      </section>
    </template>

    <template v-slot:fallback>
      <p>Show the non-AR product gallery here.</p>
    </template>
  </NuxtArImmersiveAr>
</template>
```

Do not catch a failed preferred launch by immediately calling `launchFallback()` in the same asynchronous chain. Let `fallback-ready` render, then require a fresh user action.

## 6. MindAR image and face tracking in an existing TresJS scene

Raw roots accept explicit `container`, `renderer`, `scene`, and `camera` props. Those objects are borrowed and are never disposed by the adapter. Set `render-loop="tres"` when TresJS owns rendering.

The anchor scoped slot exposes the raw anchor and group; it does not silently reparent arbitrary Tres objects. Explicitly attach a Tres group when the upstream anchor reports `ready`.

```vue
<!-- components/MindArImageBridge.client.vue: mount below a TresCanvas -->
<script setup lang="ts">
import { useTres } from "@tresjs/core";
import type { Group } from "three";
import { shallowRef } from "vue";
import type {
  NuxtArMindArAnchor,
  NuxtArMindArInstance,
} from "#nuxt-immersive-ar";

interface RawControls {
  start(): Promise<void>;
  stop(): Promise<void>;
}

const props = defineProps<{
  container: HTMLElement;
  targetSrc: string;
}>();

const { camera, renderer, scene } = useTres();
const adapter = shallowRef<RawControls | null>(null);
const content = shallowRef<Group | null>(null);

function attachContent(anchor: NuxtArMindArAnchor): void {
  if (content.value) {
    anchor.group?.add?.(content.value);
  }
}

function configureTracker(instance: NuxtArMindArInstance): void {
  // All raw MindAR objects remain available for audited low-level setup.
  console.info("MindAR controller", instance.controller);
}

async function start(): Promise<void> {
  await adapter.value?.start();
}

async function stop(): Promise<void> {
  await adapter.value?.stop();
}

defineExpose({ start, stop });
</script>

<template>
  <NuxtArMindArImage
    ref="adapter"
    :container="props.container"
    :renderer="renderer"
    :scene="scene"
    :camera="camera"
    :image-target-src="props.targetSrc"
    render-loop="tres"
    :configure="configureTracker"
  >
    <NuxtArMindArImageAnchor
      :target-index="0"
      @ready="attachContent"
    >
      <TresGroup ref="content">
        <TresMesh>
          <TresPlaneGeometry :args="[1, 0.6]" />
          <TresMeshBasicMaterial color="#38bdf8" />
        </TresMesh>
      </TresGroup>
    </NuxtArMindArImageAnchor>
  </NuxtArMindArImage>
</template>
```

The page owns the DOM container and the permission button:

```vue
<script setup lang="ts">
import { TresCanvas } from "@tresjs/core";
import { shallowRef } from "vue";

interface BridgeControls {
  start(): Promise<void>;
  stop(): Promise<void>;
}

const viewport = shallowRef<HTMLElement | null>(null);
const bridge = shallowRef<BridgeControls | null>(null);
</script>

<template>
  <div ref="viewport">
    <TresCanvas v-if="viewport">
      <MindArImageBridge
        ref="bridge"
        :container="viewport"
        target-src="/ar-targets/poster/poster.mind"
      />
    </TresCanvas>
  </div>

  <button
    type="button"
    @click="bridge?.start()"
  >
    Start image tracking
  </button>
  <button
    type="button"
    @click="bridge?.stop()"
  >
    Stop image tracking
  </button>
</template>
```

Face tracking uses the same borrowed Tres context. A landmark anchor and MindAR's canonical face mesh are independent children:

```vue
<NuxtArMindArFace
  ref="faceAdapter"
  :container="container"
  :renderer="renderer"
  :scene="scene"
  :camera="camera"
  render-loop="tres"
>
  <NuxtArMindArFaceAnchor
    :landmark-index="1"
    @ready="attachGlassesGroup"
    @target-found="announceFaceFound"
    @target-lost="announceFaceLost"
  >
    <TresGroup ref="glassesGroup">
      <!-- Custom TresJS glasses geometry. -->
    </TresGroup>
  </NuxtArMindArFaceAnchor>

  <NuxtArMindArFaceMesh
    :add-to-scene="true"
    :configure="configureOcclusionMesh"
  />
</NuxtArMindArFace>
```

Call `faceAdapter.start()` from a button. MindAR's low-level Three API is volatile; use `configure`, raw exposes, and the open `options` bag deliberately, then test the exact installed version.

## 7. AR.js pattern and NFT tracking

The module imports the official Three.js ESM builds from `@ar-js-org/ar.js`. A marker child creates a tracking group after the root starts, while `configure` is the explicit place to attach developer-owned Three.js content.

```vue
<script setup lang="ts">
import {
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
} from "three";
import { markRaw, onBeforeUnmount, shallowRef } from "vue";
import type {
  NuxtArArJsMarkerControls,
  NuxtArObject3DLike,
} from "#nuxt-immersive-ar";

interface ArJsControls {
  start(): Promise<void>;
  stop(): Promise<void>;
}

const arJs = shallowRef<ArJsControls | null>(null);
const patternGeometry = new BoxGeometry(1, 1, 1);
const patternMaterial = new MeshBasicMaterial({ color: "#22c55e" });
const patternContent = markRaw(new Mesh(patternGeometry, patternMaterial));
const nftGeometry = new BoxGeometry(0.5, 0.5, 0.5);
const nftMaterial = new MeshBasicMaterial({ color: "#8b5cf6" });
const nftContent = markRaw(new Mesh(nftGeometry, nftMaterial));

function configurePattern(
  _controls: NuxtArArJsMarkerControls,
  group: NuxtArObject3DLike,
): void {
  group.add?.(patternContent);
}

function configureNft(
  _controls: NuxtArArJsMarkerControls,
  group: NuxtArObject3DLike,
): void {
  group.add?.(nftContent);
}

onBeforeUnmount(() => {
  patternGeometry.dispose();
  patternMaterial.dispose();
  nftGeometry.dispose();
  nftMaterial.dispose();
});
</script>

<template>
  <NuxtArArJs ref="arJs">
    <NuxtArArJsMarker
      type="pattern"
      pattern-url="/ar-targets/brand/brand.patt"
      :configure="configurePattern"
      @marker-found="console.info('pattern found')"
    />

    <!-- Pass the public base URL without .iset/.fset/.fset3. -->
    <NuxtArArJsNft
      descriptors-url="/ar-targets/label/label"
      :configure="configureNft"
      @marker-found="console.info('NFT found')"
    />
  </NuxtArArJs>

  <button
    type="button"
    @click="arJs?.start()"
  >
    Start marker tracking
  </button>
  <button
    type="button"
    @click="arJs?.stop()"
  >
    Stop marker tracking
  </button>
</template>
```

For a fallback-driven UI, use `NuxtArMarkerTracking` with `marker-type="pattern"`, `pattern-url`, or `marker-type="nft"` plus `descriptors-url`. Use `NuxtArImageTracking` for the MindAR image → AR.js NFT → non-AR chain.

## 8. LocAR with custom points of interest

`NuxtArLocArPlace` accepts a developer-owned Three.js object and geographic coordinates in longitude, latitude order. LocAR places by GPS and device orientation; it is not SLAM or a precision room anchor.

```vue
<script setup lang="ts">
import {
  ConeGeometry,
  Mesh,
  MeshBasicMaterial,
} from "three";
import { markRaw, onBeforeUnmount, shallowRef } from "vue";

interface LocArControls {
  start(): Promise<void>;
  stop(): Promise<void>;
  fakeGps(
    longitude: number,
    latitude: number,
    elevation?: number,
    accuracy?: number,
  ): Promise<void>;
}

const locAr = shallowRef<LocArControls | null>(null);
const geometry = new ConeGeometry(2, 6, 20);
const museumMaterial = new MeshBasicMaterial({ color: "#f97316" });
const cafeMaterial = new MeshBasicMaterial({ color: "#0ea5e9" });
const museum = markRaw(new Mesh(geometry, museumMaterial));
const cafe = markRaw(new Mesh(geometry, cafeMaterial));
const listeners = {
  gpsupdate(payload: unknown) {
    console.info("exact LocAR gpsupdate payload", payload);
  },
};

onBeforeUnmount(() => {
  geometry.dispose();
  museumMaterial.dispose();
  cafeMaterial.dispose();
});
</script>

<template>
  <NuxtArLocAr
    ref="locAr"
    :listeners="listeners"
    :start-gps-on-start="true"
    :options="{
      gpsOptions: {
        gpsMinDistance: 3,
        gpsMinAccuracy: 30,
      },
    }"
  >
    <NuxtArLocArPlace
      :object="museum"
      :longitude="51.4221"
      :latitude="35.7219"
      :elevation="4"
      :properties="{ id: 'museum', label: 'City museum' }"
    />
    <NuxtArLocArPlace
      :object="cafe"
      :longitude="51.424"
      :latitude="35.7207"
      :properties="{ id: 'cafe', label: 'Cafe' }"
    />
  </NuxtArLocAr>

  <button
    type="button"
    @click="locAr?.start()"
  >
    Start location AR
  </button>
  <button
    type="button"
    @click="locAr?.stop()"
  >
    Stop location AR
  </button>
  <button
    type="button"
    @click="locAr?.fakeGps(51.423, 35.721, 0, 5)"
  >
    Preview a test location
  </button>
</template>
```

Give users the same POIs in an accessible list or map fallback. Always communicate GPS accuracy and never imply centimetre-level placement.

## 9. Manual engine selection and a custom fallback order

Module option keys use `modelViewer`, `mindAr`, `arJs`, and `locAr`; runtime profile IDs use `model-viewer`, `mindar`, `arjs`, and `locar`.

The built-in manual presentation renders one action per advisory-usable engine:

```vue
<template>
  <NuxtArImmersiveAr
    selection-mode="manual"
    :engine-order="['model-viewer', 'webxr', 'fallback']"
    :engine-bindings="{
      'model-viewer': {
        src: '/models/sofa.glb',
        'ios-src': '/models/sofa.usdz',
        alt: 'A blue sofa',
        ar: true,
      },
    }"
    :ui="true"
  >
    <template v-slot:fallback>
      <a href="/products/sofa">Open the product page</a>
    </template>
  </NuxtArImmersiveAr>
</template>
```

That order intentionally prefers model-viewer. Omit `engineOrder` to retain the richer WebXR-first default. In a headless slot, call `controller.launchEngine("webxr")`, `controller.launchEngine("model-viewer")`, or `controller.launchFallback()` directly from distinct buttons. A manual launch does not bypass a missing module configuration.

## 10. Raw namespaces, controllers, and a newly added upstream API

Typed convenience props override the unfiltered `options` bag. Use `configure(instance, context)` before startup, raw exposes after readiness, or a loader to bypass Vue completely. Access untyped additions with `Reflect` until the module's baseline types are updated.

```vue
<script setup lang="ts">
import { onMounted, shallowRef } from "vue";
import {
  loadMindAr,
  NuxtArCompatibilityError,
} from "#nuxt-immersive-ar";
import type {
  NuxtArMindArInstance,
  NuxtArRawAdapterContext,
} from "#nuxt-immersive-ar";

interface MindArExpose {
  readonly controller: unknown;
  readonly upstreamNamespace: unknown;
  whenReady(): Promise<NuxtArMindArInstance>;
  start(): Promise<void>;
}

const adapter = shallowRef<MindArExpose | null>(null);

function configure(
  instance: NuxtArMindArInstance,
  context: NuxtArRawAdapterContext,
): void {
  console.info("complete imported namespace", context.namespace);

  const experimentalMethod = Reflect.get(instance, "setExperimentalMode");

  if (typeof experimentalMethod === "function") {
    Reflect.apply(experimentalMethod, instance, [{ quality: "high" }]);
  }
}

async function inspectRawHandles(): Promise<void> {
  const instance = await adapter.value?.whenReady();
  console.info({
    instance,
    controller: adapter.value?.controller,
    namespace: adapter.value?.upstreamNamespace,
  });
}

onMounted(async () => {
  try {
    const loaded = await loadMindAr("image");
    console.info(loaded.MindARThree, loaded.namespace);
  }
  catch (error) {
    if (error instanceof NuxtArCompatibilityError) {
      console.error(error.engine, error.missingMembers);
    }
  }
});
</script>

<template>
  <NuxtArMindArImage
    ref="adapter"
    image-target-src="/ar-targets/poster/poster.mind"
    :options="{
      maxTrack: 2,
      newlyAddedConstructorOption: true,
    }"
    :configure="configure"
    @ready="inspectRawHandles"
  />

  <button
    type="button"
    @click="adapter?.start()"
  >
    Start MindAR
  </button>
</template>
```

Equivalent client-only bypass helpers are `loadModelViewer()`, `loadMindAr()`, `loadMindArImage()`, `loadMindArFace()`, `loadArJs()`, and `loadLocAr()`. A loader verifies only the constructors or methods the adapter requires and throws `NuxtArCompatibilityError` for an incompatible module shape. It does not validate every upstream feature.

## 11. Generate and deploy image targets

Declare project-owned source images and expected outputs in `ar-targets.json`. NFT output uses a base path because one target consists of three sibling files.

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
        "id": "brand",
        "source": "ar-target-sources/brand.png",
        "output": "public/ar-targets/brand/brand.patt"
      }
    ],
    "arJsNft": [
      {
        "id": "label",
        "source": "ar-target-sources/label.jpg",
        "outputBase": "public/ar-targets/label/label"
      }
    ]
  }
}
```

Use the included audited compiler adapters for MindAR, AR.js pattern, and NFT targets, then run the full build and non-mutating check:

```bash
pnpm ar:targets:build
pnpm ar:targets:check
```

Partial builds are deliberately unsupported because the generated provenance manifest is whole-set state. Deploy the `.mind`, `.patt`, `.iset`, `.fset`, `.fset3`, and `public/ar-targets/manifest.json` files together. Use content-hashed/versioned URLs or invalidate caches whenever an output changes. There is no runtime target compilation. See [TARGETS.md](./TARGETS.md) for compiler and acceptance details.

## 12. Migrate from the removed ArExperience API

There is no compatibility alias. Replace the import/component and convert the two scalar props into the required model descriptor.

```vue
<!-- Before -->
<ArExperience
  model-src="/models/chair.glb"
  :model-height="0.9"
>
  <template v-slot:model="{ preview, targetHeight }">
    <CustomChair
      :preview="preview"
      :target-height="targetHeight"
    />
  </template>
</ArExperience>
```

```vue
<!-- After -->
<script setup lang="ts">
import type { NuxtArModel } from "#nuxt-immersive-ar";

const model = {
  src: "/models/chair.glb",
  iosSrc: "/models/chair.usdz",
  alt: "A walnut dining chair",
  realWorldHeight: 0.9,
} satisfies NuxtArModel;
</script>

<template>
  <NuxtArRoom :model="model">
    <template v-slot:model="{ preview, targetHeight }">
      <CustomChair
        :preview="preview"
        :target-height="targetHeight"
      />
    </template>
  </NuxtArRoom>
</template>
```

| Removed API | Replacement |
| --- | --- |
| `ArExperience` | `NuxtArRoom` |
| `modelSrc` | `model.src` |
| `modelHeight` | `model.realWorldHeight`, `realWorldWidth`, or `realWorldDepth` in metres |
| Implicit/no asset description | Required `model.alt` and optional `model.iosSrc` |
| WebXR-only start | WebXR → model-viewer → inline selection |
| One-pointer placement/rotation | `gestures` plus `NuxtArGestureSurface` |
| Feature-local imports | Auto-registered `NuxtAr*` components or `#nuxt-immersive-ar` |

The custom `model` slot receives `preview`, `descriptor`, `targetHeight`, `targetWidth`, and `targetDepth`. For animated or manually changed model graphs, call the exposed `recomputeBounds()` and `recenter()` methods.
