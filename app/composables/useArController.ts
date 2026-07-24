import type { InjectionKey, Ref } from 'vue'
import { inject, provide, ref, shallowRef } from 'vue'

export type ArPhase =
  | 'checking'
  | 'unsupported'
  | 'ready'
  | 'starting'
  | 'scanning'
  | 'previewing'
  | 'placed'
  | 'ending'
  | 'error'

export type ArSupportIssue =
  | 'renderer-unavailable'
  | 'insecure-context'
  | 'permissions-policy'
  | 'api-unavailable'
  | 'immersive-ar-unsupported'
  | 'check-failed'
  | null

export type ModelState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error'

export type AnchorState =
  | 'idle'
  | 'pending'
  | 'anchored'
  | 'fallback'

export interface ArRuntimeCommands {
  checkSupport: () => Promise<void>
  start: (overlayRoot: HTMLElement) => Promise<void>
  end: () => Promise<void>
  reset: () => void
  requestPlacement: () => void
  rotateByPixels: (deltaX: number) => void
}

export interface ArController {
  phase: Ref<ArPhase>
  supported: Ref<boolean | null>
  supportIssue: Ref<ArSupportIssue>
  errorMessage: Ref<string | null>
  hasSurface: Ref<boolean>
  placed: Ref<boolean>
  anchorState: Ref<AnchorState>
  domOverlayActive: Ref<boolean>
  yaw: Ref<number>
  modelState: Ref<ModelState>
  modelError: Ref<string | null>
  registerRuntime: (runtime: ArRuntimeCommands | null) => void
  checkSupport: () => Promise<void>
  start: (overlayRoot: HTMLElement) => Promise<void>
  end: () => Promise<void>
  reset: () => void
  requestPlacement: () => void
  rotateByPixels: (deltaX: number) => void
}

const arControllerKey: InjectionKey<ArController> = Symbol('ArController')

export function createArController(): ArController {
  const runtime = shallowRef<ArRuntimeCommands | null>(null)

  const phase = ref<ArPhase>('checking')
  const supported = ref<boolean | null>(null)
  const supportIssue = ref<ArSupportIssue>(null)
  const errorMessage = ref<string | null>(null)
  const hasSurface = ref(false)
  const placed = ref(false)
  const anchorState = ref<AnchorState>('idle')
  const domOverlayActive = ref(false)
  const yaw = ref(0)
  const modelState = ref<ModelState>('idle')
  const modelError = ref<string | null>(null)

  const requireRuntime = (): ArRuntimeCommands => {
    if (!runtime.value) {
      throw new Error('The TresJS AR runtime is not ready yet.')
    }

    return runtime.value
  }

  return {
    phase,
    supported,
    supportIssue,
    errorMessage,
    hasSurface,
    placed,
    anchorState,
    domOverlayActive,
    yaw,
    modelState,
    modelError,

    registerRuntime(nextRuntime) {
      runtime.value = nextRuntime
    },

    checkSupport() {
      return requireRuntime().checkSupport()
    },

    start(overlayRoot) {
      return requireRuntime().start(overlayRoot)
    },

    end() {
      return requireRuntime().end()
    },

    reset() {
      requireRuntime().reset()
    },

    requestPlacement() {
      requireRuntime().requestPlacement()
    },

    rotateByPixels(deltaX) {
      requireRuntime().rotateByPixels(deltaX)
    },
  }
}

export function provideArController(controller: ArController): void {
  provide(arControllerKey, controller)
}

export function useArController(): ArController {
  const controller = inject(arControllerKey)

  if (!controller) {
    throw new Error('useArController() must be used below ArExperience.')
  }

  return controller
}
