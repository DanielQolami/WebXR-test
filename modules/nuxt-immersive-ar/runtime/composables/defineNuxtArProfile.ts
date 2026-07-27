import type { NuxtArProfile } from "../types";

/**
 * Defines and validates an ordered AR engine strategy profile.
 *
 * The identity helper preserves literal engine IDs for autocomplete while
 * failing early when a profile references an absent or duplicate strategy.
 */
function defineNuxtArProfile<const TProfile extends NuxtArProfile>(
  profile: TProfile,
): TProfile {
  if (!profile.id.trim()) {
    throw new Error("An AR profile requires a non-empty id.");
  }

  if (profile.engineOrder.length === 0) {
    throw new Error(`The "${profile.id}" AR profile requires at least one engine.`);
  }

  const seenEngines = new Set<string>();

  for (const engine of profile.engineOrder) {
    if (seenEngines.has(engine)) {
      throw new Error(
        `The "${profile.id}" AR profile lists the "${engine}" engine more than once.`,
      );
    }

    const strategy = profile.engines[engine];

    if (!strategy) {
      throw new Error(
        `The "${profile.id}" AR profile does not define its "${engine}" strategy.`,
      );
    }

    if (strategy.id !== engine) {
      throw new Error(
        `The "${profile.id}" profile maps "${engine}" to the mismatched "${strategy.id}" strategy.`,
      );
    }

    seenEngines.add(engine);
  }

  return profile;
}

export { defineNuxtArProfile };
