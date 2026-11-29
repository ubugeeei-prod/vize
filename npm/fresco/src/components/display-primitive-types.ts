import type { FrescoStyle } from "../protocol.js";

/** Public props for the Static output component. */
export interface StaticProps<T = unknown> {
  /** Items to render. */
  items: T[];
  /** Optional container style. @default undefined */
  style?: FrescoStyle;
  /** Render item callback retained for Ink API parity. @default undefined */
  children?: (item: T, index: number) => unknown;
}

/** Public props for the terminal Link component. */
export interface LinkProps {
  /** Link text. */
  text: string;
  /** URL displayed alongside the text when requested. @default undefined */
  url?: string;
  /** Foreground color. @default "blue" */
  fg?: string;
  /** Whether to underline the link text. @default true */
  underline?: boolean;
  /** Whether to show the URL in parentheses. @default false */
  showUrl?: boolean;
}

/** Visual variant supported by Badge. */
export type BadgeVariant = "default" | "success" | "warning" | "error" | "info";

/** Public props for the Badge component. */
export interface BadgeProps {
  /** Badge text. */
  label: string;
  /** Badge variant. @default "default" */
  variant?: BadgeVariant;
  /** Custom foreground color that overrides the variant. @default undefined */
  fg?: string;
  /** Custom background color that overrides the variant. @default undefined */
  bg?: string;
  /** Whether to show a border. @default false */
  border?: boolean;
}

/** Default foreground and background colors for each Badge variant. */
export const badgeVariantColors: Record<BadgeVariant, { fg: string; bg?: string }> = {
  default: { fg: "white" },
  success: { fg: "green" },
  warning: { fg: "yellow" },
  error: { fg: "red" },
  info: { fg: "cyan" },
};

/** Built-in animation frame sets for Spinner. */
export const spinnerTypes = {
  dots: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
  dots2: ["⣾", "⣽", "⣻", "⢿", "⡿", "⣟", "⣯", "⣷"],
  line: ["-", "\\", "|", "/"],
  arc: ["◜", "◠", "◝", "◞", "◡", "◟"],
  circle: ["◐", "◓", "◑", "◒"],
  bounce: ["⠁", "⠂", "⠄", "⡀", "⢀", "⠠", "⠐", "⠈"],
  box: ["▖", "▘", "▝", "▗"],
  arrow: ["←", "↖", "↑", "↗", "→", "↘", "↓", "↙"],
  clock: ["🕛", "🕐", "🕑", "🕒", "🕓", "🕔", "🕕", "🕖", "🕗", "🕘", "🕙", "🕚"],
  moon: ["🌑", "🌒", "🌓", "🌔", "🌕", "🌖", "🌗", "🌘"],
  earth: ["🌍", "🌎", "🌏"],
} as const;

/** Name of a built-in Spinner frame set. */
export type SpinnerType = keyof typeof spinnerTypes;

/** Public props for the Spinner component. */
export interface SpinnerProps {
  /** Built-in frame set. @default "dots" */
  type?: SpinnerType;
  /** Custom animation frames; absence uses the selected built-in frame set. @default undefined */
  frames?: string[];
  /** Animation interval in milliseconds. @default 80 */
  interval?: number;
  /** Optional label rendered after the frame. @default undefined */
  label?: string;
  /** Foreground color. @default undefined */
  fg?: string;
}
