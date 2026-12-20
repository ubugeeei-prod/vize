import { describe, it, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { nuxtUiApp, VIZE_BIN, requireVizeBin } from "../../_helpers/apps.ts";
import { resolveNuxtChecker } from "../../_helpers/nuxt-checker.ts";
import { assertSnapshot } from "../../_helpers/snapshot.ts";
import { stringifyDiagnosticSnapshot } from "../../_helpers/vize-check.ts";
import { normalizeTargetParameterLabels } from "../_helpers/diagnostics.ts";
import { retainAppCheckPacket } from "../../_helpers/app-check-packet.ts";
import { prepareNuxtCheckFixture } from "../../_helpers/nuxt-check-prepare.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_DIR = path.join(__dirname, "__snapshots__");
const app = nuxtUiApp;

describe(`${app.name} check (type checker)`, () => {
  before(() => {
    requireVizeBin();
    prepareNuxtCheckFixture({
      name: app.name,
      sourceDir: app.check!.cwd,
      prepareArgs: ["-y", "pnpm@10", "dev:prepare"],
      prepareTimeoutMs: 900_000,
    });
  });

  it("vize check does not crash and snapshot matches", () => {
    const checkConfig = app.check!;
    const checker = resolveNuxtChecker();
    const args = [
      "check",
      ...checkConfig.patterns,
      "--format",
      "json",
      "--quiet",
      "--corsa-path",
      checker,
    ];
    const cmd = [VIZE_BIN, ...args].map((arg) => JSON.stringify(arg)).join(" ");
    console.log(`Running: ${cmd}`);

    let stdout: string;
    try {
      stdout = execFileSync(VIZE_BIN, args, {
        cwd: checkConfig.cwd,
        timeout: 300_000,
        maxBuffer: 100 * 1024 * 1024,
      }).toString();
    } catch (e: any) {
      if (e.status === 1 && e.stdout) {
        stdout = e.stdout.toString();
      } else {
        throw new Error(`vize check crashed (exit code ${e.status}): ${e.stderr?.toString()}`);
      }
    }

    const rawParsed = JSON.parse(stdout);
    retainAppCheckPacket({
      name: app.name,
      stdout,
      parsed: rawParsed,
      cwd: checkConfig.cwd,
      command: cmd,
      argv: [VIZE_BIN, ...args],
    });
    const parsed = normalizeTargetParameterLabels(rawParsed);
    console.log(`fileCount=${parsed.fileCount}, errorCount=${parsed.errorCount}`);
    assert.ok(parsed.fileCount > 0, "fileCount should be > 0");

    const prettyOutput = stringifyDiagnosticSnapshot(parsed, checkConfig.cwd);
    assertSnapshot(SNAPSHOT_DIR, `${app.name}-check`, prettyOutput);
  });
});
