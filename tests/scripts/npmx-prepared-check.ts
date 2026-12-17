/** Opt-in: capture real diagnostics before changing the raw npmx snapshot (#14922). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { npmxApp, requireVizeAndCorsaBins } from "../_helpers/apps.ts";
import { prepareLintFixtureDependencies } from "../_helpers/lint-fixture-dependencies.ts";
import { prepareNpmxAppCheck } from "../_helpers/npmx-check.ts";
import { runVizeCheckJsonWithReceipt } from "../_helpers/vize-check.ts";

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
  const pkg = fs.realpathSync(path.join(fixture.root, "node_modules/vue-tsc/package.json"));
  const manifest = JSON.parse(fs.readFileSync(pkg, "utf8"));
  const authored = JSON.parse(fs.readFileSync(path.join(fixture.root, "package.json"), "utf8"));
  assert.equal(manifest.version, authored.devDependencies["vue-tsc"], "use pinned vue-tsc");
  const cli = path.resolve(path.dirname(pkg), manifest.bin["vue-tsc"]);
  const args = [cli, "-b", "--noEmit", "--pretty", "false"];
  const reference = spawnSync(process.execPath, args, {
    cwd: fixture.root,
    env: fixture.env,
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
    timeout: 300_000,
  });
  fs.writeFileSync(path.join(output, "vue-tsc.stdout"), reference.stdout ?? "");
  fs.writeFileSync(path.join(output, "vue-tsc.stderr"), reference.stderr ?? "");
  if (reference.error) throw reference.error;
  assert.equal(reference.signal, null);
  assert.ok(
    reference.status === 0 ||
      ([1, 2].includes(reference.status ?? -1) && /error TS\d+:/.test(reference.stdout)),
    `vue-tsc did not complete a type check (status ${reference.status}); see ${output}`,
  );
  fixture.verify();
  const candidate = runVizeCheckJsonWithReceipt(fixture.root, npmxApp.check!.patterns, {
    timeoutMs: 300_000,
  });
  fs.writeFileSync(path.join(output, "vize.json"), candidate.process.stdout);
  fs.writeFileSync(path.join(output, "vize.stderr"), candidate.process.stderr);
  assert.ok(candidate.parsed.fileCount > 0, "Vize must check at least one input");
  fs.writeFileSync(
    path.join(output, "commands.json"),
    JSON.stringify(
      {
        cwd: fixture.root,
        reference: {
          command: process.execPath,
          args,
          version: manifest.version,
          status: reference.status,
        },
        candidate: {
          command: candidate.process.command,
          args: candidate.process.args,
          status: candidate.process.status,
        },
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Vize reported ${candidate.parsed.errorCount} errors. Compare the raw reports in ${output}.`,
  );
} finally {
  fixture.verify();
}
