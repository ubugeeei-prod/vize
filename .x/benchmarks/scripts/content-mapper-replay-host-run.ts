/** Fresh-process TypeScript samples; setup and evidence I/O stay outside the timed wall. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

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

const within = (root: string, path: string): boolean => {
  const fromRoot = relative(root, path);
  return (
    fromRoot === "" ||
    (!isAbsolute(fromRoot) && fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`))
  );
};

/** Resolve new output paths through their deepest existing physical ancestor. */
function physicalStoragePath(path: string): string {
  let ancestor = resolve(path);
  const tail: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(ancestor), ...tail);
    } catch (error) {
      if (lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new Error("unresolved symbolic link in cache evidence; timing withheld", {
          cause: error,
        });
      }
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || dirname(ancestor) === ancestor)
        throw error;
      tail.unshift(basename(ancestor));
      ancestor = dirname(ancestor);
    }
  }
}

function requireExternalStorage(corpusRoot: string, path: string): void {
  if (within(corpusRoot, path)) {
    throw new Error("cache evidence must be outside the physical corpus root; timing withheld");
  }
}

/**
 * Spawn through exit with empty application caches and no Node compile cache.
 * The OS page cache is not evicted: this is application-cache cold, not disk cold.
 * Raw output and cache evidence survive an invalid sample; no timing is written here.
 * `corpusRoot` must bind the complete prepared replay tree containing its selected
 * configs. Arbitrary batch/reference graphs need their own authoritative root set.
 * Cache fields describe configured policy and physical bounds, not observed native hits.
 */
export function runColdHost(
  command: string,
  args: string[],
  cwd: string,
  evidence: string,
  corpusRoot: string,
): { result: HostResult; wallMs: number; identity: HostIdentity; receipt: string } {
  const physicalCorpus = realpathSync(corpusRoot);
  const physicalProject = realpathSync(cwd);
  if (!within(physicalCorpus, physicalProject)) {
    throw new Error("host project must be inside the bound physical corpus root");
  }
  const physicalEvidence = physicalStoragePath(evidence);
  // Canon refuses configured cache/temp roots inside its project and can
  // fall back to a shared sibling. Reject the layout rather than infer cold
  // storage merely because a child received fresh environment variables.
  requireExternalStorage(physicalCorpus, physicalEvidence);
  mkdirSync(physicalEvidence, { recursive: true });
  requireExternalStorage(physicalCorpus, realpathSync(physicalEvidence));
  const root = realpathSync(mkdtempSync(join(physicalEvidence, "sample-")));
  requireExternalStorage(physicalCorpus, root);
  const directories = {
    canon: join(root, "canon"),
    cache: join(root, "cache"),
    tmp: join(root, "tmp"),
  };
  for (const dir of Object.values(directories)) {
    mkdirSync(dir);
    requireExternalStorage(physicalCorpus, realpathSync(dir));
  }
  const initialFiles = Object.values(directories).reduce((count, dir) => count + filesIn(dir), 0);
  if (initialFiles !== 0) throw new Error("host sample cache roots are not empty");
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
      physicalCorpus,
      physicalProject,
      physicalEvidence,
      initialFiles,
      finalFiles: Object.fromEntries(
        Object.entries(directories).map(([key, dir]) => [key, filesIn(dir)]),
      ),
      nodeCompileCacheDisabled: true,
      configCacheDisabled: true,
      osPageCacheEvicted: false,
      receiverCacheUseObserved: false,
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
