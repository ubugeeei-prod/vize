import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { elkApp, VIZE_BIN, requireVizeBin } from "../../_helpers/apps.ts";
import { prepareLintFixtureDependencies } from "../../_helpers/lint-fixture-dependencies.ts";
import { assertSnapshot } from "../../_helpers/snapshot.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_DIR = path.join(__dirname, "__snapshots__");
const app = elkApp;
let fixture: ReturnType<typeof prepareLintFixtureDependencies>;

interface LintFileResult {
  file: string;
  errorCount: number;
  warningCount: number;
}

describe(`${app.name} lint (linter)`, () => {
  // Lint the installed project, as its users do: Vize recognizes a Nuxt
  // project by its installed `nuxt` and only then knows Nuxt's auto-imports.
  before(() => {
    requireVizeBin();
    fixture = prepareLintFixtureDependencies(app);
  });
  after(() => fixture?.verify());

  it("vize lint does not crash and snapshot matches", () => {
    const lintConfig = fixture.app.lint!;
    const patterns = lintConfig.patterns.map((p) => `'${p}'`).join(" ");
    // The snapshot records warnings too, so `--quiet` (errors only) is not passed.
    const cmd = `${VIZE_BIN} lint ${patterns} --format json`;
    console.log(`Running: ${cmd}`);

    let stdout: string;
    try {
      stdout = execSync(cmd, {
        cwd: lintConfig.cwd,
        timeout: 120_000,
        maxBuffer: 100 * 1024 * 1024,
      }).toString();
    } catch (e: any) {
      if (e.status === 1 && e.stdout) {
        stdout = e.stdout.toString();
      } else {
        throw new Error(`vize lint crashed (exit code ${e.status}): ${e.stderr?.toString()}`);
      }
    }

    // Re-parse and pretty-print for stable snapshot
    const parsed = JSON.parse(stdout) as LintFileResult[];
    assert.ok(Array.isArray(parsed) && parsed.length > 0, "lint should produce results");
    const prettyOutput = JSON.stringify(parsed, null, 2).replaceAll(lintConfig.cwd, "<cwd>") + "\n";

    console.log(`fileCount=${parsed.length}`);
    assertSnapshot(SNAPSHOT_DIR, `${app.name}-lint`, prettyOutput);
  });
});
