export const labels = ["base", "head", "base-twin", "head-twin"] as const;
export type Label = (typeof labels)[number];
export const scenarios = ["restore", "close", "simple", "siginfo", "ignore", "default"] as const;
export type Scenario = (typeof scenarios)[number];
export const batch = 16_384;
export const order: Label[] = Array.from(
  { length: 4 },
  () =>
    ["base", "head", "head-twin", "base-twin", "head-twin", "base-twin", "base", "head"] as Label[],
).flat();
export const resets = [
  "\x1b[?1006l",
  "\x1b[?1015l",
  "\x1b[?1003l",
  "\x1b[?1002l",
  "\x1b[?1000l",
  "\x1b[?2004l",
  "\x1b[?1049l",
  "\x1b[0 q",
  "\x1b[?25h",
].join("");
