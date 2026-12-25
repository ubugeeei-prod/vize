import type { SpawnOptionsWithoutStdio } from "node:child_process";

type CaptureOptions = SpawnOptionsWithoutStdio & {
  maxBuffer?: number;
  input?: string | Uint8Array;
};
export type ProjectCommandResult<Output extends string | Buffer> = {
  pid?: number;
  output: [null, Output, Output];
  stdout: Output;
  stderr: Output;
  status: number | null;
  signal: NodeJS.Signals | null;
  error?: Error & { code?: string };
};

export function captureProjectCommand(
  command: string,
  args: readonly string[],
  options: CaptureOptions & { encoding: BufferEncoding },
): Promise<ProjectCommandResult<string>>;
export function captureProjectCommand(
  command: string,
  args: readonly string[],
  options?: CaptureOptions & { encoding?: undefined },
): Promise<ProjectCommandResult<Buffer>>;
