import { readFile } from "node:fs/promises";
import { dirname, join, parse } from "node:path";
import { pathToFileURL } from "node:url";
import { defu } from "defu";
import {
  addComponent,
  addImports,
  addTemplate,
  addTypeTemplate,
  createResolver,
  defineNuxtModule,
  directoryToURL,
  hasNuxtModule,
  installModule,
  logger,
  tryResolveModule,
} from "nuxt/kit";
import type {
  NuxtArEngineToggle,
  NuxtArFeatureId,
  NuxtArResolvedEngine,
  NuxtImmersiveArModuleOptions,
  NuxtImmersiveArPublicRuntimeConfig,
} from "./runtime/types";

/** Associates each optional runtime with its unbounded minimum dependency. */
const enginePackages = {
  modelViewer: {
    packageName: "@google/model-viewer",
    minimumVersion: "4.3.1",
  },
  mindAr: {
    packageName: "mind-ar",
    minimumVersion: "1.2.5",
  },
  arJs: {
    packageName: "@ar-js-org/ar.js",
    minimumVersion: "3.4.8",
  },
  locAr: {
    packageName: "locar",
    minimumVersion: "0.2.3",
  },
} as const;

/** Dependencies needed only by the TresJS preview and native Three.js WebXR. */
const renderingPackages = {
  three: {
    packageName: "three",
    minimumVersion: "0.185.1",
  },
  tresCore: {
    packageName: "@tresjs/core",
    minimumVersion: "5.8.3",
  },
  tresNuxt: {
    packageName: "@tresjs/nuxt",
    minimumVersion: "5.6.3",
  },
} as const;

/** Directives used only when an application has not already declared a policy. */
const requiredPolicyFeatures = [
  "xr-spatial-tracking",
  "camera",
  "geolocation",
  "accelerometer",
  "gyroscope",
  "magnetometer",
] as const;

/** Metadata read from the closest package root surrounding a resolved entry. */
interface InstalledPackage {
  name: string;
  version: string;
  rootDir: string;
  entryPath: string;
}

/** Parsed stable or prerelease semantic version used for lower-bound checks. */
interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

/** Describes a Nuxt auto-imported component without coupling to schema internals. */
interface RuntimeComponentDefinition {
  name: string;
  path: string;
}

/** Provides one typed source of truth for Nuxt and explicit option normalization. */
const defaultModuleOptions = {
  engines: {
    webxr: true,
    modelViewer: "auto",
    mindAr: "auto",
    arJs: "auto",
    locAr: "auto",
  },
  features: "auto",
  permissionsPolicy: "merge-self",
  debug: false,
} satisfies NuxtImmersiveArModuleOptions;

