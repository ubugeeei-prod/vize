import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { readToolingProgram } from "./support/program-path.ts";
import {
  artifactPath,
  cleanup,
  commit,
  git,
  run,
  setup,
  writeJson,
} from "./support/typecheck-dependency-prepare-fixture.ts";

for (const [pin, reported, error] of [
  ["22.22.0", "v22.22.0", null],
  ["22.22.0", "v22.21.0", /Could not select Node/u],
  ["22.x", "v22.22.0", /nodeVersion must be an exact semantic version/u],
] as const) {
  test(`typecheck setup requests Node ${pin} and observes ${reported}`, () => {
    const fixture = setup();
    try {
      const manager = fixture.packageManager;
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
          VERSION: reported,
        }),
        { mode: 0o755 },
      );
      const result = run(fixture);
      if (error) {
        assert.equal(result.status, 1);
        assert.match(result.stderr, error);
        assert.ok(!fs.existsSync(artifactPath(fixture)));
        assert.ok(!fs.existsSync(fixture.invocationPath));
        return;
      }
      assert.equal(result.status, 0, result.stderr);
      const artifact = JSON.parse(fs.readFileSync(artifactPath(fixture), "utf8"));
      assert.equal(artifact.evidence.runtime.version, pin);
      assert.equal(artifact.packageManager.version, manager.version);
    } finally {
      cleanup(fixture);
    }
  });
}
