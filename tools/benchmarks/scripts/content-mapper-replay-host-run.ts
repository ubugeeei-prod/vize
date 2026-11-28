/** Fresh-process TypeScript samples; setup and evidence I/O stay outside the timed wall. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { parseHostRun, type HostResult } from "./typecheck-corpus-pair-parse.ts";

export type HostIdentity = { status: number | null; fingerprint: string };

/** Compare within the same host and corpus, across every mapper and replicate. */
export function requireHostIdentity(actual: HostIdentity, expected?: HostIdentity): void {
  if (
    expected &&
    (actual.status !== expected.status || actual.fingerprint !== expected.fingerprint)
  ) {
    throw new Error("host exit status or exact diagnostic fingerprint changed; timing withheld");
  }
}

const filesIn = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce(
    (count, entry) => count + (entry.isDirectory() ? filesIn(join(dir, entry.name)) : 1),
    0,
  );

/**
 * Spawn through exit with empty application caches and no Node compile cache.
 * The OS page cache is not evicted: this is application-cache cold, not disk cold.
 * Raw output and cache evidence survive an invalid sample; no timing is written here.
 */
export function runColdHost(
  command: string,
  args: string[],
  cwd: string,
  evidence: string,
): { result: HostResult; wallMs: number; identity: HostIdentity; receipt: string } {
  mkdirSync(evidence, { recursive: true });
  const root = mkdtempSync(join(evidence, "sample-"));
  const directories = {
    canon: join(root, "canon"),
    cache: join(root, "cache"),
    tmp: join(root, "tmp"),
  };
  for (const dir of Object.values(directories)) mkdirSync(dir);
  const env = { ...process.env };
  delete env.NODE_COMPILE_CACHE;
  Object.assign(env, {
    VIZE_CANON_CACHE_ROOT: directories.canon,
    XDG_CACHE_HOME: directories.cache,
    TMPDIR: directories.tmp,
    TMP: directories.tmp,
    TEMP: directories.tmp,
    NODE_DISABLE_COMPILE_CACHE: "1",
    VIZE_CONFIG_CACHE: "0",
  });
  const start = performance.now();
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    timeout: 300_000,
  });
  const wallMs = performance.now() - start;
  const output = {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
  writeFileSync(join(root, "stdout.txt"), output.stdout);
  writeFileSync(join(root, "stderr.txt"), output.stderr);
  const receipt = join(root, "receipt.json");
  const record = {
    schema: 1,
    command,
    args,
    cwd,
    freshProcess: true,
    cache: {
      directories,
      initialFiles: 0,
      finalFiles: Object.fromEntries(
        Object.entries(directories).map(([key, dir]) => [key, filesIn(dir)]),
      ),
      nodeCompileCacheDisabled: true,
      configCacheDisabled: true,
      osPageCacheEvicted: false,
    },
    status: result.status,
    signal: result.signal,
    spawnError: result.error?.message ?? null,
    outputSha256: createHash("sha256")
      .update(output.stdout)
      .update("\0")
      .update(output.stderr)
      .digest("hex"),
  };
  writeFileSync(receipt, `${JSON.stringify(record, null, 2)}\n`);
  if (result.error)
    throw new Error(`host spawn failed; evidence: ${receipt}`, { cause: result.error });
  try {
    const parsed = parseHostRun(output, cwd);
    const identity = { status: result.status, fingerprint: parsed.fingerprint };
    writeFileSync(receipt, `${JSON.stringify({ ...record, identity }, null, 2)}\n`);
    return { result: output, wallMs, identity, receipt };
  } catch (cause) {
    throw new Error(`invalid host sample; timing withheld; evidence: ${receipt}`, { cause });
  }
}
