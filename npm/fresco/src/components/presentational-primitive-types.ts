/** Semantic style choices for terminal alerts. */
export type AlertType = "info" | "success" | "warning" | "error";

/** Alert message, semantic style, title, icon visibility, and terminal colors. */
export interface AlertProps {
  /** Alert message */
  message: string;
  /** Alert type. @default "info" */
  type?: AlertType;
  /** Optional title override; absence uses the selected alert type's title. @default undefined */
  title?: string;
  /** Show icon. @default true */
  showIcon?: boolean;
  /** Border style. @default "rounded" */
  border?: "single" | "double" | "rounded" | "none";
}

/** Visual defaults for each alert type. */
export const alertConfigs: Record<AlertType, { icon: string; fg: string; title: string }> = {
  info: { icon: "ℹ", fg: "cyan", title: "Info" },
  success: { icon: "✓", fg: "green", title: "Success" },
  warning: { icon: "⚠", fg: "yellow", title: "Warning" },
  error: { icon: "✗", fg: "red", title: "Error" },
};

/** Presence state represented by an avatar status glyph. */
export type AvatarStatus = "online" | "offline" | "away" | "busy";

/** Name, initials, size, appearance, and optional presence state for an avatar. */
export interface AvatarProps {
  /** User name used to generate initials. @default undefined */
  name?: string;
  /** Custom initials; absence derives them from the name or renders two question marks. @default undefined */
  initials?: string;
  /** Avatar size. @default "md" */
  size?: "sm" | "md" | "lg";
  /** Background color. @default "blue" */
  bg?: string;
  /** Foreground color. @default "white" */
  fg?: string;
  /** Show border. @default true */
  border?: boolean;
  /** Status indicator. @default undefined */
  status?: AvatarStatus;
}

/** Foreground colors for avatar statuses. */
export const avatarStatusColors: Record<AvatarStatus, string> = {
  online: "green",
  offline: "gray",
  away: "yellow",
  busy: "red",
};

/** Glyphs for avatar statuses. */
export const avatarStatusIcons: Record<AvatarStatus, string> = {
  online: "●",
  offline: "○",
  away: "◐",
  busy: "⊘",
};

/** Stable identity and visible content for one navigation breadcrumb. */
export interface BreadcrumbItem {
  /** Stable item key */
  key: string;
  /** Visible label */
  label: string;
  /** Optional leading icon */
  icon?: string;
}

/** Breadcrumb items, separator, active-item color, and shared appearance. */
export interface BreadcrumbProps {
  /** Breadcrumb items */
  items: BreadcrumbItem[];
  /** Separator. @default " > " */
  separator?: string;
  /** Foreground color. @default "gray" */
  fg?: string;
  /** Active item foreground color. @default "white" */
  activeFg?: string;
  /** Separator foreground color. @default "gray" */
  separatorFg?: string;
}

/** Heading, footer, border, spacing, and appearance for a terminal content card. */
export interface CardProps {
  /** Card title. @default undefined */
  title?: string;
  /** Card subtitle. @default undefined */
  subtitle?: string;
  /** Footer text. @default undefined */
  footer?: string;
  /** Border style. @default "rounded" */
  border?: "single" | "double" | "rounded" | "heavy" | "none";
  /** Padding. @default 1 */
  padding?: number;
  /** Title foreground color. @default "white" */
  titleFg?: string;
  /** Border foreground color. @default undefined */
  borderFg?: string;
  /** Background color. @default undefined */
  bg?: string;
}

/** Title, auxiliary content fallbacks, and terminal appearance for a header. */
export interface HeaderProps {
  /** Header title */
  title: string;
  /** Subtitle. @default undefined */
  subtitle?: string;
  /** Left fallback content. @default undefined */
  left?: string;
  /** Right fallback content. @default undefined */
  right?: string;
  /** Background color. @default undefined */
  bg?: string;
  /** Title foreground color. @default "white" */
  titleFg?: string;
  /** Subtitle foreground color. @default "gray" */
  subtitleFg?: string;
  /** Show a bottom border. @default false */
  borderBottom?: boolean;
}

/** Side of the anchor used to place a terminal tooltip. */
export type TooltipPosition = "top" | "bottom" | "left" | "right";

/** Tooltip text, visibility, placement, gap, and terminal appearance. */
export interface TooltipProps {
  /** Tooltip text */
  text: string;
  /** Whether the tooltip is visible. @default true */
  visible?: boolean;
  /** Tooltip position. @default "top" */
  position?: TooltipPosition;
  /** Gap in terminal cells between the anchor and tooltip. @default 0 */
  offset?: number;
  /** Border style. @default "rounded" */
  border?: "single" | "rounded" | "none";
  /** Background color. @default "white" */
  bg?: string;
  /** Foreground color. @default "black" */
  fg?: string;
}
