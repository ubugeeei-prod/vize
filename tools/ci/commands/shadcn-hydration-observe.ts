// Private diagnostic only: preserve a rejected checkout and inspect its actual status.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const output = path.join(process.env.RUNNER_TEMP!, "vize-shadcn-hydration");
assert.ok(!fs.existsSync(output));
fs.mkdirSync(output);
const sha = (raw: Buffer) => createHash("sha256").update(raw).digest("hex");
const save = (name: string, value: unknown) =>
  fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + "\n");
let sequence = 0;
function command(program: string, args: string[]) {
  const label = String(sequence++).padStart(2, "0");
  const result = spawnSync(program, args, {
    cwd: root,
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const stdout = result.stdout ?? Buffer.alloc(0),
    stderr = result.stderr ?? Buffer.alloc(0);
  fs.writeFileSync(path.join(output, label + ".stdout"), stdout);
  fs.writeFileSync(path.join(output, label + ".stderr"), stderr);
  save(label + ".json", {
    program,
    args,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    stdout: { bytes: stdout.length, sha256: sha(stdout) },
    stderr: { bytes: stderr.length, sha256: sha(stderr) },
  });
  return { ...result, stdout: stdout.toString(), stderr: stderr.toString() };
}
save("authority.json", {
  head: command("git", ["rev-parse", "HEAD"]).stdout.trim(),
  node: process.version,
  purpose: "diagnostic only; no reset, clean, checkout repair or qualification",
});
const fetched = command("/bin/bash", [
  "-eo",
  "pipefail",
  "-c",
  '. "$VIZE_CI_FILES/select-and-hydrate-fixture-shard.sh"',
]);
const fixture = path.join(root, "tests/_fixtures/_git/shadcn-vue");
assert.ok(fs.lstatSync(fixture).isDirectory());
const git = (...args: string[]) => command("git", ["-C", fixture, ...args]);
git("rev-parse", "--show-toplevel");
git("rev-parse", "HEAD");
git("config", "--show-origin", "--get-regexp", "^core\\.(filemode|autocrlf|eol|symlinks)$");
const status = git("status", "--porcelain=v1", "--untracked-files=all", "-z");
const indexBefore = git("ls-files", "--stage", "-z");
const strict = command(process.execPath, [
  "tools/support/compat/fixtures/fixture-fetch.ts",
  "status",
  "--fixtures",
  "shadcn-vue",
]);
const indexAfter = git("ls-files", "--stage", "-z");
const statusAfter = git("status", "--porcelain=v1", "--untracked-files=all", "-z");
assert.equal(indexBefore.stdout, indexAfter.stdout, "the exact index must remain unchanged");
assert.equal(
  status.stdout,
  statusAfter.stdout,
  "Git still reports the identical worktree-only rows",
);
git("diff", "--raw", "HEAD");
const entries = status.stdout.split("\0").filter(Boolean),
  selected: string[] = [];
for (let i = 0; i < entries.length && selected.length < 20; i++) {
  const row = entries[i]!;
  if (/^[RC]|^.[RC]/u.test(row)) i++;
  const file = row.slice(3),
    resolved = path.resolve(fixture, file);
  assert.ok(resolved.startsWith(fixture + path.sep));
  selected.push(file);
  git("ls-files", "--eol", "--", file);
  git("ls-files", "--stage", "--", file);
  git("diff", "--numstat", "HEAD", "--", file);
  git("check-attr", "--all", "--", file);
  const stat = fs.lstatSync(resolved, { throwIfNoEntry: false });
  if (!stat) {
    save("file-" + selected.length + ".json", { file, missing: true });
    continue;
  }
  save("file-" + selected.length + ".json", {
    file,
    mode: stat.mode,
    bytes: stat.size,
    symlink: stat.isSymbolicLink(),
    sha256: stat.isFile() && stat.size < 4 * 1024 * 1024 ? sha(fs.readFileSync(resolved)) : null,
  });
}
save("result.json", {
  fetchStatus: fetched.status,
  strictStatus: strict.status,
  exactIndexPreserved: indexBefore.stdout === indexAfter.stdout,
  exactGitStatusPreserved: status.stdout === statusAfter.stdout,
  fetchSignal: fetched.signal,
  rawStatusSha256: sha(Buffer.from(status.stdout)),
  selected,
  entryCount: entries.length,
  preservedCheckout: true,
  repairPerformed: false,
  qualification: false,
});
console.log(
  JSON.stringify({
    fetchStatus: fetched.status,
    dirtyEntries: entries.length,
    selected,
    qualification: false,
  }),
);
