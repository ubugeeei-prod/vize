import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  evidenceVariable,
  restoreEvidenceActivation,
  writeEvidenceActivation,
} from "../../npm/ui/scripts/source-quality/evidence-activation.ts";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ui-evidence-activation-"));
  const directory = path.join(root, "ui-patina-failure-inputs");
  const marker = path.join(directory, "activation.json");
  const env: NodeJS.ProcessEnv = {
    GITHUB_ACTIONS: "true",
    GITHUB_SHA: "a".repeat(40),
    GITHUB_RUN_ID: "314",
    GITHUB_RUN_ATTEMPT: "2",
    GITHUB_JOB: "pr-js-package-conformance",
    RUNNER_TEMP: root,
    [evidenceVariable]: directory,
    VIZE_UNRELATED_EVIDENCE: "never-copy",
  };
  return {
    root,
    directory,
    marker,
    env,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

function withoutFlag(env: NodeJS.ProcessEnv) {
  const result = { ...env };
  delete result[evidenceVariable];
  return result;
}

test("only the fresh owning directory receives an exact context-bound activation marker", () => {
  const f = fixture();
  try {
    assert.equal(writeEvidenceActivation(f.env, f.root), true);
    assert.deepEqual(fs.readdirSync(f.directory), ["activation.json"]);
    assert.deepEqual(JSON.parse(fs.readFileSync(f.marker, "utf8")), {
      schema: "vize.ui.patina-custody-activation",
      version: 1,
      sourceRevision: f.env.GITHUB_SHA,
      repositoryRoot: fs.realpathSync(f.root),
      runId: "314",
      runAttempt: "2",
      job: "pr-js-package-conformance",
    });
    const original = fs.readFileSync(f.marker);
    assert.equal(writeEvidenceActivation(f.env, f.root), false);
    assert.deepEqual(fs.readFileSync(f.marker), original);
    const child = withoutFlag(f.env);
    const before = { ...child };
    assert.equal(restoreEvidenceActivation(child, f.root), true);
    assert.deepEqual(child, { ...before, [evidenceVariable]: fs.realpathSync(f.directory) });
  } finally {
    f.cleanup();
  }
});

test("absence and storage failure remain disabled without replacing an explicit existing opt-in", () => {
  const f = fixture();
  try {
    const absent = withoutFlag(f.env);
    assert.equal(writeEvidenceActivation(absent, f.root), false);
    assert.equal(restoreEvidenceActivation(absent, f.root), false);
    assert.equal(fs.existsSync(f.directory), false);
    const explicit = { ...f.env, [evidenceVariable]: "explicit-local-output" };
    assert.equal(restoreEvidenceActivation(explicit, f.root), false);
    assert.equal(explicit[evidenceVariable], "explicit-local-output");
    assert.equal(writeEvidenceActivation(explicit, f.root), false);
    assert.equal(fs.existsSync(f.directory), false);
    fs.writeFileSync(f.directory, "not a directory");
    assert.equal(writeEvidenceActivation(f.env, f.root), false);
    assert.equal(restoreEvidenceActivation(absent, f.root), false);
    assert.deepEqual(absent, withoutFlag(f.env));
  } finally {
    f.cleanup();
  }
});

test("stale, foreign, malformed and arbitrary-path markers cannot restore the private flag", () => {
  const f = fixture();
  try {
    assert.equal(writeEvidenceActivation(f.env, f.root), true);
    const original = JSON.parse(fs.readFileSync(f.marker, "utf8"));
    const mutations = [
      { ...original, schema: "other" },
      { ...original, version: 2 },
      { ...original, sourceRevision: "b".repeat(40) },
      { ...original, repositoryRoot: f.root + "-foreign" },
      { ...original, runId: "315" },
      { ...original, runAttempt: "1" },
      { ...original, job: "other-job" },
      { ...original, output: "/arbitrary/output" },
      { ...original, repositoryRoot: undefined },
      null,
      [],
      {},
    ];
    for (const marker of mutations) {
      fs.writeFileSync(f.marker, JSON.stringify(marker));
      const env = withoutFlag(f.env);
      assert.equal(restoreEvidenceActivation(env, f.root), false);
      assert.deepEqual(env, withoutFlag(f.env));
    }
    for (const bytes of [Buffer.from("{"), Buffer.from([0xff]), Buffer.alloc(16 * 1024 + 1, 32)]) {
      fs.writeFileSync(f.marker, bytes);
      const env = withoutFlag(f.env);
      assert.equal(restoreEvidenceActivation(env, f.root), false);
      assert.equal(env[evidenceVariable], undefined);
    }
  } finally {
    f.cleanup();
  }
});

test("symlinked marker or owned directory is rejected without reading a foreign activation", () => {
  const f = fixture();
  try {
    assert.equal(writeEvidenceActivation(f.env, f.root), true);
    const saved = path.join(f.root, "saved.json");
    fs.renameSync(f.marker, saved);
    fs.symlinkSync(saved, f.marker);
    assert.equal(restoreEvidenceActivation(withoutFlag(f.env), f.root), false);
    fs.unlinkSync(f.marker);
    fs.renameSync(saved, f.marker);
    const moved = path.join(f.root, "other-directory");
    fs.renameSync(f.directory, moved);
    fs.symlinkSync(moved, f.directory, "dir");
    assert.equal(restoreEvidenceActivation(withoutFlag(f.env), f.root), false);
    assert.equal(writeEvidenceActivation(f.env, f.root), false);
  } finally {
    f.cleanup();
  }
});

test("missing or invalid forwarded CI identities cannot enable or create evidence", () => {
  const f = fixture();
  try {
    for (const [key, value] of [
      ["GITHUB_ACTIONS", "false"],
      ["GITHUB_SHA", "not-a-source-sha"],
      ["GITHUB_RUN_ID", ""],
      ["GITHUB_RUN_ATTEMPT", "unknown"],
      ["GITHUB_JOB", ""],
      ["RUNNER_TEMP", "relative"],
    ]) {
      const env = { ...f.env, [key!]: value };
      assert.equal(writeEvidenceActivation(env, f.root), false);
      const child = withoutFlag(env);
      assert.equal(restoreEvidenceActivation(child, f.root), false);
      assert.equal(child[evidenceVariable], undefined);
      assert.equal(fs.existsSync(f.directory), false);
    }
  } finally {
    f.cleanup();
  }
});

test("the actual activation CLI is silent and best effort before the unchanged driver", () => {
  const f = fixture();
  try {
    const script = fileURLToPath(
      new URL("../../npm/ui/scripts/source-quality/evidence-activation.ts", import.meta.url),
    );
    const repo = fileURLToPath(new URL("../..", import.meta.url));
    const launch = () => spawnSync(process.execPath, [script], { env: f.env, encoding: "utf8" });
    for (let attempt = 0; attempt < 2; attempt++) {
      const child = launch();
      assert.equal(child.status, 0, child.stderr);
      assert.equal(child.stdout, "");
      assert.equal(child.stderr, "");
    }
    assert.equal(
      JSON.parse(fs.readFileSync(f.marker, "utf8")).repositoryRoot,
      fs.realpathSync(repo),
    );
    const inner = withoutFlag(f.env);
    assert.equal(restoreEvidenceActivation(inner, repo), true);
    assert.equal(inner[evidenceVariable], fs.realpathSync(f.directory));
  } finally {
    f.cleanup();
  }
});
