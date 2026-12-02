/** Exact rewritten bytes and complete process verdicts over one frozen source corpus. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const git = (root: string, args: string[]) => {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    // The full tracked-path inventory exceeds Node's implicit 1 MiB pipe.
    maxBuffer: 16 * 1024 * 1024,
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const formatInputs =
  /\.(?:vue|html|js|jsx|ts|tsx|tsrx|mjs|cjs|mts|cts|json|jsonc|yaml|yml|md|markdown|css|scss|sass|less|styl)$/;

// Diagnostics from parallel file formatting may arrive in a different order.
// Compare a multiset of complete lines, retaining duplicates, blank lines and
// invalid UTF-8. Only the two fresh physical corpus prefixes are normalized.
function canonicalLines(bytes: Buffer, root: string): Buffer {
  const needle = Buffer.from(root);
  const parts: Buffer[] = [];
  let at = 0;
  for (let found = bytes.indexOf(needle, at); found >= 0; found = bytes.indexOf(needle, at)) {
    parts.push(bytes.subarray(at, found), Buffer.from("<corpus>"));
    at = found + needle.length;
  }
  parts.push(bytes.subarray(at));
  const normalized = Buffer.concat(parts);
  const lines: Buffer[] = [];
  at = 0;
  for (let found = normalized.indexOf(10, at); found >= 0; found = normalized.indexOf(10, at)) {
    lines.push(normalized.subarray(at, found));
    at = found + 1;
  }
  lines.push(normalized.subarray(at));
  return Buffer.concat(
    lines
      .sort((left, right) => Buffer.compare(left, right))
      .flatMap((line) => [line, Buffer.from([10])]),
  );
}

export function compareGlyphSource(options: {
  sourceRoot: string;
  baseBinary: string;
  headBinary: string;
  baseSha: string;
  headSha: string;
  output: string;
}) {
  const sourceRoot = resolve(options.sourceRoot);
  const sourceSha = git(sourceRoot, ["rev-parse", "HEAD"]).trim();
  assert.equal(sourceSha, options.headSha, "corpus belongs to the exact authored head");
  assert.equal(git(sourceRoot, ["status", "--porcelain", "--untracked-files=no"]), "");
  const files = git(sourceRoot, ["ls-files", "-z"])
    .split("\0")
    .filter((file) => formatInputs.test(file))
    .sort();
  assert(files.length > 0, "empty source corpora cannot establish formatter parity");
  const workspace = mkdtempSync(join(tmpdir(), "vize-glyph-source-parity-"));
  const roots = { base: join(workspace, "base"), head: join(workspace, "head") };
  const inputs = files.map((file) => ({
    file,
    sha256: hash(readFileSync(join(sourceRoot, file))),
  }));
  const binaries = {
    base: resolve(options.baseBinary),
    head: resolve(options.headBinary),
  };
  const observe = (role: "base" | "head") => {
    const argv = ["fmt", "--no-config", "--write", roots[role]];
    const result = spawnSync(binaries[role], argv, {
      cwd: sourceRoot,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      timeout: 120_000,
      maxBuffer: 128 * 1024 * 1024,
    });
    const stream = (bytes: Buffer | null) => ({
      base64: Buffer.from(bytes ?? []).toString("base64"),
      sha256: hash(bytes ?? Buffer.alloc(0)),
      canonicalSha256: hash(canonicalLines(bytes ?? Buffer.alloc(0), roots[role])),
    });
    return {
      binary: binaries[role],
      binarySha256: hash(readFileSync(binaries[role])),
      argv,
      status: result.status,
      signal: result.signal,
      error: result.error?.message ?? null,
      stdout: stream(result.stdout),
      stderr: stream(result.stderr),
    };
  };
  try {
    for (const root of Object.values(roots))
      for (const file of files) {
        const target = join(root, file);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(join(sourceRoot, file), target);
      }
    const base = observe("base");
    const head = observe("head");
    const rows = inputs.map((input) => ({
      ...input,
      baseSha256: hash(readFileSync(join(roots.base, input.file))),
      headSha256: hash(readFileSync(join(roots.head, input.file))),
    }));
    const sourceUnchanged = inputs.every(
      (input) => hash(readFileSync(join(sourceRoot, input.file))) === input.sha256,
    );
    const report = {
      schema: "vize.glyph-source-parity",
      version: 1,
      baseSha: options.baseSha,
      headSha: options.headSha,
      corpusSourceSha: sourceSha,
      methodology: "same tracked source bytes; no config; complete write results and verdicts",
      stderrComparison: "multiset of byte-exact lines; physical corpus prefix normalized",
      sourceUnchanged,
      files: rows.length,
      changedFiles: rows.filter((row) => row.baseSha256 !== row.sha256).length,
      mismatches: rows.filter((row) => row.baseSha256 !== row.headSha256),
      base,
      head,
      rows,
    };
    mkdirSync(dirname(resolve(options.output)), { recursive: true });
    writeFileSync(options.output, JSON.stringify(report, null, 2) + "\n");
    assert(sourceUnchanged, "the immutable source corpus must remain unchanged");
    for (const result of [base, head]) {
      assert.equal(result.error, null, "process errors are not matching formatter refusals");
      assert.equal(result.signal, null, "signals are not matching formatter refusals");
      assert.notEqual(result.status, null);
    }
    assert.equal(head.status, base.status, "complete formatter exit status");
    assert.equal(head.stdout.canonicalSha256, base.stdout.canonicalSha256, "complete stdout");
    assert.equal(head.stderr.canonicalSha256, base.stderr.canonicalSha256, "complete stderr");
    assert.deepEqual(report.mismatches, [], "every rewritten file must be byte-identical");
    assert(report.changedFiles > 0, "an all-no-op corpus cannot establish write parity");
    return report;
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [sourceRoot, baseBinary, headBinary, baseSha, headSha, output] = process.argv.slice(2);
  assert(sourceRoot && baseBinary && headBinary && baseSha && headSha && output);
  const report = compareGlyphSource({
    sourceRoot,
    baseBinary,
    headBinary,
    baseSha,
    headSha,
    output,
  });
  process.stdout.write(
    `Glyph source parity: ${report.files} files, ${report.changedFiles} rewritten, 0 differences; exit ${report.base.status}\n`,
  );
}
