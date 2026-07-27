# AGENTS.md

## Project identity

This is a browser-based WebXR augmented reality (AR) project.

- TresJS provides Vue-integrated 3D scene rendering.
- Three.js provides the underlying renderer, 3D objects, math utilities, and `WebXRManager`.
- The native WebXR API owns `immersive-ar` sessions and AR capabilities such as hit testing, anchors, and DOM overlays.

## Required skills

For frontend feature work, bug fixes, refactors, reviews, performance, accessibility, SEO/AEO, PWA, internationalization, animation, or 3D work, also load:

```text
$vue-nuxt
```

For SEO/AEO, metadata, robots, sitemap, Schema.org, OG image, link-checking, or i18n SEO work, also load:

```text
$nuxt-seo
```

For immersive AR, WebXR, model-viewer, MindAR, AR.js, LocAR, target generation, or AR gestures, also load:

```text
$nuxt-immersive-ar
```

## Project package profile

- Package manager: pnpm 11.
- Framework: Nuxt 4, Vue 3, and strict TypeScript.
- Rendering: the local `nuxt-immersive-ar` module, `@tresjs/nuxt`, Three.js, native WebXR, model-viewer, MindAR, AR.js Three, and LocAR.
- UI and styling: semantic Vue templates, global design tokens/resets, and SFC CSS Modules. No component or utility-CSS framework is installed.
- State and data: feature-local Vue Composition API state. No Pinia, TanStack Query, API client, or remote server state is present.
- Cross-cutting systems: `@nuxtjs/seo`, Nuxt-native metadata, and route headers. No i18n, PWA, Nuxt Image, analytics, or device-telemetry integration is installed.
- Verification scripts: `pnpm ar:targets:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, and the aggregate `pnpm verify`. No unit/browser test framework is installed.

## graphify

The Graphify skill is available, but this repository does not currently contain
an initialized `graphify-out/graph.json`.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` only when a graph is already initialized. Do not create or commit Graphify output unless the user requests it.

## Architecture guardrails

- Treat live source and executable configuration as more authoritative than documentation.
- Define ownership, SSR/client boundaries, cache invalidation, accessibility, performance, i18n, SEO/AEO, PWA, and failure states before editing.
- Request confirmation before adding dependencies, changing public APIs, weakening module boundaries, duplicating an established system, or accepting significant architecture debt.
- Make the smallest coherent change and avoid unrelated formatting or architecture churn.

## Mandatory code conventions

- Use semicolons and double quotes in handwritten TypeScript/JavaScript.
- Prefer function declarations for named reusable functions.
- Put `else` and `else if` on a new line.
- Wrap every `switch` case in braces.
- Group exports at the end of handwritten modules.
- Use `shallowRef()` for primitive mutable state, large immutable values, and external instances.
- Add JSDoc for exported APIs, contracts, invariants, and complex behavior.
- Write descriptive junior-friendly comments for meaningful variables, functions, composables, and types.
- In Vue SFCs, use `<script setup lang="ts">`, then `<template>`, then optional `<style module>`.
- Never use `<style scoped>`; custom SFC CSS must use CSS Modules.
- Use explicit `v-slot:name`; do not use `#name` shorthand.

## Final report

Report:

1. Changed behavior and architecture.
2. Files created, modified, moved, and deleted.
3. Key ownership, SSR, cache, accessibility, and performance decisions.
4. Exact verification commands and results.
5. Concrete remaining risks or unverified behavior.
