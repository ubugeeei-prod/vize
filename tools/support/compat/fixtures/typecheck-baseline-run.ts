import { runTypecheckCommand } from "./typecheck-command-runner.ts";

export interface VueTscBaseline {
  readonly durationMs: number;
  readonly exitCode: number;
  readonly output: string;
  readonly stderr: string;
  readonly stdout: string;
}

export async function runVueTscBaseline({
  vueTsc,
  args,
  cwd,
  timeoutMs,
  label,
}: {
  readonly vueTsc: { readonly path: string };
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly label: string;
}): Promise<VueTscBaseline> {
  const startedAt = Date.now();
  const result = await runTypecheckCommand(vueTsc.path, args, {
    cwd,
    env: { ...process.env, LANG: "C", LC_ALL: "C" },
    maxBuffer: 1024 * 1024 * 1024,
    timeoutMs,
  });
  const durationMs = Date.now() - startedAt;
  if (result.error != null) {
    throw new Error(`${label} failed to run: ${errorMessage(result.error)}`);
  }
  if (result.status === null || ![0, 1, 2].includes(result.status)) {
    throw new Error(`${label} exited with unsupported status ${result.status}`);
  }
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    durationMs,
    exitCode: result.status,
    output: `${stdout}\n${stderr}`,
    stderr,
    stdout,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
