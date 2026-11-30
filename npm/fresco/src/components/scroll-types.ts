import type {
  VirtualScrollAlignment,
  VirtualViewportRange,
} from "../composables/useVirtualViewport.js";

/** Slot state exposed for one retained ScrollBox item. */
export interface ScrollBoxItemSlot extends VirtualViewportRange {
  index: number;
  visible: boolean;
}

/** Public ScrollBox props for a bounded vertical viewport. */
export interface ScrollBoxProps {
  /** Total logical row count. */
  itemCount: number;
  /** Maximum visible row count. */
  viewportSize: number;
  /** Controlled offset; absence starts the internal viewport at zero. @default undefined */
  modelValue?: number;
  /** Retained rows on each side of the visible range. @default 2 */
  overscan?: number;
  /** Whether this viewport owns keyboard input. @default false */
  focused?: boolean;
  /** Whether to ignore keyboard and pointer interaction. @default false */
  disabled?: boolean;
  /** Requested rows per wheel event, normalized to a positive safe integer. @default 3 */
  wheelStep?: number;
  /** Whether to render the viewport indicator. @default true */
  showScrollbar?: boolean;
  /** Whether new rows keep a viewport already at the end pinned there. @default false */
  followOutput?: boolean;
  /** Indicator track glyph. @default "│" */
  scrollbarTrack?: string;
  /** Indicator thumb glyph. @default "█" */
  scrollbarThumb?: string;
}

/** Imperative methods exposed through a ScrollBox template ref. */
export interface ScrollBoxExposed {
  scrollTo(offset: number): boolean;
  scrollBy(delta: number): boolean;
  scrollIntoView(index: number, alignment?: VirtualScrollAlignment): boolean;
  range(): VirtualViewportRange;
}

/** ScrollBar layout axis. */
export type ScrollBarOrientation = "vertical" | "horizontal";

/** Public ScrollBar props for a bounded viewport indicator. */
export interface ScrollBarProps {
  /** Total logical item count. */
  itemCount: number;
  /** Visible item count. */
  viewportSize: number;
  /** Current viewport offset. */
  offset: number;
  /** Indicator length; absence uses the viewport size. @default undefined */
  length?: number;
  /** Indicator layout axis. @default "vertical" */
  orientation?: ScrollBarOrientation;
  /** Indicator track glyph. @default "│" */
  track?: string;
  /** Indicator thumb glyph. @default "█" */
  thumb?: string;
  /** Track foreground color. @default undefined */
  fg?: string;
  /** Thumb foreground color. @default undefined */
  thumbFg?: string;
  /** Prevent pointer interaction while retaining the visual indicator. @default false */
  disabled?: boolean;
}
