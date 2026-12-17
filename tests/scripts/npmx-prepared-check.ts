/** Opt-in: capture real diagnostics before changing the raw npmx snapshot (#14922). */
import assert from "node:assert/strict";
import {
  spawnSync,
  type SpawnSyncOptionsWithStringEncoding,
  type SpawnSyncReturns,
} from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { npmxApp, requireVizeAndCorsaBins } from "../_helpers/apps.ts";
import {
  prepareLintFixtureDependencies,
  type PreparedLintFixture,
} from "../_helpers/lint-fixture-dependencies.ts";
import { prepareNpmxAppCheck } from "../_helpers/npmx-check.ts";
import { runVizeCheckJson } from "../_helpers/vize-check.ts";

type CheckerSpawn = (
  command: string,
  args: readonly string[],
  options: SpawnSyncOptionsWithStringEncoding,
) => SpawnSyncReturns<string>;

export function runPreparedNpmxChecks(
  fixture: Pick<PreparedLintFixture, "root" | "env" | "verify">,
  output: string,
  spawn: CheckerSpawn = spawnSync,
) {
  const commands: Partial<Record<"reference" | "candidate", object>> = {};
  const capture = (
    checker: "reference" | "candidate",
    command: string,
    args: readonly string[],
    result: SpawnSyncReturns<string>,
    version?: string,
  ) => {
    const [stdout, stderr] =
      checker === "reference" ? ["vue-tsc.stdout", "vue-tsc.stderr"] : ["vize.json", "vize.stderr"];
    fs.writeFileSync(path.join(output, stdout), result.stdout ?? "");
    fs.writeFileSync(path.join(output, stderr), result.stderr ?? "");
    const error = result.error as NodeJS.ErrnoException | undefined;
    commands[checker] = {
      command,
      args,
      version,
      status: result.status,
      signal: result.signal,
      error: error && { name: error.name, code: error.code, message: error.message },
    };
    fs.writeFileSync(
      path.join(output, "commands.json"),
      JSON.stringify({ cwd: fixture.root, ...commands }, null, 2) + "\n",
    );
  };

  const pkg = fs.realpathSync(path.join(fixture.root, "node_modules/vue-tsc/package.json"));
  const manifest = JSON.parse(fs.readFileSync(pkg, "utf8"));
  const authored = JSON.parse(fs.readFileSync(path.join(fixture.root, "package.json"), "utf8"));
  assert.equal(manifest.version, authored.devDependencies["vue-tsc"], "use pinned vue-tsc");
  const cli = path.resolve(path.dirname(pkg), manifest.bin["vue-tsc"]);
  const args = [cli, "-b", "--noEmit", "--pretty", "false"];
  const reference = spawn(process.execPath, args, {
    cwd: fixture.root,
    env: fixture.env,
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
    timeout: 300_000,
  });
  capture("reference", process.execPath, args, reference, manifest.version);
  if (reference.error) throw reference.error;
  assert.equal(reference.signal, null);
  assert.ok(
    reference.status === 0 ||
      ([1, 2].includes(reference.status ?? -1) && /error TS\d+:/.test(reference.stdout)),
    `vue-tsc did not complete a type check (status ${reference.status}); see ${output}`,
  );
  fixture.verify();
  const candidate = runVizeCheckJson(fixture.root, npmxApp.check!.patterns, {
    timeoutMs: 300_000,
    spawnSync(command, candidateArgs, options) {
      const result = spawn(command, candidateArgs, options);
      capture("candidate", command, candidateArgs, result);
      return result;
    },
  });
  assert.ok(candidate.fileCount > 0, "Vize must check at least one input");
  console.log(
    `Vize reported ${candidate.errorCount} errors. Compare the raw reports in ${output}.`,
  );
}

if (import.meta.main) {
  requireVizeAndCorsaBins();
  const fixture = prepareLintFixtureDependencies(npmxApp, "check");
  try {
    prepareNpmxAppCheck(fixture);
    const output = fs.mkdtempSync(path.join(fixture.root, ".vize-parity-"));
    console.log(`npmx prepared evidence: ${output}`);
    fs.copyFileSync(
      path.join(fixture.root, ".vize-check-dependencies.json"),
      path.join(output, "dependencies.json"),
    );
    runPreparedNpmxChecks(fixture, output);
  } finally {
    fixture.verify();
  }
}
