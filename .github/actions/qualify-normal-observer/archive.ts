/** Strict fixed-root archive: readable failures remain recoverable without a success verdict. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { captureCommand, requireTransport } from "./command.ts";
import {
  componentEvidenceRoot,
  digest,
  durableJson,
  fixedRoots,
  object,
  plain,
  readBudget,
} from "./budget.ts";
import type { ObserverBudget } from "./budget.ts";
import { retainReadableFallback } from "./readable-fallback.ts";
interface Member {
  path: string;
  kind: "directory" | "file" | "symlink";
  sha256?: string;
  bytes?: number;
  target?: string;
}
function snapshot(roots: string[], base: string, issues: string[], deadline: number): Member[] {
  const members: Member[] = [];
  const visit = (file: string): void => {
    try {
      assert.ok(
        Date.now() < deadline,
        "archive source-capture deadline exhausted; original roots preserved",
      );
      const relative = path.relative(base, file);
      assert.ok(relative.length > 0 && !relative.startsWith("..") && !/[\r\n\0]/u.test(relative));
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink())
        members.push({ path: relative, kind: "symlink", target: fs.readlinkSync(file) });
      else if (stat.isDirectory()) {
        members.push({ path: relative, kind: "directory" });
        for (const name of fs.readdirSync(file).sort()) visit(path.join(file, name));
      } else if (stat.isFile()) {
        const data = fs.readFileSync(file);
        members.push({ path: relative, kind: "file", bytes: data.length, sha256: digest(data) });
      } else throw new Error("unsupported physical archive member");
    } catch (error: unknown) {
      issues.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  for (const root of roots) visit(root);
  return members.sort((a, b) => a.path.localeCompare(b.path));
}
function inspectRecordedGroups(
  roots: string[],
  issues: string[],
  deadline: number,
  componentRoot: string,
): unknown[] {
  const results: unknown[] = [];
  let exhausted = false;
  const visit = (directory: string): void => {
    if (directory === componentRoot) {
      results.push({
        directory,
        componentEvidenceOnly: true,
        groupAuthority: false,
        reason:
          "exact source-owned component inputs; all bytes archived without production group authority",
      });
      return;
    }
    if (Date.now() >= deadline) {
      if (!exhausted)
        issues.push("owned-group capture deadline exhausted; unknown completions remain refused");
      exhausted = true;
      return;
    }
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(directory, { withFileTypes: true });
    } catch (error: unknown) {
      issues.push(`${directory}: ${String(error)}`);
      return;
    }
    for (const entry of entries) {
      if (exhausted || Date.now() >= deadline) {
        if (!exhausted)
          issues.push("owned-group capture deadline exhausted; unknown completions remain refused");
        exhausted = true;
        return;
      }
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile() && entry.name === "intent.json") {
        try {
          const groupFile = path.join(directory, "group-status.json");
          let group: Record<string, unknown> | null = null;
          let confirmed = false;
          try {
            group = object(JSON.parse(plain(groupFile).toString("utf8")) as unknown);
            confirmed = object(group.finalization).confirmed === true;
          } catch {
            /* Inspect spawn even after corrupt/missing terminal. */
          }
          if (confirmed) {
            results.push({ directory, terminalConfirmed: true, group });
            continue;
          }
          const spawned = object(
            JSON.parse(plain(path.join(directory, "spawn.json")).toString("utf8")) as unknown,
          );
          // An old PID cannot establish current ownership. Only the live kernel
          // may signal its genuine child group; late collection never signals.
          results.push({
            directory,
            terminalConfirmed: false,
            spawned,
            lateSignalAttempted: false,
            completion: "unknown; raw intent/spawn/direct/group bytes retained",
          });
          issues.push(`${directory}: missing/corrupt terminal ownership; late signaling refused`);
        } catch (error: unknown) {
          issues.push(`${directory}: unknown owned launch completion: ${String(error)}`);
        }
      }
    }
  };
  for (const root of roots) {
    if (
      fs.existsSync(root) &&
      fs.lstatSync(root).isDirectory() &&
      !fs.lstatSync(root).isSymbolicLink()
    )
      visit(root);
  }
  return results;
}
export async function finalizeArchive(expectedRef: string): Promise<void> {
  const roots = fixedRoots();
  assert.ok(!fs.existsSync(roots.upload), "fresh fixed upload root required");
  fs.mkdirSync(roots.upload);
  if (process.env.GITHUB_OUTPUT)
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "capture_ready=true\n");
  let failure: unknown, validatedBudget: ObserverBudget | undefined;
  try {
    const budget = readBudget(expectedRef),
      base = path.dirname(roots.budget);
    validatedBudget = budget;
    assert.ok(
      Date.now() < budget.captureDeadlineMs,
      "no continuation beyond capture/archive allocation",
    );
    const issues: string[] = [],
      eligible = [roots.budget],
      absentNeverCreated: unknown[] = [];
    const ledger = object(
      JSON.parse(
        plain(path.join(roots.budget, "creation-ledger.json")).toString("utf8"),
      ) as unknown,
    );
    assert.deepEqual(Object.keys(ledger).sort(), ["build", "policy", "preflight"]);
    for (const label of ["build", "preflight", "policy"] as const) {
      const row = object(ledger[label]);
      assert.equal(row.path, roots[label]);
      assert.equal(typeof row.created, "boolean");
      const exists = fs.existsSync(roots[label]);
      if (row.created === false && !exists)
        absentNeverCreated.push({
          label,
          path: roots[label],
          reason: "explicit initial ledger: never created",
        });
      else {
        eligible.push(roots[label]);
        if (row.created !== true || !exists)
          issues.push(`${label}: unexpected/missing created path; not omitted`);
      }
    }
    const groups = inspectRecordedGroups(
      eligible,
      issues,
      budget.captureDeadlineMs,
      componentEvidenceRoot(budget),
    );
    const before = snapshot(eligible, base, issues, budget.captureDeadlineMs);
    durableJson(path.join(roots.upload, "archive-inputs.json"), {
      eligible,
      absentNeverCreated,
      before,
      groups,
      issues: [...issues],
    });
    const archive = path.join(roots.upload, `normal-cli-${budget.profile}.tgz`);
    const environment: NodeJS.ProcessEnv = { LANG: "C", LC_ALL: "C" };
    for (const name of ["HOME", "PATH"])
      if (process.env[name] !== undefined) environment[name] = process.env[name];
    const creation = await captureCommand({
      command: [
        "tar",
        "--create",
        "--gzip",
        "--file",
        archive,
        "--directory",
        base,
        "--",
        ...eligible.map((root) => path.relative(base, root)),
      ],
      cwd: base,
      env: environment,
      rawDirectory: path.join(roots.upload, "archive-create"),
      budget,
      phase: "archive",
      maximumPayloadMs: 120000,
    });
    // Every original root remains in place even if tar reports unreadable/changed files.
    const after = snapshot(eligible, base, issues, budget.archiveDeadlineMs);
    durableJson(path.join(roots.upload, "archive-after.json"), { after, issues: [...issues] });
    requireTransport(creation);
    assert.equal(creation.direct.status, 0);
    assert.equal(plain(creation.stderrFile).length, 0, "strict tar stderr required");
    assert.deepEqual(after, before, "archive input changed; no complete custody claim");
    const listing = await captureCommand({
      command: ["tar", "--list", "--gzip", "--file", archive],
      cwd: base,
      env: environment,
      rawDirectory: path.join(roots.upload, "archive-list"),
      budget,
      phase: "archive",
      maximumPayloadMs: 30000,
    });
    requireTransport(listing);
    assert.equal(listing.direct.status, 0);
    assert.equal(plain(listing.stderrFile).length, 0);
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      plain(listing.stdoutFile),
    );
    const actual = text.split("\n");
    assert.equal(actual.pop(), "");
    const expected = before
      .map((member) => member.path + (member.kind === "directory" ? "/" : ""))
      .sort();
    assert.deepEqual(actual.sort(), expected, "complete tar member inventory required");
    assert.deepEqual(issues, [], "all eligible roots/owned groups must have complete custody");
    const bytes = plain(archive);
    durableJson(path.join(roots.upload, "archive-status.json"), {
      complete: true,
      archive,
      bytes: bytes.length,
      sha256: digest(bytes),
      memberCount: before.length,
      absentNeverCreated,
      inputStable: true,
      strictTar: true,
      originalRootsPreserved: true,
      performanceQualification: false,
      normalPreflightQualification: false,
    });
  } catch (error: unknown) {
    failure = error;
    let fallback: unknown;
    try {
      assert.ok(
        validatedBudget,
        "no validated shared deadline; raw roots remain on host without a complete upload claim",
      );
      fallback = retainReadableFallback(
        [roots.budget, roots.build, roots.preflight, roots.policy],
        path.dirname(roots.budget),
        path.join(roots.upload, "readable-fallback"),
        validatedBudget.archiveDeadlineMs,
      );
    } catch (retentionError: unknown) {
      fallback = {
        complete: false,
        qualification: false,
        error: String(retentionError),
        originalRootsPreserved: true,
      };
    }
    durableJson(path.join(roots.upload, "readable-fallback.json"), fallback);
    durableJson(path.join(roots.upload, "archive-failure.json"), {
      complete: false,
      error: error instanceof Error ? error.stack : String(error),
      partialArchiveMayExist: true,
      originalRootsPreserved: true,
      qualification: false,
      readableFallback: "readable-fallback.json",
      fallbackNeverConfersCompleteArchiveCustody: true,
    });
  }
  if (failure !== undefined) throw failure;
}
