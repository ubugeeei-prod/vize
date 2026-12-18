import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { CORSA_BIN, npmxApp, VIZE_BIN } from "../_helpers/apps.ts";
import { attachNpmxWorkspaceDependencies, prepareNpmxAppCheck } from "../_helpers/npmx-check.ts";
import { runPreparedNpmxChecks } from "../scripts/npmx-prepared-check.ts";

test("check requires the generated app config without running the full postinstall", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-npmx-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manifest = JSON.stringify({
    scripts: {
      postinstall:
        "vp run generate:lexicons && vp run generate:sprite && nuxt prepare && vp config",
    },
  });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const events: string[] = [];
  const fixture = {
    root,
    runProject(args: string[]) {
      events.push(args.join(" "));
    },
    verify() {
      events.push("verify");
      assert.equal(fs.readFileSync(path.join(root, "package.json"), "utf8"), manifest);
    },
  };
  assert.throws(() => prepareNpmxAppCheck(fixture), /tsconfig\.app\.json/);
  assert.deepEqual(events, [
    "vp run --no-cache generate:lexicons",
    "verify",
    "vp run --no-cache generate:sprite",
    "verify",
    "nuxt prepare",
    "verify",
  ]);
  fs.mkdirSync(path.join(root, ".nuxt"));
  fs.writeFileSync(path.join(root, ".nuxt", "tsconfig.app.json"), "{}");
  prepareNpmxAppCheck(fixture);
});

test("the check sees workspace-specific packages without overwriting authored paths", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vize-npmx-links-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "source");
  const installRoot = path.join(base, "install");
  for (const member of ["cli", "docs"]) {
    fs.mkdirSync(path.join(root, member), { recursive: true });
    fs.mkdirSync(path.join(installRoot, member, "node_modules"), { recursive: true });
  }
  const verify = attachNpmxWorkspaceDependencies(root, installRoot);
  verify();
  assert.throws(() => attachNpmxWorkspaceDependencies(root, installRoot), { code: "EEXIST" });
  fs.unlinkSync(path.join(root, "cli/node_modules"));
  assert.throws(verify, { code: "ENOENT" });
});

const brokenReference = "reference could not start\n";
const badCandidateJson = '{"fileCount":\n';
const candidateStderr = "candidate output was interrupted\n";
const cases = ["reference failure", "candidate timeout", "candidate malformed JSON"] as const;

for (const scenario of cases) {
  test(`preserves completed process evidence on ${scenario}`, (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-npmx-evidence-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const referencePackage = path.join(root, "node_modules", "vue-tsc");
    fs.mkdirSync(referencePackage, { recursive: true });
    fs.writeFileSync(
      path.join(referencePackage, "package.json"),
      JSON.stringify({ version: "3.3.9", bin: { "vue-tsc": "index.js" } }),
    );
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ devDependencies: { "vue-tsc": "3.3.9" } }),
    );
    const output = fs.mkdtempSync(path.join(root, "evidence-"));
    const read = (file: string) => fs.readFileSync(path.join(output, file), "utf8");
    const referenceFailed = scenario === "reference failure";
    const timedOut = scenario === "candidate timeout";
    const timeout = Object.assign(new Error("candidate timed out"), { code: "ETIMEDOUT" });
    const referenceStatus = referenceFailed ? 2 : 0;
    const referenceStderr = referenceFailed ? brokenReference : "reference backend active\n";
    const referenceArgs = [
      path.join(fs.realpathSync(referencePackage), "index.js"),
      "-b",
      "--noEmit",
      "--pretty",
      "false",
    ];
    const candidateArgs = [
      "check",
      ...npmxApp.check!.patterns,
      "--format",
      "json",
      "--quiet",
      "--corsa-path",
      CORSA_BIN,
    ];
    const events: string[] = [];
    assert.throws(
      () =>
        runPreparedNpmxChecks(
          { root, env: {}, verify: () => events.push("verified") },
          output,
          (command) => {
            events.push(command);
            if (command === process.execPath) {
              return {
                pid: 1,
                stdout: "",
                stderr: referenceStderr,
                output: [null, "", referenceStderr],
                status: referenceStatus,
                signal: null,
              };
            }
            return {
              pid: 2,
              stdout: badCandidateJson,
              stderr: candidateStderr,
              output: [null, badCandidateJson, candidateStderr],
              status: timedOut ? null : 1,
              signal: timedOut ? "SIGTERM" : null,
              error: timedOut ? timeout : undefined,
            };
          },
        ),
      referenceFailed
        ? /vue-tsc did not complete a type check \(status 2\)/
        : timedOut
          ? { code: "ETIMEDOUT" }
          : SyntaxError,
    );
    assert.deepEqual(
      events,
      referenceFailed ? [process.execPath] : [process.execPath, "verified", VIZE_BIN],
    );
    assert.equal(read("vue-tsc.stdout"), "");
    assert.equal(read("vue-tsc.stderr"), referenceStderr);
    assert.deepEqual(JSON.parse(read("commands.json")), {
      cwd: root,
      reference: {
        command: process.execPath,
        args: referenceArgs,
        version: "3.3.9",
        status: referenceStatus,
        signal: null,
      },
      ...(referenceFailed
        ? {}
        : {
            candidate: {
              command: VIZE_BIN,
              args: candidateArgs,
              status: timedOut ? null : 1,
              signal: timedOut ? "SIGTERM" : null,
              ...(timedOut
                ? { error: { name: "Error", code: "ETIMEDOUT", message: "candidate timed out" } }
                : {}),
            },
          }),
    });
    if (referenceFailed) {
      assert.equal(fs.existsSync(path.join(output, "vize.json")), false);
    } else {
      assert.equal(read("vize.json"), badCandidateJson);
      assert.equal(read("vize.stderr"), candidateStderr);
    }
  });
}
