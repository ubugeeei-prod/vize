import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { readToolingProgram } from "./support/program-path.ts";
import {
  artifactPath,
  cleanup,
  commit,
  expectedInvocationArgs,
  git,
  run,
  setup,
  writeJson,
} from "./support/typecheck-dependency-prepare-fixture.ts";

// The pin must differ from the host runtime, or setup skips vp entirely.
const exactPin = process.versions.node === "22.22.0" ? "22.21.1" : "22.22.0";

for (const [pin, reported, error] of [
  [exactPin, `v${exactPin}`, null],
  [exactPin, "v22.20.0", /Could not select Node/u],
  ["22.x", `v${exactPin}`, /nodeVersion must be an exact semantic version/u],
] as const) {
  test(`typecheck setup requests Node ${pin} and observes ${reported}`, () => {
    const fixture = setup();
    try {
      const manager = fixture.packageManager;
      const delegationPath = path.join(fixture.fakeDir, "vp-delegations.jsonl");
      writeJson(fixture.registryPath, {
        projects: [
          {
            ...fixture.project,
            typecheckPerformance: undefined,
            typecheckSetup: {
              enabled: true,
              nodeVersion: pin,
              packageManager: manager.name,
              packageManagerVersion: manager.version,
              lockfile: manager.lockfile,
              requiredOutputs: ["node_modules/installed"],
            },
          },
        ],
      });
      git(fixture.fixtureRoot, ["add", "registry.json"]);
      commit(fixture.fixtureRoot, "pin the fixture runtime");
      fs.writeFileSync(
        path.join(fixture.fakeDir, "vp"),
        readToolingProgram("commands/typecheck-dependency-prepare/runtime.js.in", {
          NODE: process.execPath,
          PIN: JSON.stringify(pin),
          VERSION: reported,
          DELEGATION_PATH: JSON.stringify(delegationPath),
        }),
        { mode: 0o755 },
      );
      const result = run(fixture);
      if (error) {
        assert.equal(result.status, 1);
        assert.match(result.stderr, error);
        assert.ok(!fs.existsSync(artifactPath(fixture)));
        assert.ok(!fs.existsSync(fixture.invocationPath));
        assert.ok(!fs.existsSync(delegationPath));
        return;
      }
      assert.equal(result.status, 0, result.stderr);
      const delegations = fs
        .readFileSync(delegationPath, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as string[]);
      assert.ok(
        delegations.some((delegation) =>
          isDeepStrictEqual(delegation, ["corepack", ...expectedInvocationArgs(manager)]),
        ),
        "install must run through the selected vp runtime",
      );
      assert.ok(
        fs.existsSync(fixture.invocationPath),
        "the delegated install must reach the manager",
      );
      const artifact = JSON.parse(fs.readFileSync(artifactPath(fixture), "utf8"));
      assert.equal(artifact.evidence.runtime.version, pin);
      assert.equal(artifact.packageManager.version, manager.version);
    } finally {
      cleanup(fixture);
    }
  });
}
