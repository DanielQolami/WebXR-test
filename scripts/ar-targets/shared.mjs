import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, parse, relative, resolve, sep } from "node:path";

const require = createRequire(import.meta.url);
const projectRoot = resolve(process.cwd());
const realProjectRoot = await realpath(projectRoot);
const configPath = resolve(projectRoot, "ar-targets.json");

const TARGET_KINDS = ["mindArImage", "arJsPattern", "arJsNft"];
const GENERATOR_PACKAGES = {
  mindArImage: {
    packageName: "mind-ar",
    supportingPackages: ["sharp"],
  },
  arJsPattern: {
    packageName: "sharp",
    supportingPackages: [],
  },
  arJsNft: {
    packageName: "@webarkit/nft-marker-creator-app",
    supportingPackages: [],
  },
};
const ADAPTER_VERSIONS = {
  mindArImage: "mind-ar-sharp-node-v1",
  arJsPattern: "sharp-artoolkit-pattern-v1",
  arJsNft: "webarkit-nft-cli-v1",
};

/** Returns true when a resolved path is the root or one of its descendants. */
function isWithinRoot(path, root = realProjectRoot) {
  const difference = relative(root, path);
  return difference === "" || (!difference.startsWith(`..${sep}`) && difference !== ".." && !isAbsolute(difference));
}

/**
 * Resolves a configured project-relative path without allowing it to escape the
 * repository. The canonical forward-slash path keeps manifests cross-platform.
 */
function resolveProjectPath(value, field) {
  if (typeof value !== "string" || value.trim().length === 0 || isAbsolute(value)) {
    throw new Error(`${field} must be a non-empty project-relative path.`);
  }

  const absolute = resolve(projectRoot, value);
  if (!isWithinRoot(absolute, projectRoot) || absolute === projectRoot) {
    throw new Error(`${field} must stay inside the project root.`);
  }

  const canonical = relative(projectRoot, absolute).split(sep).join("/");
  return { absolute, canonical };
}

/** Verifies an existing input resolves inside the repository, including symlinks. */
async function assertReadableProjectFile(path, field) {
  let metadata;
  let resolved;
  try {
    metadata = await stat(path);
    resolved = await realpath(path);
  }
  catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error(`${field} is missing.`, { cause: error });
    }
    throw error;
  }

  if (!metadata.isFile()) {
    throw new Error(`${field} must reference a file.`);
  }
  if (!isWithinRoot(resolved)) {
    throw new Error(`${field} resolves outside the project root.`);
  }
}

/** Finds the nearest existing parent and rejects output paths through external symlinks. */
async function assertSafeOutputPath(path, field) {
  let candidate = path;
  while (candidate !== projectRoot) {
    try {
      const resolved = await realpath(candidate);
      if (!isWithinRoot(resolved)) {
        throw new Error(`${field} resolves outside the project root.`);
      }
      return;
    }
    catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        candidate = dirname(candidate);
        continue;
      }
      throw error;
    }
  }

  if (candidate !== projectRoot) {
    throw new Error(`${field} must stay inside the project root.`);
  }
}

/** Produces a SHA-256 digest for bytes without changing the source file. */
function sha256Bytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Reads a file once and returns both its bytes and deterministic digest. */
async function readHashedFile(path, field) {
  await assertReadableProjectFile(path, field);
  const bytes = await readFile(path);
  return { bytes, sha256: sha256Bytes(bytes) };
}

