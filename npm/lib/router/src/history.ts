/** Runtime-independent history ports for explicit router ownership. */

/** One browser-style history traversal. */
export interface HistoryChange {
  readonly href: string;
  readonly delta: number;
}

/** A synchronous history boundary; the router owns loader and guard scheduling. */
export interface RouterHistory {
  readonly current: () => string;
  readonly push: (href: string) => void;
  readonly replace: (href: string) => void;
  readonly go: (delta: number) => void;
  readonly listen: (listener: (change: HistoryChange) => void) => () => void;
  readonly dispose: () => void;
}
