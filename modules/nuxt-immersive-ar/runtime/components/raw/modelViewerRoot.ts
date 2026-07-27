import {
  cloneVNode,
  defineComponent,
  h,
  mergeProps,
} from "vue";
import type {
  ComponentPublicInstance,
  PropType,
  Slots,
  VNode,
  VNodeChild,
} from "vue";

/** Props are private to the render bridge and never consume model-viewer attributes. */
interface ModelViewerRootProps {
  sourceSlots: Slots;
  onElement: (element: HTMLElement | null) => void;
}

/** Adds a native slot attribute to every top-level vnode from a Vue named slot. */
function assignNativeSlot(vnode: VNode, slotName: string): VNode {
  return cloneVNode(vnode, { slot: slotName });
}

/** Preserves the default slot and maps every named Vue slot to the same native slot name. */
function renderSlotChildren(slots: Slots): VNodeChild[] {
  const children: VNodeChild[] = [];

  for (const [slotName, slot] of Object.entries(slots)) {
    if (!slot) {
      continue;
    }

    const slotChildren = slot();

    if (slotName === "default") {
      children.push(...slotChildren);
      continue;
    }

    children.push(...slotChildren.map(vnode => assignNativeSlot(vnode, slotName)));
  }

  return children;
}

/**
 * Render bridge whose only DOM root is the actual model-viewer custom element.
 * Keeping it private ensures wrapper props cannot filter future element APIs.
 */
const ModelViewerRoot = defineComponent({
  name: "NuxtArModelViewerRoot",
  inheritAttrs: false,
  props: {
    sourceSlots: {
      type: Object as PropType<Slots>,
      required: true,
    },
    onElement: {
      type: Function as PropType<ModelViewerRootProps["onElement"]>,
      required: true,
    },
  },
  setup(props, { attrs }) {
    /** Captures only the real custom element, never a Vue component proxy. */
    function setElement(value: Element | ComponentPublicInstance | null): void {
      props.onElement(value instanceof HTMLElement ? value : null);
    }

    return () => {
      const rootProps = mergeProps(attrs, { ref: setElement });

      return h(
        "model-viewer",
        rootProps,
        renderSlotChildren(props.sourceSlots),
      );
    };
  },
});

export { ModelViewerRoot };
