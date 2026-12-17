import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { misskeyApp, VIZE_BIN, requireVizeBin } from "../../_helpers/apps.ts";
import { prepareLintFixtureDependencies } from "../../_helpers/lint-fixture-dependencies.ts";
import { assertSnapshot } from "../../_helpers/snapshot.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_DIR = path.join(__dirname, "__snapshots__");
const app = misskeyApp;
let fixture: ReturnType<typeof prepareLintFixtureDependencies>;

interface LintFileResult {
  file: string;
  errorCount: number;
  warningCount: number;
  messages?: Array<{
    ruleId?: string | null;
    severity?: number;
    message?: string;
    line?: number;
    column?: number;
    endLine?: number;
    endColumn?: number;
    help?: string;
  }>;
}

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

describe(`${app.name} lint (linter)`, () => {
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
        env: fixture.env,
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

    const parsed = JSON.parse(stdout) as LintFileResult[];
    assert.ok(Array.isArray(parsed) && parsed.length > 0, "lint should produce results");

    const normalized = parsed
      .map((result) => ({
        ...result,
        messages: [...(result.messages ?? [])].sort((left, right) => {
          return (
            (left.line ?? 0) - (right.line ?? 0) ||
            (left.column ?? 0) - (right.column ?? 0) ||
            (left.endLine ?? 0) - (right.endLine ?? 0) ||
            (left.endColumn ?? 0) - (right.endColumn ?? 0) ||
            compareStrings(left.ruleId ?? "", right.ruleId ?? "") ||
            compareStrings(left.message ?? "", right.message ?? "")
          );
        }),
      }))
      .sort((left, right) => compareStrings(left.file, right.file));

    const prettyOutput =
      JSON.stringify(normalized, null, 2)
        .replaceAll(lintConfig.cwd, "<cwd>")
        .replaceAll(fixture.root, "<project>") + "\n";

    console.log(`fileCount=${parsed.length}`);
    assertSnapshot(SNAPSHOT_DIR, `${app.name}-lint`, prettyOutput);
  });
});
