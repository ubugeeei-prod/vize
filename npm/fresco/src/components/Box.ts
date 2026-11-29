/**
 * Box Component - Container with flexbox layout
 */

import { defineComponent, h, type PropType } from "vue";
import type { AriaRole, AriaState } from "../accessibility.js";
import { useIsScreenReaderEnabled } from "../composables/useIsScreenReaderEnabled.js";
import type {
  FrescoBorderStyle,
  FrescoCanonicalStyle,
  FrescoDimension,
  FrescoRenderStyle,
} from "../protocol.js";

/** Dimension shared with the canonical terminal layout protocol. */
export type DimensionValue = FrescoDimension;
/** Canonical border styles plus the round and bold compatibility names. */
export type BorderStyleName = FrescoBorderStyle | "round" | "bold";

/** Flex layout, spacing, border, appearance, and focus routing for a terminal box. */
export interface BoxProps extends FrescoCanonicalStyle {
  /** Logical useFocus target routed to this host node. @default undefined */
  focusId?: string;
  /** Padding X (left and right). @default undefined */
  paddingX?: number;
  /** Padding Y (top and bottom). @default undefined */
  paddingY?: number;
  /** Margin X (left and right). @default undefined */
  marginX?: number;
  /** Margin Y (top and bottom). @default undefined */
  marginY?: number;
  /** Border style (Fresco alias). @default undefined */
  border?: BorderStyleName;
  /** Border style (Ink alias). @default undefined */
  borderStyle?: BorderStyleName;
  /** Top edge flag accepted for Ink API parity; the border is drawn on every edge. @default false */
  borderTop?: boolean;
  /** Right edge flag accepted for Ink API parity; the border is drawn on every edge. @default false */
  borderRight?: boolean;
  /** Bottom edge flag accepted for Ink API parity; the border is drawn on every edge. @default false */
  borderBottom?: boolean;
  /** Left edge flag accepted for Ink API parity; the border is drawn on every edge. @default false */
  borderLeft?: boolean;
  /** Border color. @default undefined */
  borderColor?: string;
  /** Top border color. @default undefined */
  borderTopColor?: string;
  /** Right border color. @default undefined */
  borderRightColor?: string;
  /** Bottom border color. @default undefined */
  borderBottomColor?: string;
  /** Left border color. @default undefined */
  borderLeftColor?: string;
  /** Dim the border. @default false */
  borderDimColor?: boolean;
  /** Top border dimming accepted for Ink API parity. @default false */
  borderTopDimColor?: boolean;
  /** Right border dimming accepted for Ink API parity. @default false */
  borderRightDimColor?: boolean;
  /** Bottom border dimming accepted for Ink API parity. @default false */
  borderBottomDimColor?: boolean;
  /** Left border dimming accepted for Ink API parity. @default false */
  borderLeftDimColor?: boolean;
  /** Border background color. @default undefined */
  borderBackgroundColor?: string;
  /** Top border background accepted for Ink API parity. @default undefined */
  borderTopBackgroundColor?: string;
  /** Right border background accepted for Ink API parity. @default undefined */
  borderRightBackgroundColor?: string;
  /** Bottom border background accepted for Ink API parity. @default undefined */
  borderBottomBackgroundColor?: string;
  /** Left border background accepted for Ink API parity. @default undefined */
  borderLeftBackgroundColor?: string;
  /** Foreground color. @default undefined */
  fg?: string;
  /** Foreground color alias. @default undefined */
  color?: string;
  /** Background color. @default undefined */
  bg?: string;
  /** Ink-compatible background color. @default undefined */
  backgroundColor?: string;
  /** Accessibility label, accepted for Ink API parity. @default undefined */
  "aria-label"?: string;
  /** Hide from screen readers, accepted for Ink API parity. @default false */
  "aria-hidden"?: boolean;
  /** Accessibility role, accepted for Ink API parity. @default undefined */
  "aria-role"?: AriaRole;
  /** Accessibility state, accepted for Ink API parity. @default undefined */
  "aria-state"?: AriaState;
}

