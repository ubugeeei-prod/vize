/** Exact legacy invocationSucceeded gate over the owned control's narrow outcome. */
export interface ControlOutcome {
  receipt: { error: string | null; signal: string | null; status: number | null };
  stderr: string;
}
// Copied unchanged from the frozen shared pr-performance-observation-evidence.ts
// invocationSucceeded body. Shared transport and cache lifetime are not reused.
export function controlInvocationSucceeded(run: ControlOutcome, allowOne: boolean): boolean {
  return (
    !run.receipt.error &&
    !run.receipt.signal &&
    (run.receipt.status === 0 || (allowOne && run.receipt.status === 1)) &&
    !/panicked at|unrecognized (?:option|subcommand)|unknown (?:option|argument)|unexpected argument|failed to (?:start|spawn|load|resolve)|error loading|invalid configuration|error formatting|format error|file\(s\) had errors|^Error:/imu.test(
      run.stderr,
    )
  );
}
