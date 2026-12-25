export function tsrxResourceSkip(
  platform: string,
  timeAvailable: boolean,
  environment: Readonly<Record<string, string | undefined>>,
): string | false {
  if (platform !== "linux") return "GNU time resource capture is Linux-only";
  const qualification =
    environment.CI !== undefined ||
    environment.GITHUB_ACTIONS !== undefined ||
    environment.VIZE_OXLINT_NATIVE_CUSTODY !== undefined ||
    environment.VIZE_OXLINT_TSRX_CAPTURE !== undefined;
  if (!timeAvailable && !qualification)
    return "GNU time is unavailable; local resource capture is skipped";
  return false;
}
