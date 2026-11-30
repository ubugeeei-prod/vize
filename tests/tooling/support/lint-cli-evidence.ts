/** A fixture file whose bytes its source manifest pins. */
export interface PinnedBytes {
  readonly bytes: number;
  readonly sha256: string;
}

export interface PinnedInput extends PinnedBytes {
  readonly file: string;
  readonly path: string;
}

/** One retained `vize` invocation. */
export interface CliCapture {
  readonly args: readonly string[];
  readonly status: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly error: { readonly name: string; readonly message: string } | null;
  readonly stdout: string;
  readonly stderr: string;
}
