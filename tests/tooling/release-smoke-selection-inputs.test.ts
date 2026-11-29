// Release-smoke contracts run stubbed installs, fixture projects and release
// commands, not product builds. Their audited release scopes decide only when
// their import closures are complete, and the commands they spawn by path
// bring imports that never enter those closures: both are derived here.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, matchesGlob } from "node:path";
import { after, test } from "node:test";
import { cacheInputs } from "../../tools/config/vite-plus/task-inputs.ts";
import { toolingTestScopes } from "../../tools/config/vite-plus/tooling-test-scopes.ts";
import {
  localImportInputs,
  planToolingTests,
  proseReferences,
} from "../../tools/support/compat/github/plan-tooling-tests.mjs";
import { readRepoFile, root } from "./support/github-workflows.ts";

const smokes = [
  "bun",
  "init-child-outcome",
  "init-config-free",
  "init-fresh",
  "init-js-manager-plans",
  "init-machine-output",
  "init-nuxt",
  "init-paths",
  "init-toolchain",
  "init-yarn-checkjs",
  "native-binding",
  "typescript-runtime",
].map((name) => `tests/tooling/release/release-smoke-${name}.test.ts`);

const scopeOf = (file: string) =>
  toolingTestScopes.find((entry) => entry.tests.some((glob) => matchesGlob(file, glob)))?.input;
const releaseScopes = new Set(["toolingReleaseSurfaces", "toolingReleaseContracts"]);

test("every release smoke has a complete closure under an audited release scope", () => {
  for (const file of smokes) {
    assert.equal(releaseScopes.has(scopeOf(file) ?? ""), true, file);
    assert.equal(localImportInputs(file).complete, true, file);
  }
});

test("commands a smoke names by path are covered through their own imports", () => {
  let named = 0;
  for (const file of smokes) {
    const closure = localImportInputs(file);
    const inputs =
      cacheInputs[scopeOf(file) as "toolingReleaseSurfaces" | "toolingReleaseContracts"];
    const commands = new Set<string>(
      closure.files.flatMap((member: string) =>
        (proseReferences(readRepoFile(member)) as string[]).filter(
          (reference) =>
            /^tools\/commands\/.+\.(?:[cm]?[jt]s)$/u.test(reference) &&
            existsSync(join(root, reference)),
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
  assert.ok(named > 0, "no smoke names a release command any more");
});

// A checkout holding only the smokes and their closures plans in
// milliseconds. It keeps every reference a shared helper drops in the full
// checkout, so a path it leaves unselected is unselected there too.
const fixture = mkdtempSync(join(tmpdir(), "vize-release-smoke-inputs-"));
after(() => rmSync(fixture, { recursive: true, force: true }));
// Discovery directories derive from the smoke paths: a literal directory name
// would make this guard read every change beneath it.
const release = dirname(smokes[0]);
for (const directory of [release, `${dirname(release)}/davinci`])
  mkdirSync(join(fixture, directory), { recursive: true });
for (const file of new Set(smokes.flatMap((smoke) => localImportInputs(smoke).files))) {
  mkdirSync(dirname(join(fixture, file)), { recursive: true });
  cpSync(join(root, file), join(fixture, file));
}
const selected = (paths: string[]) =>
  planToolingTests(paths, { cwd: fixture }).tests.filter((file: string) => smokes.includes(file));

test("the PR planner selects the smokes for release inputs only", () => {
  assert.deepEqual(
    selected(["tools/support/command-runtime.ts"]).filter((file: string) =>
      /release-smoke-(?:bun|init-fresh)\./u.test(file),
    ),
    [
      "tests/tooling/release/release-smoke-bun.test.ts",
      "tests/tooling/release/release-smoke-init-fresh.test.ts",
    ],
  );
  // No smoke builds or runs the product, so its sources never select one.
  assert.deepEqual(selected(["crates/vize_canon/src/lib.rs", "davinci/vize_l2/src/lib.rs"]), []);
});
