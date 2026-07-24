export {}

declare global {
  interface XRDOMOverlayInit {
    root: Element
  }

  interface XRDOMOverlayState {
    type: 'screen' | 'floating' | 'head-locked'
  }

  interface XRSessionInit {
    domOverlay?: XRDOMOverlayInit
  }

  interface XRSession {
    readonly domOverlayState?: XRDOMOverlayState | null
  }

  interface HTMLElementEventMap {
    beforexrselect: XRSessionEvent
  }

  interface GlobalEventHandlersEventMap {
    beforexrselect: XRSessionEvent
  }
}
