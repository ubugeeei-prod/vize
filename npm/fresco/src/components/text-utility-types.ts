/** Public props for the Newline component. */
export interface NewlineProps {
  /** Number of newline characters to insert. @default 1 */
  count?: number;
}

/** Public props for the Transform component. */
export interface TransformProps {
  /** Nonempty replacement text in screen-reader mode; absence keeps transformed slot text. @default undefined */
  accessibilityLabel?: string;
  /** Transform each rendered line. */
  transform: (children: string, index: number) => string;
}