/** Stringifies plain provenance input with recursively sorted object keys. */
function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(item => stableStringify(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Hashes the audited adapter revision so implementation changes invalidate targets. */
function configurationSha256(kind) {
  return sha256Bytes(Buffer.from(stableStringify({
    adapter: ADAPTER_VERSIONS[kind],
  })));
}

/** Locates installed package metadata even when package exports hide package.json. */
async function resolvePackageVersion(packageName) {
  let entryPath;
  try {
    entryPath = require.resolve(packageName);
  }
  catch {
    throw new Error(`Install ${packageName} before building or checking its configured AR targets.`);
  }

  let directory = dirname(entryPath);
  const fileSystemRoot = parse(directory).root;

  // A pnpm workspace may hoist the package outside the consuming project's
  // directory. Package metadata is read-only and is therefore resolved up to
  // the filesystem root, while every source and generated asset remains
  // constrained to the project root by the path guards above.
  while (directory !== fileSystemRoot) {
    const metadataPath = resolve(directory, "package.json");
    try {
      const metadata = JSON.parse(await readFile(metadataPath, "utf8"));
      if (metadata.name === packageName && typeof metadata.version === "string") {
        return metadata.version;
      }
    }
    catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
    directory = dirname(directory);
  }

  throw new Error(`Could not resolve the installed version of ${packageName}.`);
}

/** Returns the exact outputs expected for a validated target. */
function outputPathsForTarget(kind, target) {
  if (kind === "arJsNft") {
    return [".iset", ".fset", ".fset3"].map(extension => `${target.outputBase}${extension}`);
  }
  return [target.output];
}

/** Validates one configured target and canonicalizes all project paths. */
function validateTarget(kind, value, index) {
  const field = `targets.${kind}[${index}]`;
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${field} must be an object.`);
  }
  if (typeof value.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value.id)) {
    throw new Error(`${field}.id must use letters, numbers, dots, underscores, or hyphens.`);
  }

  const source = resolveProjectPath(value.source, `${field}.source`);
  if (kind === "arJsNft") {
    const outputBase = resolveProjectPath(value.outputBase, `${field}.outputBase`);
    if (![".jpg", ".jpeg", ".png"].includes(extname(source.canonical).toLowerCase())) {
      throw new Error(`${field}.source must be a JPEG or PNG supported by the NFT compiler.`);
    }
    return {
      id: value.id,
      source: source.canonical,
      outputBase: outputBase.canonical,
    };
  }

  const output = resolveProjectPath(value.output, `${field}.output`);
  const expectedExtension = kind === "mindArImage" ? ".mind" : ".patt";
  if (extname(output.canonical).toLowerCase() !== expectedExtension) {
    throw new Error(`${field}.output must end in ${expectedExtension}.`);
  }
  return {
    id: value.id,
    source: source.canonical,
    output: output.canonical,
  };
}

/** Reads and validates the complete source-of-truth target configuration. */
async function readTargetConfig() {
  let input;
  try {
    input = JSON.parse(await readFile(configPath, "utf8"));
  }
  catch (error) {
    if (error instanceof SyntaxError) {
      throw new Error(`ar-targets.json is not valid JSON: ${error.message}`, { cause: error });
    }
    throw error;
  }

  if (input === null || typeof input !== "object" || Array.isArray(input) || input.version !== 1) {
    throw new Error("ar-targets.json must be an object using schema version 1.");
  }
  if (input.targets === null || typeof input.targets !== "object" || Array.isArray(input.targets)) {
    throw new Error("ar-targets.json must define a targets object.");
  }

  const unknownKinds = Object.keys(input.targets).filter(kind => !TARGET_KINDS.includes(kind));
  if (unknownKinds.length > 0) {
    throw new Error(`Unsupported AR target kind(s): ${unknownKinds.join(", ")}.`);
  }

  const targets = {};
  for (const kind of TARGET_KINDS) {
    const values = input.targets[kind] ?? [];
    if (!Array.isArray(values)) {
      throw new Error(`targets.${kind} must be an array.`);
    }
    targets[kind] = values.map((target, index) => validateTarget(kind, target, index));
  }

  if ("compilers" in input) {
    throw new Error(
      "ar-targets.json no longer accepts external compilers; remove compilers and use the audited project-owned adapters.",
    );
  }

  const generatedManifest = resolveProjectPath(input.generatedManifest, "generatedManifest");
  const ids = new Set();
  const sources = new Set();
  const outputOwners = new Map();
  for (const kind of TARGET_KINDS) {
    for (const target of targets[kind]) {
      sources.add(target.source);
      if (target.source === generatedManifest.canonical) {
        throw new Error(`AR target ${target.id} source cannot be the generated provenance manifest.`);
      }
    }
  }

  for (const kind of TARGET_KINDS) {
    for (const target of targets[kind]) {
      if (ids.has(target.id)) {
        throw new Error(`Target ids must be globally unique: ${target.id}.`);
      }
      ids.add(target.id);

      for (const output of outputPathsForTarget(kind, target)) {
        const owner = outputOwners.get(output);
        if (owner) {
          throw new Error(`AR targets ${owner} and ${target.id} share output ${output}.`);
        }
        if (sources.has(output)) {
          throw new Error(`AR target ${target.id} output cannot overwrite any configured source file.`);
        }
        if (output === generatedManifest.canonical) {
          throw new Error(`AR target ${target.id} cannot overwrite the provenance manifest.`);
        }
        outputOwners.set(output, target.id);
      }
    }
  }

  return {
    version: 1,
    targets,
    generatedManifest: generatedManifest.canonical,
  };
}

/** Flattens validated configuration in stable kind/id order. */
function configuredJobs(config) {
  return TARGET_KINDS
    .flatMap(kind => config.targets[kind].map(target => ({ kind, target })))
    .sort((left, right) => left.kind.localeCompare(right.kind) || left.target.id.localeCompare(right.target.id));
}

/** Returns the current installed generator identity for one target kind. */
async function generatorForKind(kind) {
  const descriptor = GENERATOR_PACKAGES[kind];
  const generator = {
    name: ADAPTER_VERSIONS[kind],
    packageName: descriptor.packageName,
    version: await resolvePackageVersion(descriptor.packageName),
  };

  if (descriptor.supportingPackages.length > 0) {
    generator.supportingPackages = await Promise.all(descriptor.supportingPackages.map(async packageName => ({
      packageName,
      version: await resolvePackageVersion(packageName),
    })));
  }

  return generator;
}

export {
  ADAPTER_VERSIONS,
  TARGET_KINDS,
  assertReadableProjectFile,
  assertSafeOutputPath,
  configuredJobs,
  configurationSha256,
  generatorForKind,
  outputPathsForTarget,
  projectRoot,
  readHashedFile,
  readTargetConfig,
  resolvePackageVersion,
  resolveProjectPath,
  sha256Bytes,
  stableStringify,
};
