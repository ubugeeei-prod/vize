/** Final source custody attempts every raw lock even when Git or a previous role refuses. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureCommand,
  requireTransport,
} from "../../.github/actions/qualify-normal-observer/command.ts";
import { observerBudget } from "./observer.ts";
import { env, fatalUtf8, save, sha } from "./protocol.ts";

export const NORMAL_SOURCE_LOCKS = {
  "Cargo.lock": "422e9a586fb8a251840acdd6dc951151cd67a927b332989f9a90c3f137f80941",
  "crates/vize_incremental/providers/graph/Cargo.lock":
    "0e8634f13a4e6fa0d9b674df546b8bd159256364f4e33b63fd76f20ef4eab282",
  "editors/zed/Cargo.lock": "8784f940e1f58e82e76e82efb46d40b5fcc92bf758a20c1ef1f2d13c1cf6c726",
  "tests/formal/creusot/Cargo.lock":
    "f94b15b96fc013efdac865255d8f35064ba2d5d255e3a010610d8bc5d777a274",
};
export async function sourcePoststate(): Promise<void> {
  const budget = observerBudget(),
    directory = path.join(budget.roots.build, "source-poststate");
  assert.ok(!fs.existsSync(directory));
  fs.mkdirSync(directory);
  const issues: string[] = [],
    records: unknown[] = [];
  const environment = { HOME: env("HOME"), PATH: env("PATH"), LANG: "C", LC_ALL: "C" };
  for (const role of ["base", "head"] as const) {
    const source = path.join(path.resolve(env("SOURCE_PAIR_ROOT")), role),
      expected = env(role.toUpperCase() + "_SHA");
    const output = path.join(directory, role);
    fs.mkdirSync(output);
    const git = async (label: string, args: string[]): Promise<string | null> => {
      try {
        const outcome = await captureCommand({
          command: ["git", "-c", "core.fsmonitor=false", ...args],
          cwd: source,
          env: environment,
          rawDirectory: path.join(output, label),
          budget,
          phase: "capture",
          maximumPayloadMs: 10000,
        });
        requireTransport(outcome);
        assert.equal(outcome.direct.status, 0);
        assert.equal(outcome.direct.signal, null);
        assert.equal(fs.readFileSync(outcome.stderrFile).length, 0);
        return fatalUtf8(fs.readFileSync(outcome.stdoutFile));
      } catch (error: unknown) {
        issues.push(`${role}/${label}: ${String(error)}`);
        return null;
      }
    };
    const identity = await git("identity", ["rev-parse", "HEAD", "HEAD^{tree}"]),
      status = await git("status", ["status", "--porcelain=v1", "--untracked-files=no"]),
      diff = await git("diff", [
        "diff",
        "--binary",
        "--full-index",
        "--no-ext-diff",
        "--no-textconv",
        "HEAD",
      ]);
    const rows: unknown[] = [];
    for (const [file, expectedSha256] of Object.entries(NORMAL_SOURCE_LOCKS)) {
      const original = path.join(source, file),
        copy = path.join(output, file.replaceAll("/", "-") + ".raw");
      try {
        const stat = fs.lstatSync(original);
        assert.ok(stat.isFile() && !stat.isSymbolicLink());
        const bytes = fs.readFileSync(original),
          fd = fs.openSync(copy, "wx", 0o600);
        try {
          fs.writeFileSync(fd, bytes);
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        const actualSha256 = sha(bytes);
        rows.push({ file, copy, bytes: bytes.length, sha256: actualSha256, expectedSha256 });
        assert.equal(actualSha256, expectedSha256);
      } catch (error: unknown) {
        rows.push({ file, copy, expectedSha256, error: String(error) });
        issues.push(`${role}/${file}: ${String(error)}`);
      }
    }
    if (identity?.split("\n")[0] !== expected || status !== "" || diff !== "")
      issues.push(`${role}: exact source/clean poststate unavailable or changed`);
    records.push({ role, source, expected, identity, status, diff, locks: rows });
  }
  save(path.join(directory, "receipt.json"), {
    records,
    issues,
    complete: issues.length === 0,
    workContinuationAllowed: false,
    normalPreflightQualification: false,
    performanceQualification: false,
  });
  assert.deepEqual(
    issues,
    [],
    "all final source identities and four raw locks per role must be retained",
  );
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await sourcePoststate();
