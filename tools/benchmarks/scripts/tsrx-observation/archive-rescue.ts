/** Last-chance raw custody only. Original roots/images survive every rescue or packaging failure. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CacheLedgerError, listPreservedCacheRoots } from "./cache-lifecycle.ts";
import { runPhaseCommand } from "./phase-driver.ts";
import { archiveDeadlineMs, BUDGET_LEDGER_ENV, jobDeadlineMs } from "./work-budget.ts";
import { object } from "./schema.ts";
import { strictUtf8 } from "./raw-bytes.ts";
import { retainReadableFallback } from "./readable-fallback.ts";

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return path !== "" && !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
};
const digest = (path: string) => createHash("sha256").update(path).digest("hex");
const evidenceName = /^tsrx-(?:protocol|functional|empty|cli|setup)-evidence(?:-|$)/u;
function save(path: string, value: unknown): void {
  fs.writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
}
export async function archiveRescue(options: {
  workspace: string;
  archive: string;
  runnerTemp?: string;
}) {
  const workspace = fs.realpathSync(options.workspace);
  const owner = join(workspace, "tsrx-archive-evidence");
  assert(!fs.existsSync(owner), "archive evidence cannot be overwritten");
  fs.mkdirSync(owner);
  const errors: { operation: string; path: string; error: string }[] = [];
  const recordError = (operation: string, path: string, error: unknown) => {
    errors.push({ operation, path, error: error instanceof Error ? error.message : String(error) });
  };
  const attempt = (operation: string, path: string, run: () => void) => {
    try {
      run();
    } catch (error: unknown) {
      recordError(operation, path, error);
    }
  };
  let sequence = 0;
  const command = async (parts: string[], maximumMs?: number) => {
    const raw = join(owner, "commands", String(sequence++).padStart(5, "0"));
    await runPhaseCommand({
      command: parts,
      cwd: workspace,
      phase: "archive",
      owner: raw,
      ...(maximumMs === undefined ? {} : { maximumMs }),
    });
    return raw;
  };
  const hashFile = async (path: string) => {
    const raw = await command(
      process.platform === "darwin"
        ? ["shasum", "-a", "256", "--", path]
        : ["sha256sum", "--", path],
    );
    const bytes = fs.readFileSync(join(raw, "stdout.bin"));
    assert(bytes.length < 4096, "bounded archive digest receipt required");
    const text = strictUtf8(bytes).trimEnd();
    assert.match(text, /^[0-9a-f]{64} [ *]/u);
    assert.equal(text.slice(66), path);
    return text.slice(0, 64);
  };
  const inputNames: string[] = [];
  attempt("enumerate-evidence", workspace, () => {
    for (const name of fs.readdirSync(workspace).sort()) {
      const path = join(workspace, name);
      if (evidenceName.test(name))
        attempt("inspect-evidence-root", path, () => {
          if (fs.lstatSync(path).isDirectory()) inputNames.push(name);
        });
    }
  });
  const budget = process.env[BUDGET_LEDGER_ENV];
  if (budget)
    attempt("retain-budget", budget, () => {
      assert(fs.statSync(budget).size <= 1024 * 1024, "bounded first-step budget ledger required");
      fs.copyFileSync(budget, join(owner, "first-step-budget.bin"), fs.constants.COPYFILE_EXCL);
    });
  else recordError("retain-budget", "", "first-step budget ledger unavailable");
  save(join(owner, "archive-intent.json"), {
    schema: 1,
    qualified: false,
    archive: resolve(options.archive),
    workspace,
    inputNames,
    archiveDeadlineMs: archiveDeadlineMs(),
    jobDeadlineMs: jobDeadlineMs(),
    interpretation: "raw rescue never admits a failed source, process, packet or native cache",
  });

  const roots = new Set<string>();
  for (const name of inputNames) {
    try {
      for (const root of listPreservedCacheRoots(join(workspace, name))) roots.add(root);
    } catch (error: unknown) {
      if (error instanceof CacheLedgerError) for (const root of error.roots) roots.add(root);
      recordError("discover-cache-roots", name, error);
    }
  }
  for (const root of [...roots].sort()) {
    const target = join(owner, "cache-roots", digest(root) + ".tgz");
    let sha256: string | null = null,
      failure: string | null = null;
    try {
      assert.equal(fs.realpathSync(root), root, "cache root changed before rescue");
      fs.mkdirSync(dirname(target), { recursive: true });
      assert(!fs.existsSync(target), "root archive cannot overwrite evidence");
      await command(["tar", "-czf", target, "-C", dirname(root), "--", basename(root)]);
      sha256 = await hashFile(target);
    } catch (error: unknown) {
      failure = error instanceof Error ? error.message : String(error);
      recordError("retain-cache-root", root, error);
    }
    attempt("retain-cache-origin", root, () =>
      save(target + ".origin.json", {
        root,
        retained: target,
        sha256,
        complete: sha256 !== null && failure === null,
        error: failure,
        qualified: false,
        removed: false,
      }),
    );
  }

  const intents: string[] = [];
  const walk = (directory: string): void => {
    assert(Date.now() < archiveDeadlineMs(), "archive discovery deadline exhausted");
    for (const name of fs.readdirSync(directory).sort()) {
      const path = join(directory, name);
      attempt("inspect-evidence-member", path, () => {
        const info = fs.lstatSync(path);
        if (info.isSymbolicLink()) return;
        if (info.isDirectory()) walk(path);
        else if (info.isFile() && name.endsWith(".expected-executable.json")) intents.push(path);
      });
    }
  };
  for (const name of inputNames)
    attempt("discover-canonical-images", name, () => walk(join(workspace, name)));
  const allowedTargets = [join(workspace, "targets")];
  if (options.runnerTemp)
    attempt("resolve-runner-target-parent", options.runnerTemp, () => {
      allowedTargets.push(fs.realpathSync(options.runnerTemp!));
    });
  const images = new Set<string>();
  for (const path of intents) {
    try {
      assert(fs.statSync(path).size <= 1024 * 1024, "bounded canonical intent required");
      const bytes = fs.readFileSync(path);
      const id = digest(path);
      fs.mkdirSync(join(owner, "canonical-intents"), { recursive: true });
      fs.writeFileSync(join(owner, "canonical-intents", id + ".bin"), bytes, { flag: "wx" });
      const value: unknown = JSON.parse(strictUtf8(bytes));
      object(value, "canonical executable intent required");
      assert(typeof value.executable === "string" && isAbsolute(value.executable));
      assert(typeof value.retainedBinary === "string" && isAbsolute(value.retainedBinary));
      const source = resolve(value.executable);
      assert(
        allowedTargets.some((root) => inside(root, source)),
        "canonical image outside declared target roots",
      );
      if (images.has(source)) continue;
      images.add(source);
      if (!fs.existsSync(source)) continue; // Intent still survives when compilation produced no image.
      assert(fs.lstatSync(source).isFile(), "canonical source must be a regular physical file");
      assert.equal(fs.realpathSync(source), source, "canonical source alias refused");
      const target = join(owner, "canonical-images", digest(source) + "-" + basename(source));
      fs.mkdirSync(dirname(target), { recursive: true });
      await command(["cp", "-p", "--", source, target]);
      const sha256 = await hashFile(target);
      save(target + ".origin.json", {
        source,
        retained: target,
        sha256,
        originalRetainedBinary: value.retainedBinary,
        qualified: false,
        interpretation: "rescued raw image; original build/custody failure remains",
      });
    } catch (error: unknown) {
      recordError("retain-canonical-image", path, error);
    }
  }
  save(join(owner, "rescue-summary.json"), {
    qualified: false,
    originalRootsRemoved: false,
    roots: [...roots].sort(),
    images: [...images].sort(),
    errors,
  });
  let packaged = false;
  let readableFallback: string | null = null;
  try {
    assert(!fs.existsSync(options.archive), "archive cannot overwrite existing evidence");
    // Recovery consumes the existing archive window, never the upload reserve.
    const primaryBound = archiveDeadlineMs() - Date.now() - 30_000;
    assert(primaryBound >= 20, "final tar cannot consume readable-recovery reserve");
    await command(
      [
        "tar",
        "-czf",
        resolve(options.archive),
        "--exclude=tsrx-archive-evidence/commands",
        "--",
        ...inputNames,
        basename(owner),
      ],
      primaryBound,
    );
    packaged = true;
  } catch (error: unknown) {
    attempt("retain-package-refusal", options.archive, () =>
      save(join(owner, "strict-package-failure.json"), {
        archive: resolve(options.archive),
        error: error instanceof Error ? error.message : String(error),
        packaged: false,
        qualified: false,
        originalRootsPreserved: true,
      }),
    );
    try {
      const fixed = [
        "tsrx-protocol-evidence",
        "tsrx-functional-evidence",
        "tsrx-cli-evidence",
        "tsrx-setup-evidence",
        "tsrx-empty-evidence",
        "tsrx-empty-evidence-ci-opt",
        "tsrx-empty-evidence-release",
      ];
      const roots = [...new Set([...fixed, ...inputNames])].map((name) => join(workspace, name));
      const recovery = retainReadableFallback(
        roots,
        workspace,
        join(owner, "readable-fallback"),
        archiveDeadlineMs(),
      );
      readableFallback = join(owner, "readable-fallback.json");
      save(readableFallback, recovery);
    } catch (recoveryError: unknown) {
      recordError("readable-fallback", owner, recoveryError);
    }
    // The original strict-package refusal remains the final summary failure.
    recordError("package-evidence", options.archive, error);
  }
  save(join(owner, "package-result.json"), {
    qualified: false,
    packaged,
    archive: resolve(options.archive),
    readableFallback,
    errors,
  });
  return { archive: resolve(options.archive), owner, packaged, errors, readableFallback };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const archive = process.argv[2];
  assert(archive);
  const result = await archiveRescue({
    workspace: process.cwd(),
    archive,
    runnerTemp: process.env.RUNNER_TEMP,
  });
  if (!result.packaged || result.errors.length) process.exitCode = 1;
}