/** Narrows parsed JSON to an object before reading package metadata. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Parses numeric semantic versions while accepting package-manager prefixes. */
function parseVersion(version: string): ParsedVersion | null {
  const match = version.trim().match(
    /^[=v\s]*(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/,
  );

  if (!match?.[1] || !match[2] || !match[3]) {
    return null;
  }

  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

/** Compares one installed version with an inclusive minimum and no upper bound. */
function isAtLeastVersion(installed: string, minimum: string): boolean {
  const installedVersion = parseVersion(installed);
  const minimumVersion = parseVersion(minimum);

  if (!installedVersion || !minimumVersion) {
    return false;
  }

  const installedParts = [
    installedVersion.major,
    installedVersion.minor,
    installedVersion.patch,
  ];
  const minimumParts = [
    minimumVersion.major,
    minimumVersion.minor,
    minimumVersion.patch,
  ];

  for (let index = 0; index < installedParts.length; index += 1) {
    const installedPart = installedParts[index] ?? 0;
    const minimumPart = minimumParts[index] ?? 0;

    if (installedPart > minimumPart) {
      return true;
    }

    if (installedPart < minimumPart) {
      return false;
    }
  }

  return minimumVersion.prerelease !== null || installedVersion.prerelease === null;
}

/** Reads a candidate package.json and verifies it belongs to the requested package. */
async function readPackageAt(
  directory: string,
  packageName: string,
  entryPath: string,
): Promise<InstalledPackage | null> {
  try {
    const packageJson = JSON.parse(
      await readFile(join(directory, "package.json"), "utf8"),
    ) as unknown;

    if (!isRecord(packageJson)) {
      return null;
    }

    if (packageJson.name !== packageName || typeof packageJson.version !== "string") {
      return null;
    }

    return {
      name: packageName,
      version: packageJson.version,
      rootDir: directory,
      entryPath,
    };
  }
  catch {
    return null;
  }
}

/** Walks upward from a resolved entry to find its own package metadata. */
async function findPackageRoot(
  packageName: string,
  entryPath: string,
): Promise<InstalledPackage | null> {
  let directory = dirname(entryPath);
  const fileSystemRoot = parse(directory).root;

  while (directory !== fileSystemRoot) {
    const installedPackage = await readPackageAt(
      directory,
      packageName,
      entryPath,
    );

    if (installedPackage) {
      return installedPackage;
    }

    directory = dirname(directory);
  }

  return null;
}

/** Resolves package metadata from the application and optional dependency roots. */
async function findInstalledPackage(
  packageName: string,
  resolutionRoots: URL[],
): Promise<InstalledPackage | null> {
  for (const resolutionRoot of resolutionRoots) {
    const packageJsonPath = await tryResolveModule(
      `${packageName}/package.json`,
      resolutionRoot,
    );
    const entryPath = packageJsonPath ??
      await tryResolveModule(packageName, resolutionRoot);

    if (!entryPath) {
      continue;
    }

    const installedPackage = await findPackageRoot(packageName, entryPath);

    if (installedPackage) {
      return installedPackage;
    }
  }

  return null;
}

/** Resolves one optional engine according to explicit versus auto semantics. */
async function resolveOptionalEngine(
  request: NuxtArEngineToggle,
  packageName: string,
  minimumVersion: string,
  resolutionRoots: URL[],
): Promise<NuxtArResolvedEngine> {
  if (request === false) {
    return {
      enabled: false,
      request,
      packageName,
      minimumVersion,
      installedVersion: null,
    };
  }

  const installedPackage = await findInstalledPackage(
    packageName,
    resolutionRoots,
  );
  const compatible = installedPackage ?
      isAtLeastVersion(installedPackage.version, minimumVersion) :
    false;

  if (request === true && !installedPackage) {
    throw new Error(
      `[nuxt-immersive-ar] ${packageName} is enabled but not installed. Install "${packageName}@>=${minimumVersion}".`,
    );
  }

  if (request === true && installedPackage && !compatible) {
    throw new Error(
      `[nuxt-immersive-ar] ${packageName} ${installedPackage.version} is below the supported minimum. Install "${packageName}@>=${minimumVersion}".`,
    );
  }

  return {
    enabled: compatible,
    request,
    packageName,
    minimumVersion,
    installedVersion: installedPackage?.version ?? null,
  };
}

/**
 * Applies the shared application-Three.js dependency used by camera engines.
 * Auto-discovered engines disappear when it is absent; explicitly enabled
 * engines fail during module setup instead of reaching a later bundler error.
 */
function requireApplicationThree(
  engineLabel: string,
  engine: NuxtArResolvedEngine,
  installedThree: InstalledPackage | null,
): NuxtArResolvedEngine {
  if (!engine.enabled) {
    return engine;
  }

  const compatible = Boolean(
    installedThree &&
    isAtLeastVersion(
      installedThree.version,
      renderingPackages.three.minimumVersion,
    ),
  );

  if (compatible) {
    return engine;
  }

  if (engine.request === true) {
    throw new Error(
      `[nuxt-immersive-ar] ${engineLabel} requires an application dependency on "three@>=${renderingPackages.three.minimumVersion}". Install it or disable the engine.`,
    );
  }

  return {
    ...engine,
    enabled: false,
  };
}

/** Returns whether a requested feature has its complete runtime dependency graph. */
function isFeatureAvailable(
  feature: NuxtArFeatureId,
  config: NuxtImmersiveArPublicRuntimeConfig,
  hasTresPreview: boolean,
): boolean {
  switch (feature) {
    case "room": {
      return hasTresPreview;
    }
    case "immersive-ar": {
      return config.engines.webxr.enabled || config.engines.modelViewer.enabled;
    }
    case "image-tracking": {
      return config.engines.mindAr.enabled || config.engines.arJs.enabled;
    }
    case "face-tracking": {
      return config.engines.mindAr.enabled;
    }
    case "marker-tracking": {
      return config.engines.arJs.enabled;
    }
    case "location-ar": {
      return config.engines.locAr.enabled;
    }
  }
}

/** Gives an explicit feature request a copy-pasteable dependency/configuration remedy. */
function featureRequirementMessage(feature: NuxtArFeatureId): string {
  switch (feature) {
    case "room": {
      return `install "three@>=${renderingPackages.three.minimumVersion}", "@tresjs/core@>=${renderingPackages.tresCore.minimumVersion}", and "@tresjs/nuxt@>=${renderingPackages.tresNuxt.minimumVersion}"`;
    }
    case "immersive-ar": {
      return `enable WebXR with "three@>=${renderingPackages.three.minimumVersion}" or enable model-viewer with "${enginePackages.modelViewer.packageName}@>=${enginePackages.modelViewer.minimumVersion}"`;
    }
    case "image-tracking": {
      return `enable "${enginePackages.mindAr.packageName}@>=${enginePackages.mindAr.minimumVersion}" or "${enginePackages.arJs.packageName}@>=${enginePackages.arJs.minimumVersion}"`;
    }
    case "face-tracking": {
      return `enable "${enginePackages.mindAr.packageName}@>=${enginePackages.mindAr.minimumVersion}"`;
    }
    case "marker-tracking": {
      return `enable "${enginePackages.arJs.packageName}@>=${enginePackages.arJs.minimumVersion}"`;
    }
    case "location-ar": {
      return `enable "${enginePackages.locAr.packageName}@>=${enginePackages.locAr.minimumVersion}"`;
    }
  }
}

/** Resolves auto features or validates every explicitly requested facade. */
function resolveFeatures(
  requestedFeatures: "auto" | NuxtArFeatureId[],
  config: NuxtImmersiveArPublicRuntimeConfig,
  hasTresPreview: boolean,
): NuxtArFeatureId[] {
  const allFeatures: NuxtArFeatureId[] = [
    "room",
    "immersive-ar",
    "image-tracking",
    "face-tracking",
    "marker-tracking",
    "location-ar",
  ];

  if (requestedFeatures === "auto") {
    return allFeatures.filter(feature =>
      isFeatureAvailable(feature, config, hasTresPreview),
    );
  }

  const uniqueFeatures = [...new Set(requestedFeatures)];

  for (const feature of uniqueFeatures) {
    if (!isFeatureAvailable(feature, config, hasTresPreview)) {
      throw new Error(
        `[nuxt-immersive-ar] The explicitly enabled "${feature}" feature is unavailable; ${featureRequirementMessage(feature)}, or remove the feature from the explicit list.`,
      );
    }
  }

  return uniqueFeatures;
}

/** Parses a Permissions-Policy header only when it is safe to append directives. */
function parsePolicyDirectives(header: string): Set<string> | null {
  const directives = new Set<string>();

  for (const segment of header.split(",")) {
    const match = segment.trim().match(
      /^([a-z][a-z0-9-]*)\s*=\s*\([^)]*\)\s*$/i,
    );

    if (!match?.[1] || directives.has(match[1].toLowerCase())) {
      return null;
    }

    directives.add(match[1].toLowerCase());
  }

  return directives;
}

/** Adds only absent self directives and preserves restrictive or malformed values. */
function mergePermissionsPolicy(header: string | undefined): string {
  if (header === undefined) {
    return requiredPolicyFeatures
      .map(feature => `${feature}=(self)`)
      .join(", ");
  }

  const directives = parsePolicyDirectives(header);

  if (!directives) {
    return header;
  }

  const additions = requiredPolicyFeatures
    .filter(feature => !directives.has(feature))
    .map(feature => `${feature}=(self)`);

  return additions.length > 0 ? `${header}, ${additions.join(", ")}` : header;
}

/** Registers one runtime component using its exact public NuxtAr name. */
function registerComponent(
  resolver: ReturnType<typeof createResolver>,
  definition: RuntimeComponentDefinition,
): void {
  addComponent({
    name: definition.name,
    filePath: resolver.resolve(definition.path),
  });
}

/** Generates public exports without importing disabled optional engine loaders. */
function createRuntimeBarrel(
  resolver: ReturnType<typeof createResolver>,
  config: NuxtImmersiveArPublicRuntimeConfig,
  hasTresPreview: boolean,
): string {
  const lines = [
    `export * from ${JSON.stringify(resolver.resolve("./runtime/types/index"))};`,
    `export * from ${JSON.stringify(resolver.resolve("./runtime/core/index"))};`,
    `export * from ${JSON.stringify(resolver.resolve("./runtime/components/raw/adapterContracts"))};`,
    `export { NuxtArCompatibilityError } from ${JSON.stringify(resolver.resolve("./runtime/loaders/compatibility"))};`,
    `export type { NuxtArConstructor, NuxtArModuleNamespace } from ${JSON.stringify(resolver.resolve("./runtime/loaders/compatibility"))};`,
    `export { defineNuxtArProfile } from ${JSON.stringify(resolver.resolve("./runtime/composables/defineNuxtArProfile"))};`,
    `export { useNuxtArCapabilities } from ${JSON.stringify(resolver.resolve("./runtime/composables/useNuxtArCapabilities"))};`,
    `export { useNuxtArController } from ${JSON.stringify(resolver.resolve("./runtime/composables/useNuxtArController"))};`,
    `export { useNuxtArGestures } from ${JSON.stringify(resolver.resolve("./runtime/composables/useNuxtArGestures"))};`,
    `export type { NuxtArGestureControls, NuxtArGestureHandlers, NuxtArPointerGestureOptions, NuxtArGesturePhase } from ${JSON.stringify(resolver.resolve("./runtime/composables/useNuxtArGestures"))};`,
    `export { default as NuxtArProvider } from ${JSON.stringify(resolver.resolve("./runtime/components/NuxtArProvider.vue"))};`,
    `export { default as NuxtArGestureSurface } from ${JSON.stringify(resolver.resolve("./runtime/components/NuxtArGestureSurface.vue"))};`,
  ];

  if (hasTresPreview) {
    lines.push(
      `export { default as NuxtArPreview } from ${JSON.stringify(resolver.resolve("./runtime/components/NuxtArPreview.vue"))};`,
    );
  }

  if (config.engines.webxr.enabled) {
    lines.push(
      `export * from ${JSON.stringify(resolver.resolve("./runtime/components/raw/webXrContracts"))};`,
      `export { default as NuxtArWebXr } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArWebXr.vue"))};`,
    );
  }

  if (config.engines.modelViewer.enabled) {
    lines.push(
      `export * from ${JSON.stringify(resolver.resolve("./runtime/loaders/modelViewer"))};`,
      `export { default as NuxtArModelViewer } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArModelViewer.vue"))};`,
    );
  }

  if (config.engines.mindAr.enabled) {
    lines.push(
      `export * from ${JSON.stringify(resolver.resolve("./runtime/loaders/mindAr"))};`,
      `export { default as NuxtArMindArImage } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArMindArImage.vue"))};`,
      `export { default as NuxtArMindArImageAnchor } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArMindArImageAnchor.vue"))};`,
      `export { default as NuxtArMindArFace } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArMindArFace.vue"))};`,
      `export { default as NuxtArMindArFaceAnchor } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArMindArFaceAnchor.vue"))};`,
      `export { default as NuxtArMindArFaceMesh } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArMindArFaceMesh.vue"))};`,
    );
  }

  if (config.engines.arJs.enabled) {
    lines.push(
      `export * from ${JSON.stringify(resolver.resolve("./runtime/loaders/arJs"))};`,
      `export { default as NuxtArArJs } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArArJs.vue"))};`,
      `export { default as NuxtArArJsMarker } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArArJsMarker.vue"))};`,
      `export { default as NuxtArArJsNft } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArArJsNft.vue"))};`,
    );
  }

  if (config.engines.locAr.enabled) {
    lines.push(
      `export * from ${JSON.stringify(resolver.resolve("./runtime/loaders/locAr"))};`,
      `export { default as NuxtArLocAr } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArLocAr.vue"))};`,
      `export { default as NuxtArLocArPlace } from ${JSON.stringify(resolver.resolve("./runtime/components/raw/NuxtArLocArPlace.vue"))};`,
    );
  }

  const featureComponents: Record<NuxtArFeatureId, string> = {
    "room": "NuxtArRoom",
    "immersive-ar": "NuxtArImmersiveAr",
    "image-tracking": "NuxtArImageTracking",
    "face-tracking": "NuxtArFaceTracking",
    "marker-tracking": "NuxtArMarkerTracking",
    "location-ar": "NuxtArLocationAr",
  };

  for (const feature of config.features) {
    const componentName = featureComponents[feature];
    lines.push(
      `export { default as ${componentName} } from ${JSON.stringify(resolver.resolve(`./runtime/components/features/${componentName}.vue`))};`,
    );
  }

  return `${lines.join("\n")}\n`;
}

/** The reusable local Nuxt 4 module and its build-time integration boundaries. */
const nuxtImmersiveArModule = defineNuxtModule<NuxtImmersiveArModuleOptions>({
  meta: {
    name: "nuxt-immersive-ar",
    configKey: "immersiveAr",
    compatibility: {
      nuxt: ">=4.0.0",
    },
  },
  defaults: defaultModuleOptions,
  async setup(options, nuxt) {
    const resolvedOptions = defu(options, defaultModuleOptions);
    const resolver = createResolver(import.meta.url);
    const applicationRoot = directoryToURL(nuxt.options.rootDir);
    const resolutionRoots = [applicationRoot];
    const tresNuxtPackage = await findInstalledPackage(
      renderingPackages.tresNuxt.packageName,
      resolutionRoots,
    );

    if (tresNuxtPackage) {
      resolutionRoots.push(pathToFileURL(tresNuxtPackage.entryPath));
    }

    const [modelViewer, mindAr, arJs, locAr, three, tresCore] = await Promise.all([
      resolveOptionalEngine(
        resolvedOptions.engines.modelViewer,
        enginePackages.modelViewer.packageName,
        enginePackages.modelViewer.minimumVersion,
        resolutionRoots,
      ),
      resolveOptionalEngine(
        resolvedOptions.engines.mindAr,
        enginePackages.mindAr.packageName,
        enginePackages.mindAr.minimumVersion,
        resolutionRoots,
      ),
      resolveOptionalEngine(
        resolvedOptions.engines.arJs,
        enginePackages.arJs.packageName,
        enginePackages.arJs.minimumVersion,
        resolutionRoots,
      ),
      resolveOptionalEngine(
        resolvedOptions.engines.locAr,
        enginePackages.locAr.packageName,
        enginePackages.locAr.minimumVersion,
        resolutionRoots,
      ),
      findInstalledPackage(
        renderingPackages.three.packageName,
        resolutionRoots,
      ),
      findInstalledPackage(
        renderingPackages.tresCore.packageName,
        resolutionRoots,
      ),
    ]);

    const resolvedMindAr = requireApplicationThree("MindAR", mindAr, three);
    const resolvedArJs = requireApplicationThree("AR.js", arJs, three);
    const resolvedLocAr = requireApplicationThree("LocAR", locAr, three);
    const webxrEnabled = resolvedOptions.engines.webxr;

    if (
      webxrEnabled &&
      (!three || !isAtLeastVersion(
        three.version,
        renderingPackages.three.minimumVersion,
      ))
    ) {
      throw new Error(
        `[nuxt-immersive-ar] Native WebXR requires "three@>=${renderingPackages.three.minimumVersion}". Disable engines.webxr for a model-viewer-only installation.`,
      );
    }

    const hasTresPreview = Boolean(
      three &&
      isAtLeastVersion(
        three.version,
        renderingPackages.three.minimumVersion,
      ) &&
      tresNuxtPackage &&
      isAtLeastVersion(
        tresNuxtPackage.version,
        renderingPackages.tresNuxt.minimumVersion,
      ) &&
      tresCore &&
      isAtLeastVersion(
        tresCore.version,
        renderingPackages.tresCore.minimumVersion,
      ),
    );
    const runtimeConfig: NuxtImmersiveArPublicRuntimeConfig = {
      engines: {
        webxr: {
          enabled: webxrEnabled,
          request: webxrEnabled,
          packageName: "three",
          minimumVersion: renderingPackages.three.minimumVersion,
          installedVersion: three?.version ?? null,
        },
        modelViewer,
        mindAr: resolvedMindAr,
        arJs: resolvedArJs,
        locAr: resolvedLocAr,
      },
      features: [],
      debug: resolvedOptions.debug,
    };
    runtimeConfig.features = resolveFeatures(
      resolvedOptions.features,
      runtimeConfig,
      hasTresPreview,
    );

    if (
      runtimeConfig.engines.webxr.enabled ||
      runtimeConfig.engines.mindAr.enabled ||
      runtimeConfig.engines.arJs.enabled ||
      runtimeConfig.engines.locAr.enabled
    ) {
      // AR.js and LocAR publish bare `three` imports but may install their own
      // transitive versions under pnpm. Dedupe those imports to the compatible
      // application dependency so borrowed TresJS objects stay in one
      // application-facing constructor graph. model-viewer's prebundled
      // internal renderer is deliberately outside this rule.
      nuxt.options.vite.resolve ??= {};
      nuxt.options.vite.resolve.dedupe ??= [];

      if (!nuxt.options.vite.resolve.dedupe.includes("three")) {
        nuxt.options.vite.resolve.dedupe.push("three");
      }
    }

    if (hasTresPreview && !hasNuxtModule("@tresjs/nuxt", nuxt)) {
      await installModule("@tresjs/nuxt");
    }

    // Nuxt narrows runtime config from the consuming project's literal module
    // options. Assign through the extensible record because `"auto"` remains a
    // valid value in other consumers of this copied module.
    (nuxt.options.runtimeConfig.public as Record<string, unknown>)
      .nuxtImmersiveAr = runtimeConfig;

    const runtimeBarrel = addTemplate({
      filename: "nuxt-immersive-ar/runtime.ts",
      write: true,
      getContents() {
        return createRuntimeBarrel(resolver, runtimeConfig, hasTresPreview);
      },
    });
    nuxt.options.alias["#nuxt-immersive-ar"] = runtimeBarrel.dst;

    // Nuxt includes every installed module's runtime directory as a TypeScript
    // root. Excluding this source root keeps disabled optional engines out of a
    // consumer's program; files reached by the conditional barrel and enabled
    // component declarations are still followed normally by TypeScript.
    const runtimeTypeRoots = [
      resolver.resolve("./runtime"),
      resolver.resolve("./dist/runtime"),
    ];

    for (const config of [
      nuxt.options.typescript.tsConfig,
      nuxt.options.typescript.nodeTsConfig,
      nuxt.options.typescript.sharedTsConfig,
    ]) {
      if (!config) {
        continue;
      }

      config.exclude ??= [];

      for (const runtimeTypeRoot of runtimeTypeRoots) {
        if (!config.exclude.includes(runtimeTypeRoot)) {
          config.exclude.push(runtimeTypeRoot);
        }
      }
    }

    nuxt.hook("prepare:types", ({ tsConfig, nodeTsConfig, sharedTsConfig }) => {
      for (const config of [tsConfig, nodeTsConfig, sharedTsConfig]) {
        config.exclude ??= [];

        for (const runtimeTypeRoot of runtimeTypeRoots) {
          if (!config.exclude.includes(runtimeTypeRoot)) {
            config.exclude.push(runtimeTypeRoot);
          }
        }
      }
    });

    addTypeTemplate({
      filename: "types/nuxt-immersive-ar.d.ts",
      getContents() {
        const typePath = JSON.stringify(resolver.resolve("./runtime/types/index"));
        return [
          `import type { NuxtImmersiveArPublicRuntimeConfig } from ${typePath};`,
          "declare module \"nuxt/schema\" {",
          "  interface PublicRuntimeConfig {",
          "    nuxtImmersiveAr: NuxtImmersiveArPublicRuntimeConfig;",
          "  }",
          "}",
          "declare module \"@nuxt/schema\" {",
          "  interface PublicRuntimeConfig {",
          "    nuxtImmersiveAr: NuxtImmersiveArPublicRuntimeConfig;",
          "  }",
          "}",
          "export {};",
          "",
        ].join("\n");
      },
    });

    addImports([
      {
        name: "defineNuxtArProfile",
        as: "defineNuxtArProfile",
        from: resolver.resolve("./runtime/composables/defineNuxtArProfile"),
      },
      {
        name: "useNuxtArCapabilities",
        as: "useNuxtArCapabilities",
        from: resolver.resolve("./runtime/composables/useNuxtArCapabilities"),
      },
      {
        name: "useNuxtArController",
        as: "useNuxtArController",
        from: resolver.resolve("./runtime/composables/useNuxtArController"),
      },
      {
        name: "useNuxtArGestures",
        as: "useNuxtArGestures",
        from: resolver.resolve("./runtime/composables/useNuxtArGestures"),
      },
    ]);

    registerComponent(resolver, {
      name: "NuxtArProvider",
      path: "./runtime/components/NuxtArProvider.vue",
    });

    if (hasTresPreview) {
      registerComponent(resolver, {
        name: "NuxtArPreview",
        path: "./runtime/components/NuxtArPreview.vue",
      });
    }

    registerComponent(resolver, {
      name: "NuxtArGestureSurface",
      path: "./runtime/components/NuxtArGestureSurface.vue",
    });

    if (runtimeConfig.engines.webxr.enabled) {
      registerComponent(resolver, {
        name: "NuxtArWebXr",
        path: "./runtime/components/raw/NuxtArWebXr.vue",
      });
    }

    if (runtimeConfig.engines.modelViewer.enabled) {
      registerComponent(resolver, {
        name: "NuxtArModelViewer",
        path: "./runtime/components/raw/NuxtArModelViewer.vue",
      });

      const compilerOptions = nuxt.options.vue.compilerOptions;
      const existingCustomElement = compilerOptions.isCustomElement;
      compilerOptions.isCustomElement = (tag: string): boolean =>
        tag === "model-viewer" || existingCustomElement?.(tag) === true;
    }

    const rawEngineComponents: RuntimeComponentDefinition[] = [];

    if (runtimeConfig.engines.mindAr.enabled) {
      rawEngineComponents.push(
        { name: "NuxtArMindArImage", path: "./runtime/components/raw/NuxtArMindArImage.vue" },
        { name: "NuxtArMindArImageAnchor", path: "./runtime/components/raw/NuxtArMindArImageAnchor.vue" },
        { name: "NuxtArMindArFace", path: "./runtime/components/raw/NuxtArMindArFace.vue" },
        { name: "NuxtArMindArFaceAnchor", path: "./runtime/components/raw/NuxtArMindArFaceAnchor.vue" },
        { name: "NuxtArMindArFaceMesh", path: "./runtime/components/raw/NuxtArMindArFaceMesh.vue" },
      );
    }

    if (runtimeConfig.engines.arJs.enabled) {
      rawEngineComponents.push(
        { name: "NuxtArArJs", path: "./runtime/components/raw/NuxtArArJs.vue" },
        { name: "NuxtArArJsMarker", path: "./runtime/components/raw/NuxtArArJsMarker.vue" },
        { name: "NuxtArArJsNft", path: "./runtime/components/raw/NuxtArArJsNft.vue" },
      );
    }

    if (runtimeConfig.engines.locAr.enabled) {
      rawEngineComponents.push(
        { name: "NuxtArLocAr", path: "./runtime/components/raw/NuxtArLocAr.vue" },
        { name: "NuxtArLocArPlace", path: "./runtime/components/raw/NuxtArLocArPlace.vue" },
      );
    }

    for (const component of rawEngineComponents) {
      registerComponent(resolver, component);
    }

    const featureComponents: Record<NuxtArFeatureId, RuntimeComponentDefinition> = {
      "room": {
        name: "NuxtArRoom",
        path: "./runtime/components/features/NuxtArRoom.vue",
      },
      "immersive-ar": {
        name: "NuxtArImmersiveAr",
        path: "./runtime/components/features/NuxtArImmersiveAr.vue",
      },
      "image-tracking": {
        name: "NuxtArImageTracking",
        path: "./runtime/components/features/NuxtArImageTracking.vue",
      },
      "face-tracking": {
        name: "NuxtArFaceTracking",
        path: "./runtime/components/features/NuxtArFaceTracking.vue",
      },
      "marker-tracking": {
        name: "NuxtArMarkerTracking",
        path: "./runtime/components/features/NuxtArMarkerTracking.vue",
      },
      "location-ar": {
        name: "NuxtArLocationAr",
        path: "./runtime/components/features/NuxtArLocationAr.vue",
      },
    };

    for (const feature of runtimeConfig.features) {
      registerComponent(resolver, featureComponents[feature]);
    }

    if (resolvedOptions.permissionsPolicy === "merge-self") {
      const routeRules = nuxt.options.nitro.routeRules ?? {};
      const routeRule = routeRules["/**"] ?? {};
      const existingHeaders = routeRule.headers ?? {};
      const existingHeaderKey = Object.keys(existingHeaders).find(
        name => name.toLowerCase() === "permissions-policy",
      );
      const headerKey = existingHeaderKey ?? "Permissions-Policy";
      const existingHeader = existingHeaders[headerKey];

      if (existingHeader === undefined || typeof existingHeader === "string") {
        const mergedRouteRule = defu(
          {
            headers: {
              [headerKey]: mergePermissionsPolicy(existingHeader),
            },
          },
          routeRule,
        );
        nuxt.options.nitro.routeRules = defu(
          { "/**": mergedRouteRule },
          routeRules,
        );
      }
    }

    if (runtimeConfig.debug) {
      const enabledEngines = Object.entries(runtimeConfig.engines)
        .filter(([, engine]) => engine.enabled)
        .map(([engine]) => engine)
        .join(", ");
      logger.info(
        `[nuxt-immersive-ar] enabled engines: ${enabledEngines || "none"}; features: ${runtimeConfig.features.join(", ") || "none"}.`,
      );
    }
  },
});

export type { NuxtImmersiveArModuleOptions };
export default nuxtImmersiveArModule;
