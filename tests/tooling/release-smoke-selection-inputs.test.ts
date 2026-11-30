// Release smokes run stubbed installs, fixture projects and release commands,
// not product builds, so their audited release scopes decide. The commands they
// spawn by path bring imports that never enter their closures: those imports
// must be scope inputs.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join, matchesGlob } from "node:path";
import { test } from "node:test";
import { cacheInputs } from "../../tools/config/vite-plus/task-inputs.ts";
import { toolingTestScopes } from "../../tools/config/vite-plus/tooling-test-scopes.ts";
import {
  localImportInputs,
  proseReferences,
  toolingTestFiles,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";
import { readRepoFile, root } from "./support/github-workflows.ts";

const spawnedCommand = /^tools\/commands\/.+\.[cm]?[jt]s$/u;
const releaseScopes = new Set(["toolingReleaseSurfaces", "toolingReleaseContracts"]);
// Audited with the source CLI or a nonliteral import: broad tooling inputs.
const broad = new Set(["musl", "init-typecheck"]);

const smokes = toolingTestFiles(root).filter((file: string) => {
  const name = /\/release-smoke-([\w-]+)\.test\./u.exec(file)?.[1];
  return file.includes("/release/") && name !== undefined && !broad.has(name);
});

test("release smokes cover the imports of every command they name by path", () => {
  let named = 0;
  for (const file of smokes) {
    const scope = toolingTestScopes.find((entry) =>
      entry.tests.some((glob) => matchesGlob(file, glob)),
    )?.input;
    assert.equal(scope !== undefined && releaseScopes.has(scope), true, file);
    const closure = localImportInputs(file);
    assert.equal(closure.complete, true, file);
    const inputs = cacheInputs[scope as keyof typeof cacheInputs];
    const commands = new Set<string>(
      closure.files.flatMap((member: string) =>
        (proseReferences(readRepoFile(member)) as string[]).filter(
          (reference) => spawnedCommand.test(reference) && existsSync(join(root, reference)),
        ),
      ),
    );
    for (const command of commands) {
      named += 1;
      const spawned = localImportInputs(command);
      assert.equal(spawned.complete, true, command);
      for (const input of spawned.files)
        assert.equal(
          closure.files.includes(input) || inputs.some((glob) => matchesGlob(input, glob)),
          true,
          `${file} runs ${command}, which imports ${input}`,
        );
    }
  }
  assert.notEqual(named, 0);
});
