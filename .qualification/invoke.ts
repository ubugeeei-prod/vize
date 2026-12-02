import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import {
  withObservationCache,
  OBSERVATION_CACHE_POLICY,
} from "../tools/benchmarks/scripts/pr-performance-invocation-cache.ts";
import { sha } from "./types.ts";
import { object } from "./schema.ts";
import { assertNativeOutcome, negativeReceipt, type NegativeScope } from "./scoped-status.ts";
export type Packet = { status: number; stdout: string; stderr: string };
export type NativeSample = { nanos: number; peakRssKiB: number; packet: Packet; receipt: string };
export const SAFE_ENV_KEYS = [
  "NO_COLOR",
  "VIZE_BENCH",
  "LC_ALL",
  "LANG",
  "PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "XDG_CACHE_HOME",
  "GOMAXPROCS",
  "RAYON_NUM_THREADS",
] as const;
export function invoke(options: {
  binary: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  owner: string;
  checkWitness?: boolean;
  negativeOutcome?: NegativeScope;
}): NativeSample {
  assert.equal(existsSync(options.owner), false, "fresh raw owner");
  mkdirSync(options.owner, { recursive: true });
  const allowed = new Set<string>(SAFE_ENV_KEYS);
  for (const [key, value] of Object.entries(options.env)) {
    assert(allowed.has(key), `unapproved invocation env key: ${key}`);
    assert(typeof value === "string");
  }
  assert.equal(options.env.HOME, process.env.HOME, "preserve HOME");
  return withObservationCache(options.cwd, (cache) => {
    const before = Object.fromEntries(
      [...new Set(Object.values(cache.env))].map((root) => [root, readdirSync(root)]),
    );
    assert(Object.values(before).every((entries) => entries.length === 0));
    const env = { ...options.env, ...cache.env };
    const rss = path.join(options.owner, "gnu-time.txt");
    const startedAt = new Date().toISOString();
    const supervisorArgs = [
      "-f",
      "%M",
      "-o",
      rss,
      "/usr/bin/timeout",
      "--signal=TERM",
      "--kill-after=2s",
      "120s",
      options.binary,
      ...options.args,
    ];
    const start = process.hrtime.bigint();
    const run = spawnSync("/usr/bin/time", supervisorArgs, {
      cwd: options.cwd,
      env,
      maxBuffer: 128 * 1024 * 1024,
      timeout: 125000,
      killSignal: "SIGKILL",
    });
    const nanos = Number(process.hrtime.bigint() - start);
    const nativeError = run.error?.message ?? null;
    const stdout = run.stdout ?? Buffer.alloc(0),
      stderr = run.stderr ?? Buffer.alloc(0);
    // Preserve byte output before checking exit/signal/error, parsing or decoding.
    writeFileSync(path.join(options.owner, "stdout.bin"), stdout);
    writeFileSync(path.join(options.owner, "stderr.bin"), stderr);
    const files: {
      root: string;
      path: string;
      bytes: number;
      sha256: string;
      key: string | null;
    }[] = [];
    let captureError: string | null = null;
    try {
      if (options.checkWitness)
        for (const [name, root] of Object.entries(cache.env).filter(([name]) =>
          ["VIZE_CANON_CACHE_ROOT", "XDG_CACHE_HOME", "TMPDIR"].includes(name),
        )) {
          const walk = (directory: string): void => {
            for (const entry of readdirSync(directory).sort()) {
              const file = path.join(directory, entry),
                info = lstatSync(file);
              if (info.isSymbolicLink()) continue;
              if (info.isDirectory()) walk(file);
              else if (info.isFile() && entry.endsWith(".tsbuildinfo")) {
                const bytes = readFileSync(file),
                  local = path.relative(root, file),
                  target = path.join(options.owner, "cache-files", name, local);
                mkdirSync(path.dirname(target), { recursive: true });
                writeFileSync(target, bytes);
                let key: string | null = null;
                if (entry.endsWith(".receipt.tsbuildinfo")) {
                  const value: unknown = JSON.parse(bytes.toString("utf8"));
                  assert(object(value) && typeof value.key === "string" && value.key.length > 0);
                  key = value.key;
                }
                files.push({
                  root: name,
                  path: local,
                  bytes: bytes.length,
                  sha256: sha(bytes),
                  key,
                });
              }
            }
          };
          walk(root);
        }
    } catch (error: unknown) {
      captureError = error instanceof Error ? error.message : String(error);
    }
    const rssRaw = existsSync(rss) ? readFileSync(rss, "utf8") : null;
    const last = rssRaw?.trimEnd().split("\n").at(-1);
    const peakRssKiB = last && /^\d+$/u.test(last) ? Number(last) : null;
    const receipt = path.join(options.owner, "invocation.json");
    writeFileSync(
      receipt,
      JSON.stringify(
        {
          startedAt,
          nanos,
          peakRssKiB,
          command: { executable: options.binary, args: options.args, cwd: options.cwd, env },
          supervisor: { executable: "/usr/bin/time", args: supervisorArgs, timeoutMs: 125000 },
          child: { status: run.status, signal: run.signal, error: nativeError },
          declaredNegativeOutcome: options.negativeOutcome
            ? negativeReceipt(options.negativeOutcome)
            : null,
          stdoutSha256: sha(stdout),
          stderrSha256: sha(stderr),
          cache: {
            policy: OBSERVATION_CACHE_POLICY,
            root: cache.root,
            cwdPhysical: cache.cwdPhysical,
            roots: cache.env,
            emptyBefore: true,
            before,
            files,
            captureError,
          },
          timingScope:
            "direct native CLI under GNU time and process-group timeout; cache roots created before timer; output/cache/declared-negative-input witness IO after timer; OS page cache not excluded",
        },
        null,
        2,
      ) + "\n",
    );
    // Failure evidence is now durable, including native cache bytes and verdict.
    assert.equal(run.error, undefined);
    assert.equal(run.signal, null);
    assertNativeOutcome(
      {
        binary: options.binary,
        args: options.args,
        cwd: options.cwd,
        noColor: options.env.NO_COLOR,
      },
      { status: run.status, signal: run.signal, error: nativeError, stdout, stderr },
      options.negativeOutcome,
    );
    assert(run.status !== null);
    assert.equal(captureError, null);
    assert(peakRssKiB !== null && Number.isSafeInteger(peakRssKiB) && peakRssKiB > 0);
    if (options.checkWitness) {
      assert(
        files.some((file) => file.key !== null),
        "actual native receipt required",
      );
      assert(
        files.some((file) => file.key === null),
        "actual native build info required",
      );
    }
    const decode = new TextDecoder("utf-8", { fatal: true });
    return {
      nanos,
      peakRssKiB,
      packet: { status: run.status, stdout: decode.decode(stdout), stderr: decode.decode(stderr) },
      receipt,
    };
  });
}
