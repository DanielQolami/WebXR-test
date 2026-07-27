import process from "node:process";
import {
  configuredJobs,
  configurationSha256,
  generatorForKind,
  outputPathsForTarget,
  readHashedFile,
  readTargetConfig,
  resolveProjectPath,
  stableStringify,
} from "./shared.mjs";

/** Converts an unknown caught value into an actionable one-line diagnostic. */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Validates the minimal shape needed to safely compare one manifest record. */
function isManifestRecord(value) {
  return value !== null &&
    typeof value === "object" &&
    typeof value.id === "string" &&
    typeof value.kind === "string";
}

/** Compares provenance objects without depending on object property order. */
function hasSameGenerator(actual, expected) {
  return stableStringify(actual) === stableStringify(expected);
}

/** Loads a generated manifest without ever creating or updating it. */
async function readManifest(path) {
  const manifestPath = resolveProjectPath(path, "generatedManifest");
  const result = await readHashedFile(manifestPath.absolute, "generatedManifest");
  try {
    return JSON.parse(result.bytes.toString("utf8"));
  }
  catch (error) {
    throw new Error(`Generated provenance manifest is invalid JSON: ${errorMessage(error)}`, { cause: error });
  }
}

/** Checks configured source and output assets against a single provenance record. */
async function checkRecord(kind, target, record, generator, errors) {
  const label = `${kind} target ${target.id}`;
  const sourcePath = resolveProjectPath(target.source, `${label} source`);
  let sourceResult = null;
  try {
    sourceResult = await readHashedFile(sourcePath.absolute, `${label} source`);
  }
  catch (error) {
    errors.push(`${label}: ${errorMessage(error)}`);
  }

  if (!record) {
    errors.push(`${label}: provenance record is missing; rebuild all AR targets.`);
  }
  else {
    if (record.source?.path !== sourcePath.canonical || record.source?.sha256 !== sourceResult?.sha256) {
      errors.push(`${label}: source path or SHA-256 is stale; rebuild all AR targets.`);
    }
    if (!hasSameGenerator(record.generator, generator)) {
      errors.push(`${label}: generator package/version is stale; rebuild all AR targets.`);
    }
    if (record.configurationSha256 !== configurationSha256(kind)) {
      errors.push(`${label}: generator configuration is stale; rebuild all AR targets.`);
    }
  }

  const configuredOutputs = outputPathsForTarget(kind, target);
  const recordedOutputs = Array.isArray(record?.outputs) ? record.outputs : [];
  if (record && stableStringify(recordedOutputs.map(output => output?.path)) !== stableStringify(configuredOutputs)) {
    errors.push(`${label}: recorded output paths are stale; rebuild all AR targets.`);
  }

  for (let index = 0; index < configuredOutputs.length; index += 1) {
    const output = configuredOutputs[index];
    const outputPath = resolveProjectPath(output, `${label} output`);
    try {
      const outputResult = await readHashedFile(outputPath.absolute, `${label} output ${output}`);
      if (recordedOutputs[index]?.sha256 !== outputResult.sha256) {
        errors.push(`${label}: output SHA-256 is stale: ${output}.`);
      }
    }
    catch (error) {
      errors.push(`${label}: ${errorMessage(error)}`);
    }
  }
}

/** Performs the read-only missing/stale/provenance validation used by CI. */
async function main() {
  if (process.argv.length > 2) {
    throw new Error("AR target checks always validate the whole manifest; run without target arguments.");
  }

  const config = await readTargetConfig();
  const jobs = configuredJobs(config);
  if (jobs.length === 0) {
    console.log("AR target assets are current (0 configured targets). No files were changed.");
    return;
  }

  const errors = [];
  let manifest;
  try {
    manifest = await readManifest(config.generatedManifest);
  }
  catch (error) {
    errors.push(errorMessage(error));
    manifest = { version: null, targets: [] };
  }

  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    errors.push("Generated provenance manifest must contain a JSON object.");
    manifest = { version: null, targets: [] };
  }
  if (manifest.version !== 1 || !Array.isArray(manifest.targets)) {
    errors.push("Generated provenance manifest must use schema version 1 and contain a targets array.");
  }

  const records = new Map();
  if (Array.isArray(manifest.targets)) {
    for (const record of manifest.targets) {
      if (!isManifestRecord(record)) {
        errors.push("Generated provenance manifest contains an invalid target record.");
        continue;
      }
      const key = `${record.kind}:${record.id}`;
      if (records.has(key)) {
        errors.push(`Generated provenance manifest contains duplicate record ${key}.`);
        continue;
      }
      records.set(key, record);
    }
  }

  const configuredKeys = new Set(jobs.map(({ kind, target }) => `${kind}:${target.id}`));
  for (const key of records.keys()) {
    if (!configuredKeys.has(key)) {
      errors.push(`Generated provenance manifest contains unconfigured record ${key}; rebuild all AR targets.`);
    }
  }

  const generators = new Map();
  for (const { kind, target } of jobs) {
    let generator = generators.get(kind);
    if (!generator) {
      try {
        generator = await generatorForKind(kind);
        generators.set(kind, generator);
      }
      catch (error) {
        errors.push(`${kind}: ${errorMessage(error)}`);
        continue;
      }
    }
    const key = `${kind}:${target.id}`;
    await checkRecord(kind, target, records.get(key), generator, errors);
  }

  if (errors.length > 0) {
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`AR target assets are current (${jobs.length} configured target(s)). No files were changed.`);
}

main().catch((error) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
