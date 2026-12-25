/** Public behavior and appearance contract for the Fresco Modal. */
export interface ModalProps {
  /** Whether the modal is visible and owns its focus scope. @default true */
  visible?: boolean;
  /** Modal title and default accessible label. @default undefined */
  title?: string;
  /** Modal width. @default "50%" */
  width?: number | string;
  /** Modal height. @default "auto" */
  height?: number | string;
  /** Border style. @default "rounded" */
  border?: "single" | "double" | "rounded" | "heavy";
  /** Title foreground color. @default "white" */
  titleFg?: string;
  /** Border foreground color. @default undefined */
  borderFg?: string;
  /** Background color. @default undefined */
  bg?: string;
  /** Stable focus boundary ID. @default A generated identifier */
  focusId?: string;
  /** Descendant focus ID selected when the modal opens. @default undefined */
  initialFocusId?: string;
  /** Constrain sequential and programmatic focus to modal descendants. @default true */
  trapFocus?: boolean;
  /** Restore the target focused before the modal opened. @default true */
  restoreFocus?: boolean;
  /** Emit close when Escape is pressed. @default true */
  closeOnEscape?: boolean;
  /** Accessible label when no visible title is suitable. @default undefined */
  accessibilityLabel?: string;
}
