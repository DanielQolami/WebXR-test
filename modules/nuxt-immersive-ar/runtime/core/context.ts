import type { InjectionKey } from "vue";
import { inject, provide } from "vue";
import type { NuxtArFeatureController } from "../types";

/** Keeps each mounted feature's browser resources local to its Vue subtree. */
const nuxtArControllerKey: InjectionKey<NuxtArFeatureController> = Symbol(
  "NuxtImmersiveArController",
);

/** Provides a feature controller to raw adapters and custom scoped UI. */
function provideNuxtArController(controller: NuxtArFeatureController): void {
  provide(nuxtArControllerKey, controller);
}

/** Reads the nearest feature controller, optionally allowing no provider. */
function injectNuxtArController(
  required: true,
): NuxtArFeatureController;
function injectNuxtArController(
  required?: false,
): NuxtArFeatureController | null;
function injectNuxtArController(
  required = false,
): NuxtArFeatureController | null {
  const controller = inject(nuxtArControllerKey, null);

  if (required && !controller) {
    throw new Error(
      "useNuxtArController() requires a NuxtArProvider ancestor when no profile is supplied.",
    );
  }

  return controller;
}

export {
  injectNuxtArController,
  nuxtArControllerKey,
  provideNuxtArController,
};
