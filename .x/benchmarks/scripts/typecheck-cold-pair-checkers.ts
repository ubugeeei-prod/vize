/** Explicit widths and the product's automatic program/worker budget. */
export type CheckerWidth = number | "auto";

export function parseCheckerWidth(value: string): CheckerWidth {
  if (value === "auto") return value;
  const width = Number(value);
  if (!Number.isInteger(width) || width < 1 || width > 64)
    throw new Error(`--checkers wants auto or an integer from 1 to 64, got ${value}`);
  return width;
}

export function assertCheckerEnvironment(width: CheckerWidth, env = process.env): void {
  if (width === "auto" && env.VIZE_CHECKERS !== undefined)
    throw new Error("automatic checker sizing requires VIZE_CHECKERS to be unset");
}

export function checkArguments(tsconfig: string, checker: string, width: CheckerWidth): string[] {
  return [
    "check",
    "--format",
    "json",
    "--quiet",
    "--tsconfig",
    tsconfig,
    "--corsa-path",
    checker,
    ...(width === "auto" ? [] : ["--checkers", String(width)]),
  ];
}
