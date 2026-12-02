import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { planLegacyRetirement } from "../../tools/support/compat/davinci/retirement-plan.ts";

const manifest = "crates/vize_relief/Cargo.toml";
const route = "crates/vize/src/commands/build/runner/compile.rs";
const marker = "compile_sfc_with_custom_elements_template_syntax_codegen_and_experimental_options(";

function repository(run: (cwd: string, git: (...args: string[]) => string, base: string) => void) {
  const cwd = mkdtempSync(join(tmpdir(), "vize-retirement-plan-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    for (const [path, text] of [
      [manifest, "[package]\nname='vize_relief'\n"],
      [route, marker],
    ]) {
      mkdirSync(dirname(join(cwd, path!)), { recursive: true });
      writeFileSync(join(cwd, path!), text!);
    }
    git("add", ".");
    git("commit", "-qm", "retained routes");
    run(cwd, git, git("rev-parse", "HEAD"));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

void test("authored PR retirement requires audits but never forces merge-group full mode", () => {
  repository((cwd, git, base) => {
    git("rm", manifest);
    git("commit", "-qm", "retire manifest");
    const head = git("rev-parse", "HEAD");
    const plan = planLegacyRetirement(
      { event: "pull_request", githubSha: head, baseSha: base, prHeadSha: head },
      cwd,
    );
    assert.equal(plan.retirement, true);
    assert.equal(plan.retirementFull, false);
    assert.deepEqual(plan.removedManifests, [manifest]);
    assert.equal(plan.baseRevision, base);
    assert.equal(plan.candidateRevision, head);
    assert.equal(plan.candidateTree, git("rev-parse", `${head}^{tree}`));
  });
});

void test("PR planning uses authored head, while queue planning uses the actual physical group tree", () => {
  repository((cwd, git, base) => {
    writeFileSync(join(cwd, "README.md"), "authored change\n");
    git("add", ".");
    git("commit", "-qm", "authored source");
    const authored = git("rev-parse", "HEAD");
    writeFileSync(join(cwd, route), "native route\n");
    git("commit", "-qam", "merge preview source");
    const preview = git("rev-parse", "HEAD");
    const pr = planLegacyRetirement(
      { event: "pull_request", githubSha: preview, baseSha: base, prHeadSha: authored },
      cwd,
    );
    assert.equal(pr.retirement, false);
    assert.equal(pr.sourceRevision, preview);
    assert.equal(pr.candidateRevision, authored);
    assert.notEqual(pr.sourceTree, pr.candidateTree);
    const queue = planLegacyRetirement(
      { event: "merge_group", githubSha: preview, baseSha: base, mergeGroupHeadSha: preview },
      cwd,
    );
    assert.equal(queue.retirement, true);
    assert.equal(queue.retirementFull, true);
    assert.equal(queue.sourceTree, queue.candidateTree);
    assert.deepEqual(queue.retiredRoutes, [`CLI build compatibility compiler (${route})`]);
  });
});

void test("ordinary queue plans preserve the no-retirement path", () => {
  repository((cwd, git, base) => {
    writeFileSync(join(cwd, "README.md"), "ordinary source\n");
    git("add", ".");
    git("commit", "-qm", "ordinary source");
    const head = git("rev-parse", "HEAD");
    const plan = planLegacyRetirement(
      { event: "merge_group", githubSha: head, baseSha: base, mergeGroupHeadSha: head },
      cwd,
    );
    assert.equal(plan.retirement, false);
    assert.equal(plan.retirementFull, false);
  });
});

void test("missing, stale, fallback and failed comparisons reject instead of selecting no retirement", () => {
  repository((cwd, git, base) => {
    writeFileSync(join(cwd, "README.md"), "changed\n");
    git("add", ".");
    git("commit", "-qm", "changed");
    const head = git("rev-parse", "HEAD");
    const context = {
      event: "merge_group",
      githubSha: head,
      baseSha: base,
      mergeGroupHeadSha: head,
    };
    for (const change of [
      { githubSha: base },
      { baseSha: undefined },
      { mergeGroupHeadSha: undefined },
      { mergeGroupHeadSha: base },
      { prHeadSha: head },
      { baseSha: "0".repeat(40) },
      { baseSha: "f".repeat(40) },
      { event: "unrecognized" },
    ])
      assert.throws(() => planLegacyRetirement({ ...context, ...change }, cwd));
  });
});
