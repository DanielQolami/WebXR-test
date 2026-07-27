import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, parse } from "node:path";
import process from "node:process";
import {
  assertReadableProjectFile,
  assertSafeOutputPath,
  configuredJobs,
  configurationSha256,
  generatorForKind,
  outputPathsForTarget,
  projectRoot,
  readHashedFile,
  readTargetConfig,
  resolveProjectPath,
} from "./shared.mjs";

const require = createRequire(import.meta.url);
const PATTERN_SIZE = 16;

/** Runs an audited target compiler directly, never through a command shell. */
async function runCompiler(command, args, environment = process.env) {
  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: environment,
      shell: false,
      stdio: "inherit",
    });
    child.once("error", rejectPromise);
    child.once("exit", (code, signal) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(`AR target compiler failed (${signal ?? `exit ${code}`}).`));
    });
  });
}

/** Creates a same-filesystem staging directory beside the configured output. */
async function createStagingDirectory(outputPath, id) {
  await assertSafeOutputPath(outputPath.absolute, `${id} output`);
  const outputDirectory = dirname(outputPath.absolute);
  await mkdir(outputDirectory, { recursive: true });
  await assertSafeOutputPath(outputDirectory, `${id} output directory`);
  return mkdtemp(join(outputDirectory, `.nuxt-ar-${id}-`));
}

/** Atomically replaces a configured output with a verified staged file. */
async function installStagedFile(stagedPath, outputPath, field) {
  await assertReadableProjectFile(stagedPath, `${field} staged output`);
  await assertSafeOutputPath(outputPath.absolute, field);
  await rename(stagedPath, outputPath.absolute);
}

/** Maps a rotated output pixel to the original unrotated 16x16 source. */
function sourceCoordinates(rotation, x, y) {
  switch (rotation) {
    case 0: {
      return [x, y];
    }
    case 1: {
      return [PATTERN_SIZE - 1 - y, x];
    }
    case 2: {
      return [PATTERN_SIZE - 1 - x, PATTERN_SIZE - 1 - y];
    }
    case 3: {
      return [y, PATTERN_SIZE - 1 - x];
    }
    default: {
      throw new Error(`Unsupported ARToolKit pattern rotation: ${rotation}.`);
    }
  }
}

/**
 * Encodes the four orientations and BGR planes expected by ARToolKit pattern
 * markers. Sharp owns image decoding, EXIF orientation, color conversion, and
 * the deterministic 16x16 resample.
 */
async function encodeArToolkitPattern(sourcePath) {
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(sourcePath)
    .rotate()
    .flatten({ background: "#ffffff" })
    .toColourspace("srgb")
    .resize(PATTERN_SIZE, PATTERN_SIZE, {
      fit: "fill",
      kernel: "cubic",
    })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.width !== PATTERN_SIZE || info.height !== PATTERN_SIZE || info.channels !== 3) {
    throw new Error("Sharp did not produce the required 16x16 RGB pattern data.");
  }

  const rows = [];
  for (let rotation = 0; rotation < 4; rotation += 1) {
    // ARToolKit stores color planes in blue, green, red order.
    for (const channel of [2, 1, 0]) {
      for (let y = 0; y < PATTERN_SIZE; y += 1) {
        const values = [];
        for (let x = 0; x < PATTERN_SIZE; x += 1) {
          const [sourceX, sourceY] = sourceCoordinates(rotation, x, y);
          const offset = (sourceY * PATTERN_SIZE + sourceX) * info.channels + channel;
          values.push(String(data[offset]).padStart(3, " "));
        }
        rows.push(values.join(" "));
      }
    }
    rows.push("");
  }

  return Buffer.from(`${rows.join("\n")}\n`, "utf8");
}

/** Builds a MindAR image target with the project-owned Sharp/CPU adapter. */
async function buildMindArTarget(target) {
  const sourcePath = resolveProjectPath(target.source, `${target.id}.source`);
  const outputPath = resolveProjectPath(target.output, `${target.id}.output`);
  const stagingDirectory = await createStagingDirectory(outputPath, target.id);
  const stagedOutput = join(stagingDirectory, basename(outputPath.absolute));
  const compilerPath = join(projectRoot, "scripts", "ar-targets", "compile-mind-target.mjs");

  try {
    await assertReadableProjectFile(compilerPath, "MindAR target compiler");
    await runCompiler(process.execPath, [
      compilerPath,
      "--source",
      sourcePath.absolute,
      "--output",
      stagedOutput,
    ]);
    await installStagedFile(stagedOutput, outputPath, `${target.id}.output`);
  }
  finally {
    await rm(stagingDirectory, { force: true, recursive: true });
  }
}

