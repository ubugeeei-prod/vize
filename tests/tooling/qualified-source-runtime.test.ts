import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { qualifiedIdentityFromEnvironment } from "../../tools/support/compat/github/qualified-source-run.ts";

void test("receipt and audit runtimes import without YAML or product native dependencies", () => {
  const url = new URL("../../tools/support/compat/github/qualified-source-run.ts", import.meta.url);
  const script = `import { registerHooks } from 'node:module';
    registerHooks({resolve(specifier,context,next){
      if(specifier==='yaml'||specifier.endsWith('.node'))throw Error('unexpected receipt dependency: '+specifier);
      return next(specifier,context);
    }});await import(${JSON.stringify(url.href)});
    await import(${JSON.stringify(new URL("../../tools/support/compat/github/qualified-source-audit.ts", import.meta.url).href)});`;
  const result = spawnSync(process.execPath, ["--input-type=module", "--eval", script], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});

void test("qualified identity requires clean actual source and production workflow context", () => {
  const cwd = mkdtempSync(join(tmpdir(), "vize-qualified-runtime-"));
  const previous = process.cwd();
  const keys = [
    "GITHUB_SHA",
    "GITHUB_REPOSITORY",
    "GITHUB_WORKFLOW_REF",
    "GITHUB_WORKFLOW_SHA",
    "GITHUB_EVENT_NAME",
    "GITHUB_RUN_ID",
    "GITHUB_RUN_ATTEMPT",
  ];
  const saved = new Map(keys.map((key) => [key, process.env[key]]));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config", "user.name", "CI Test");
    git("config", "user.email", "ci@example.invalid");
    writeFileSync(join(cwd, "README.md"), "source\n");
    git("add", ".");
    git("commit", "-qm", "source");
    const sha = git("rev-parse", "HEAD");
    Object.assign(process.env, {
      GITHUB_SHA: sha,
      GITHUB_REPOSITORY: "example/vize",
      GITHUB_WORKFLOW_REF: "example/vize/.github/workflows/check.yml@refs/heads/test",
      GITHUB_WORKFLOW_SHA: sha,
      GITHUB_EVENT_NAME: "workflow_dispatch",
      GITHUB_RUN_ID: "7",
      GITHUB_RUN_ATTEMPT: "1",
    });
    process.chdir(cwd);
    assert.equal(qualifiedIdentityFromEnvironment().sourceTree, git("rev-parse", "HEAD^{tree}"));
    for (const [key, value] of [
      ["GITHUB_WORKFLOW_SHA", "a".repeat(40)],
      ["GITHUB_WORKFLOW_REF", "example/vize/.github/workflows/driver.yml@refs/heads/test"],
      ["GITHUB_EVENT_NAME", "pull_request"],
      ["GITHUB_RUN_ATTEMPT", "1suffix"],
      ["GITHUB_SHA", "a".repeat(40)],
    ]) {
      const old = process.env[key!];
      process.env[key!] = value;
      assert.throws(qualifiedIdentityFromEnvironment, key);
      process.env[key!] = old;
    }
    writeFileSync(join(cwd, "README.md"), "changed source\n");
    assert.throws(qualifiedIdentityFromEnvironment, /tracked edits/);
  } finally {
    process.chdir(previous);
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(cwd, { recursive: true, force: true });
  }
});