const dimensionProp = [Number, String] as PropType<DimensionValue>;

function normalizeBorderStyle(style: BorderStyleName | undefined): BorderStyleName | undefined {
  if (style === "round") return "rounded";
  if (style === "bold") return "heavy";
  return style;
}

/** Render a flex-layout container backed by a terminal box host node. */
export const Box = defineComponent({
  name: "Box",
  props: {
    display: String as PropType<BoxProps["display"]>,
    position: String as PropType<BoxProps["position"]>,
    top: dimensionProp,
    right: dimensionProp,
    bottom: dimensionProp,
    left: dimensionProp,
    flexDirection: String as PropType<BoxProps["flexDirection"]>,
    flexWrap: String as PropType<BoxProps["flexWrap"]>,
    justifyContent: String as PropType<BoxProps["justifyContent"]>,
    alignItems: String as PropType<BoxProps["alignItems"]>,
    alignSelf: String as PropType<BoxProps["alignSelf"]>,
    alignContent: String as PropType<BoxProps["alignContent"]>,
    flexGrow: Number,
    flexShrink: Number,
    flexBasis: dimensionProp,
    width: dimensionProp,
    height: dimensionProp,
    minWidth: dimensionProp,
    minHeight: dimensionProp,
    maxWidth: dimensionProp,
    maxHeight: dimensionProp,
    aspectRatio: Number,
    padding: Number,
    paddingX: Number,
    paddingY: Number,
    paddingTop: Number,
    paddingRight: Number,
    paddingBottom: Number,
    paddingLeft: Number,
    margin: Number,
    marginX: Number,
    marginY: Number,
    marginTop: Number,
    marginRight: Number,
    marginBottom: Number,
    marginLeft: Number,
    gap: Number,
    columnGap: Number,
    rowGap: Number,
    overflow: String as PropType<BoxProps["overflow"]>,
    overflowX: String as PropType<BoxProps["overflowX"]>,
    overflowY: String as PropType<BoxProps["overflowY"]>,
    focusId: String,
    border: String as PropType<BoxProps["border"]>,
    borderStyle: String as PropType<BoxProps["borderStyle"]>,
    borderTop: Boolean,
    borderRight: Boolean,
    borderBottom: Boolean,
    borderLeft: Boolean,
    borderColor: String,
    borderTopColor: String,
    borderRightColor: String,
    borderBottomColor: String,
    borderLeftColor: String,
    borderDimColor: Boolean,
    borderTopDimColor: Boolean,
    borderRightDimColor: Boolean,
    borderBottomDimColor: Boolean,
    borderLeftDimColor: Boolean,
    borderBackgroundColor: String,
    borderTopBackgroundColor: String,
    borderRightBackgroundColor: String,
    borderBottomBackgroundColor: String,
    borderLeftBackgroundColor: String,
    fg: String,
    color: String,
    bg: String,
    backgroundColor: String,
    // Declared camelCase so the runtime props object (which Vue camelizes)
    // matches these keys; templates and h() may still pass "aria-label" etc.
    ariaLabel: String,
    ariaHidden: Boolean,
    ariaRole: String as PropType<BoxProps["aria-role"]>,
    ariaState: Object as PropType<BoxProps["aria-state"]>,
  },
  setup(props, { slots }) {
    const isScreenReaderEnabled = useIsScreenReaderEnabled();

    return () => {
      if (isScreenReaderEnabled && props.ariaHidden) return null;

      const style: FrescoRenderStyle = {};

      if (props.display) style.display = props.display;
      if (props.position) style.position = props.position;
      if (props.top !== undefined) style.top = String(props.top);
      if (props.right !== undefined) style.right = String(props.right);
      if (props.bottom !== undefined) style.bottom = String(props.bottom);
      if (props.left !== undefined) style.left = String(props.left);

      if (props.flexDirection) style.flexDirection = props.flexDirection;
      if (props.flexWrap) style.flexWrap = props.flexWrap;
      if (props.justifyContent) style.justifyContent = props.justifyContent;
      if (props.alignItems) style.alignItems = props.alignItems;
      if (props.alignSelf) style.alignSelf = props.alignSelf;
      if (props.alignContent) style.alignContent = props.alignContent;
      if (props.flexGrow !== undefined) style.flexGrow = props.flexGrow;
      if (props.flexShrink !== undefined) style.flexShrink = props.flexShrink;
      if (props.flexBasis !== undefined) style.flexBasis = String(props.flexBasis);

      if (props.width !== undefined) style.width = String(props.width);
      if (props.height !== undefined) style.height = String(props.height);
      if (props.minWidth !== undefined) style.minWidth = String(props.minWidth);
      if (props.minHeight !== undefined) style.minHeight = String(props.minHeight);
      if (props.maxWidth !== undefined) style.maxWidth = String(props.maxWidth);
      if (props.maxHeight !== undefined) style.maxHeight = String(props.maxHeight);
      if (props.aspectRatio !== undefined) style.aspectRatio = props.aspectRatio;

      if (props.padding !== undefined) style.padding = props.padding;
      if (props.paddingTop !== undefined || props.paddingY !== undefined) {
        style.paddingTop = props.paddingTop ?? props.paddingY ?? props.padding;
      }
      if (props.paddingRight !== undefined || props.paddingX !== undefined) {
        style.paddingRight = props.paddingRight ?? props.paddingX ?? props.padding;
      }
      if (props.paddingBottom !== undefined || props.paddingY !== undefined) {
        style.paddingBottom = props.paddingBottom ?? props.paddingY ?? props.padding;
      }
      if (props.paddingLeft !== undefined || props.paddingX !== undefined) {
        style.paddingLeft = props.paddingLeft ?? props.paddingX ?? props.padding;
      }

      if (props.margin !== undefined) style.margin = props.margin;
      if (props.marginTop !== undefined || props.marginY !== undefined) {
        style.marginTop = props.marginTop ?? props.marginY ?? props.margin;
      }
      if (props.marginRight !== undefined || props.marginX !== undefined) {
        style.marginRight = props.marginRight ?? props.marginX ?? props.margin;
      }
      if (props.marginBottom !== undefined || props.marginY !== undefined) {
        style.marginBottom = props.marginBottom ?? props.marginY ?? props.margin;
      }
      if (props.marginLeft !== undefined || props.marginX !== undefined) {
        style.marginLeft = props.marginLeft ?? props.marginX ?? props.margin;
      }

      if (props.gap !== undefined) style.gap = props.gap;
      if (props.columnGap !== undefined) style.columnGap = props.columnGap;
      if (props.rowGap !== undefined) style.rowGap = props.rowGap;
      if (props.overflow) style.overflow = props.overflow;
      if (props.overflowX) style.overflowX = props.overflowX;
      if (props.overflowY) style.overflowY = props.overflowY;

      const children =
        isScreenReaderEnabled && props.ariaLabel
          ? [h("text", { text: props.ariaLabel })]
          : slots.default?.();

      return h(
        "box",
        {
          style,
          border: normalizeBorderStyle(props.borderStyle ?? props.border),
          borderColor: props.borderColor,
          borderTopColor: props.borderTopColor,
          borderRightColor: props.borderRightColor,
          borderBottomColor: props.borderBottomColor,
          borderLeftColor: props.borderLeftColor,
          borderDimColor: props.borderDimColor,
          borderBackgroundColor: props.borderBackgroundColor,
          fg: props.fg ?? props.color,
          bg: props.bg ?? props.backgroundColor,
          "aria-label": props.ariaLabel,
          "aria-hidden": props.ariaHidden,
          "aria-role": props.ariaRole,
          "aria-state": props.ariaState,
          focusId: props.focusId,
        },
        children,
      );
    };
  },
});