/** Builds a pattern file with the repository's deterministic Sharp adapter. */
async function buildPatternTarget(target) {
  const sourcePath = resolveProjectPath(target.source, `${target.id}.source`);
  const outputPath = resolveProjectPath(target.output, `${target.id}.output`);
  const stagingDirectory = await createStagingDirectory(outputPath, target.id);
  const stagedOutput = join(stagingDirectory, basename(outputPath.absolute));

  try {
    await writeFile(stagedOutput, await encodeArToolkitPattern(sourcePath.absolute), { flag: "wx" });
    await installStagedFile(stagedOutput, outputPath, `${target.id}.output`);
  }
  finally {
    await rm(stagingDirectory, { force: true, recursive: true });
  }
}

/** Builds the three-file NFT data set with the installed WebARKit compiler. */
async function buildNftTarget(target) {
  const sourcePath = resolveProjectPath(target.source, `${target.id}.source`);
  const outputPaths = outputPathsForTarget("arJsNft", target)
    .map(path => resolveProjectPath(path, `${target.id}.output`));
  const stagingDirectory = await createStagingDirectory(outputPaths[0], target.id);
  const compilerPath = require.resolve("@webarkit/nft-marker-creator-app");
  const sourceBaseName = parse(sourcePath.absolute).name;

  try {
    const environment = {
      ...process.env,
      NODE_OPTIONS: process.env.NODE_OPTIONS ?? "--max-old-space-size=4096",
    };
    await runCompiler(process.execPath, [
      compilerPath,
      "-i",
      sourcePath.absolute,
      "-o",
      stagingDirectory,
    ], environment);

    for (let index = 0; index < outputPaths.length; index += 1) {
      const extension = [".iset", ".fset", ".fset3"][index];
      const stagedOutput = join(stagingDirectory, `${sourceBaseName}${extension}`);
      await installStagedFile(stagedOutput, outputPaths[index], `${target.id}${extension}`);
    }
  }
  finally {
    await rm(stagingDirectory, { force: true, recursive: true });
  }
}

/** Dispatches target generation without loading unused compiler packages. */
async function generateTarget(kind, target) {
  switch (kind) {
    case "mindArImage": {
      await buildMindArTarget(target);
      return;
    }
    case "arJsPattern": {
      await buildPatternTarget(target);
      return;
    }
    case "arJsNft": {
      await buildNftTarget(target);
      return;
    }
    default: {
      throw new Error(`Unsupported AR target kind: ${kind}.`);
    }
  }
}

/** Builds one target and captures source/output hashes plus exact generator identity. */
async function buildTargetRecord(kind, target) {
  const sourcePath = resolveProjectPath(target.source, `${target.id}.source`);
  const sourceBeforeBuild = await readHashedFile(sourcePath.absolute, `${target.id}.source`);
  await generateTarget(kind, target);
  const sourceAfterBuild = await readHashedFile(sourcePath.absolute, `${target.id}.source`);
  if (sourceBeforeBuild.sha256 !== sourceAfterBuild.sha256) {
    throw new Error(`${target.id} source changed during compilation; run the build again.`);
  }

  const outputs = [];
  for (const output of outputPathsForTarget(kind, target)) {
    const outputPath = resolveProjectPath(output, `${target.id}.output`);
    const result = await readHashedFile(outputPath.absolute, `${target.id}.output`);
    outputs.push({ path: outputPath.canonical, sha256: result.sha256 });
  }

  return {
    id: target.id,
    kind,
    source: {
      path: sourcePath.canonical,
      sha256: sourceBeforeBuild.sha256,
    },
    outputs,
    generator: await generatorForKind(kind),
    configurationSha256: configurationSha256(kind),
  };
}

/** Atomically writes deterministic whole-manifest provenance beside public assets. */
async function writeManifest(config, records) {
  const manifestPath = resolveProjectPath(config.generatedManifest, "generatedManifest");
  await assertSafeOutputPath(manifestPath.absolute, "generatedManifest");
  await mkdir(dirname(manifestPath.absolute), { recursive: true });
  await assertSafeOutputPath(dirname(manifestPath.absolute), "generatedManifest directory");

  const temporaryPath = join(
    dirname(manifestPath.absolute),
    `.${basename(manifestPath.absolute)}.${process.pid}.${randomUUID()}.tmp`,
  );
  try {
    const manifest = { version: 1, targets: records };
    await writeFile(temporaryPath, `${JSON.stringify(manifest, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await rename(temporaryPath, manifestPath.absolute);
  }
  finally {
    await rm(temporaryPath, { force: true });
  }
}

/** Builds all configured targets so the provenance manifest remains complete. */
async function main() {
  if (process.argv.length > 2) {
    throw new Error("AR target builds are whole-manifest only; run without target arguments.");
  }

  const config = await readTargetConfig();
  const jobs = configuredJobs(config);
  if (jobs.length === 0) {
    console.log("No AR targets are configured; nothing was built.");
    return;
  }

  const records = [];
  for (const { kind, target } of jobs) {
    console.log(`Building ${kind} target: ${target.id}`);
    records.push(await buildTargetRecord(kind, target));
  }
  await writeManifest(config, records);
  console.log(`Wrote deterministic provenance for ${records.length} target(s): ${config.generatedManifest}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
