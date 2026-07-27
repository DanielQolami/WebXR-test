import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import process from "node:process";

/** Converts an unknown caught value into an actionable diagnostic. */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Reads the two required CLI arguments without accepting ambiguous extras. */
function parseArguments(argumentsList) {
  const values = new Map();

  for (let index = 0; index < argumentsList.length; index += 2) {
    const name = argumentsList[index];
    const value = argumentsList[index + 1];
    if ((name !== "--source" && name !== "--output") || !value) {
      throw new Error("Usage: compile-mind-target.mjs --source <image> --output <target.mind>");
    }
    if (values.has(name)) {
      throw new Error(`${name} may be provided only once.`);
    }
    values.set(name, value);
  }

  const source = values.get("--source");
  const output = values.get("--output");
  if (!source || !output || values.size !== 2) {
    throw new Error("Usage: compile-mind-target.mjs --source <image> --output <target.mind>");
  }

  return {
    source: resolve(source),
    output: resolve(output),
  };
}

/** Verifies that the compiler input exists and is a regular file. */
async function assertSourceFile(source) {
  let metadata;
  try {
    metadata = await stat(source);
  }
  catch (error) {
    throw new Error(`MindAR source image is not readable: ${source}. ${errorMessage(error)}`, { cause: error });
  }

  if (!metadata.isFile()) {
    throw new Error(`MindAR source must be a regular file: ${source}.`);
  }
}

/**
 * Loads only the low-level MindAR members used by this build-time adapter.
 * Their paths are intentionally guarded because MindAR does not promise this
 * internal API as a stable Node entry point across future releases.
 */
async function loadCompilerApi() {
  try {
    const [compilerModule, imageListModule, trackingModule] = await Promise.all([
      import("mind-ar/src/image-target/compiler-base.js"),
      import("mind-ar/src/image-target/image-list.js"),
      import("mind-ar/src/image-target/tracker/extract-utils.js"),
      import("mind-ar/src/image-target/detector/kernels/cpu/index.js"),
    ]);

    if (typeof compilerModule.CompilerBase !== "function" ||
      typeof imageListModule.buildTrackingImageList !== "function" ||
      typeof trackingModule.extractTrackingFeatures !== "function") {
      throw new TypeError("required compiler exports are missing");
    }

    return {
      CompilerBase: compilerModule.CompilerBase,
      buildTrackingImageList: imageListModule.buildTrackingImageList,
      extractTrackingFeatures: trackingModule.extractTrackingFeatures,
    };
  }
  catch (error) {
    throw new Error(
      "The installed mind-ar package is incompatible with the project-owned Node target compiler. " +
      "Install a compatible mind-ar version at or above 1.2.5, or update this audited adapter for the new compiler API. " +
      `Cause: ${errorMessage(error)}`,
      { cause: error },
    );
  }
}

/** Decodes one source image into the browser-like RGBA shape MindAR expects. */
async function decodeSourceImage(source) {
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(source, { animated: false })
    .rotate()
    .toColourspace("srgb")
    .flatten({ background: "#000000" })
    .ensureAlpha(1)
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (!Number.isInteger(info.width) || !Number.isInteger(info.height) ||
    info.width <= 0 || info.height <= 0 || info.channels !== 4) {
    throw new Error("Sharp did not produce the required non-empty RGBA image data.");
  }

  return {
    width: info.width,
    height: info.height,
    data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength),
  };
}

/**
 * Creates a compiler subclass whose canvas boundary reads Sharp-owned RGBA
 * bytes and whose tracking work uses MindAR's deterministic CPU path.
 */
function createCompiler(api) {
  return new class SharpMindArCompiler extends api.CompilerBase {
    /** Supplies the small 2D-canvas contract consumed by CompilerBase. */
    createProcessCanvas() {
      let drawnImage = null;

      return {
        getContext(contextType) {
          if (contextType !== "2d") {
            return null;
          }

          return {
            drawImage(image) {
              drawnImage = image;
            },
            getImageData() {
              if (!drawnImage) {
                throw new Error("MindAR requested pixels before drawing the decoded source image.");
              }
              return {
                data: drawnImage.data,
                width: drawnImage.width,
                height: drawnImage.height,
              };
            },
          };
        },
      };
    }

    /** Reproduces MindAR's offline tracking pass without its native canvas dependency. */
    async compileTrack({ progressCallback, targetImages, basePercent }) {
      const percentPerImage = (100 - basePercent) / targetImages.length;
      let completedPercent = 0;
      const trackingData = [];

      for (const targetImage of targetImages) {
        const imageList = api.buildTrackingImageList(targetImage);
        const percentPerAction = percentPerImage / imageList.length;
        const features = api.extractTrackingFeatures(imageList, () => {
          completedPercent += percentPerAction;
          progressCallback(basePercent + completedPercent);
        });
        trackingData.push(features);
      }

      return trackingData;
    }
  }();
}

/** Writes complete target bytes atomically so a failed process leaves no partial file. */
async function writeTarget(output, bytes) {
  await mkdir(dirname(output), { recursive: true });
  const temporaryOutput = `${output}.${process.pid}.${randomUUID()}.tmp`;

  try {
    await writeFile(temporaryOutput, bytes, { flag: "wx" });
    await rename(temporaryOutput, output);
  }
  finally {
    await rm(temporaryOutput, { force: true });
  }
}

/** Compiles one image into a deployable MindAR version-2 target data file. */
async function main() {
  const { source, output } = parseArguments(process.argv.slice(2));
  if (source === output) {
    throw new Error("MindAR source and output paths must be different.");
  }
  if (extname(output).toLowerCase() !== ".mind") {
    throw new Error("MindAR output must use the .mind extension.");
  }

  await assertSourceFile(source);
  const [api, image] = await Promise.all([
    loadCompilerApi(),
    decodeSourceImage(source),
  ]);
  const compiler = createCompiler(api);
  let lastReportedDecile = -1;
  const data = await compiler.compileImageTargets([image], (percent) => {
    const decile = Math.min(10, Math.floor(percent / 10));
    if (decile !== lastReportedDecile) {
      lastReportedDecile = decile;
      console.log(`MindAR target compilation: ${decile * 10}%`);
    }
  });

  if (!Array.isArray(data) || data.length !== 1) {
    throw new Error("MindAR did not return compiled data for the source image.");
  }

  const bytes = compiler.exportData();
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error("MindAR returned an empty target artifact.");
  }

  await writeTarget(output, bytes);
  console.log(`Wrote MindAR target: ${output}`);
}

main().catch((error) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
