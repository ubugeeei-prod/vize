import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

interface SfcDiagnostic {
  readonly rule?: unknown;
  readonly severity?: unknown;
  readonly message?: unknown;
  readonly location?: {
    readonly start?: {
      readonly line?: unknown;
      readonly column?: unknown;
    };
  };
}

interface SfcLintResult {
  readonly diagnostics?: unknown;
}

/** One SFC and the diagnostics produced for it. */
export interface LintedFile {
  readonly filename: string;
  readonly diagnostics: readonly SfcDiagnostic[];
}

/** Native SFC lint entry point supplied by the consuming workspace package. */
export interface SfcLintFunction {
  (
    source: string,
    options: {
      readonly filename: string;
      readonly preset: "opinionated";
      readonly typeAware: true;
      readonly helpLevel: "short";
    },
  ): unknown;
}

/**
 * Lint SFC sources with Vize's strict opinionated preset.
 *
 * Diagnostics are reported in stable path order so CI logs and automated
 * tooling can compare results without depending on filesystem traversal order.
 *
 * @param lint Native Vize SFC lint function.
 * @param sourceRoots Directories containing SFC sources.
 * @default "src"
 * @param shard Lint only every `total`th file, starting at zero-based `index`.
 */
export async function lintSfcFiles(
  lint: SfcLintFunction,
  sourceRoots: string | readonly string[] = "src",
  shard: { readonly index: number; readonly total: number } = { index: 0, total: 1 },
): Promise<readonly LintedFile[]> {
  const roots = typeof sourceRoots === "string" ? [sourceRoots] : sourceRoots;
  const discovered = await Promise.all(roots.map((root) => collectVueFiles(path.resolve(root))));
  const sorted = [...new Set(discovered.flat())].sort();
  const files = sorted.filter((_, position) => position % shard.total === shard.index);
  const results: LintedFile[] = [];

  for (const filename of files) {
    const source = await readFile(filename, "utf8");
    const raw = lint(source, {
      filename,
      preset: "opinionated",
      typeAware: true,
      helpLevel: "short",
    }) as SfcLintResult;
    const diagnostics = Array.isArray(raw.diagnostics)
      ? raw.diagnostics.filter(isSfcDiagnostic)
      : [];
    results.push({
      filename: path.relative(process.cwd(), filename),
      diagnostics,
    });
  }

  return results;
}

/**
 * Render Vize diagnostics for terminals and continuous integration.
 *
 * @param results Results returned by {@link lintSfcFiles}.
 * @returns A newline-delimited report; an empty string means a clean run.
 */
export function formatSfcLintResults(results: readonly LintedFile[]): string {
  return results
    .flatMap(({ filename, diagnostics }) =>
      diagnostics.map((diagnostic) => {
        const line = numberOrFallback(diagnostic.location?.start?.line, 1);
        const column = numberOrFallback(diagnostic.location?.start?.column, 1);
        const severity = diagnostic.severity === "warning" ? "warning" : "error";
        const rule = stringOrFallback(diagnostic.rule, "vize/sfc");
        const message = stringOrFallback(diagnostic.message, "Vize SFC lint diagnostic");
        return `${filename}:${line}:${column} ${severity} ${rule} ${message}`;
      }),
    )
    .join("\n");
}

const shardVariable = "VIZE_UI_SFC_LINT_SHARD";

/**
 * Retain exactly Node's already-captured UTF8 stderr, including unknown text.
 * Bytes before Node's UTF8 decoding are unavailable; do not change encoding or
 * maxBuffer to pretend otherwise. Observation cannot replace a child outcome.
 */
export async function retainCapturedWorkerStderr<T>(
  operation: Promise<T>,
  retain: (value: string) => void = (value) => {
    process.stderr.write(value);
  },
): Promise<T> {
  let result: T;
  try {
    result = await operation;
  } catch (error) {
    forwardCapturedStderr(error, retain);
    throw error;
  }
  forwardCapturedStderr(result, retain);
  return result;
}

function forwardCapturedStderr(value: unknown, retain: (value: string) => void): void {
  try {
    if (typeof value === "object" && value !== null && "stderr" in value) {
      const captured = value.stderr;
      if (typeof captured === "string") retain(captured);
    }
  } catch {
    // A missing/hostile field or failed diagnostic sink is not a child failure.
  }
}

/**
 * Divide the machine's Go CPU budget across the existing Node workers.
 *
 * @param environment Parent environment, including any explicit Go tuning.
 * @param index Zero-based worker index.
 * @param total Number of workers actually launched.
 * @param parallelism CPUs available to the parent process.
 */
export function sfcLintWorkerEnvironment(
  environment: NodeJS.ProcessEnv,
  index: number,
  total: number,
  parallelism: number,
): NodeJS.ProcessEnv {
  return {
    ...environment,
    [shardVariable]: `${index}/${total}`,
    // Each native TypeScript process otherwise uses the whole machine while
    // the other shards start equally wide runtimes. Preserve caller tuning.
    GOMAXPROCS: environment.GOMAXPROCS ?? String(Math.max(1, Math.floor(parallelism / total))),
  };
}

// Each file's type-aware lint is synchronous and mostly waits on Corsa, so the
// CLI re-runs its own script over disjoint shards and merges them in path order.
async function lintInShards(): Promise<readonly LintedFile[]> {
  const parallelism = availableParallelism();
  const total = Math.min(8, parallelism);
  const shards = await Promise.all(
    Array.from({ length: total }, async (_, index) => {
      const { stdout } = await retainCapturedWorkerStderr(
        promisify(execFile)(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
          env: sfcLintWorkerEnvironment(process.env, index, total, parallelism),
          maxBuffer: 256 * 1024 * 1024,
        }),
      );
      return JSON.parse(stdout) as LintedFile[];
    }),
  );
  return shards.flat().sort((left, right) => (left.filename < right.filename ? -1 : 1));
}

/**
 * Run the shared SFC gate and set a failing process status for any diagnostic.
 *
 * @param lint Native Vize SFC lint function.
 * @param sourceRoots Directories containing SFC sources.
 * @default "src"
 */
export async function runSfcLintCli(
  lint: SfcLintFunction,
  sourceRoots: string | readonly string[] = "src",
): Promise<void> {
  const shard = /^(\d+)\/(\d+)$/.exec(process.env[shardVariable] ?? "");
  if (shard) {
    const [index, total] = [Number(shard[1]), Number(shard[2])];
    process.stdout.write(JSON.stringify(await lintSfcFiles(lint, sourceRoots, { index, total })));
    return;
  }
  const results = await lintInShards();
  const report = formatSfcLintResults(results);
  if (report) process.stderr.write(`${report}\n`);
  if (results.some((result) => result.diagnostics.length > 0)) process.exitCode = 1;
}

async function collectVueFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name === "examples") continue;
    if (entry.isDirectory()) {
      files.push(...(await collectVueFiles(filename)));
    } else if (entry.isFile() && entry.name.endsWith(".vue")) {
      files.push(filename);
    }
  }
  return files;
}

function isSfcDiagnostic(value: unknown): value is SfcDiagnostic {
  return typeof value === "object" && value !== null;
}

function numberOrFallback(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOrFallback(value: unknown, fallback: string): string {
  return typeof value === "string" && value.length > 0 ? value : fallback;
}
