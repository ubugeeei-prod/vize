import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { npmxApp, requireVizeAndCorsaBins } from "../../_helpers/apps.ts";
import { assertSnapshot } from "../../_helpers/snapshot.ts";
import {
  runVizeCheckJsonWithReceipt,
  stringifyDiagnosticSnapshot,
} from "../../_helpers/vize-check.ts";
import { retainAppCheckPacket } from "../../_helpers/app-check-packet.ts";
import { prepareLintFixtureDependencies } from "../../_helpers/lint-fixture-dependencies.ts";
import { runVizeCheckWithInjectedTypeError } from "../_helpers/realworld.ts";
import { prepareNpmxAppCheck } from "../../_helpers/npmx-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SNAPSHOT_DIR = path.join(__dirname, "__snapshots__");
const app = npmxApp;
let fixture: ReturnType<typeof prepareLintFixtureDependencies>;

describe(`${app.name} check (type checker)`, () => {
  before(() => {
    requireVizeAndCorsaBins();
    fixture = prepareLintFixtureDependencies(app, "check");
    prepareNpmxAppCheck(fixture);
  });
  after(() => fixture?.verify());

  it("vize check does not crash and snapshot matches", () => {
    const { cwd, patterns } = fixture.app.check!;
    const { parsed, process } = runVizeCheckJsonWithReceipt(cwd, patterns, { timeoutMs: 300_000 });
    const argv = [process.command, ...process.args];
    retainAppCheckPacket({
      name: app.name,
      stdout: process.stdout,
      parsed,
      cwd,
      command: argv.join(" "),
      argv,
    });
    console.log(`fileCount=${parsed.fileCount}, errorCount=${parsed.errorCount}`);
    assert.equal(parsed.fileCount, 374);
    assert.equal(parsed.errorCount, 0);

    const prettyOutput = stringifyDiagnosticSnapshot(parsed, cwd);
    assertSnapshot(SNAPSHOT_DIR, `${app.name}-check`, prettyOutput);
  });

  it("npmx.dev catches and repairs an injected TS2322", () => {
    // The checkout outside this fixture cannot load @nuxt/test-utils from
    // vite.config.ts. Run all three phases on the same prepared app.
    const summary = runVizeCheckWithInjectedTypeError(fixture.app);
    assert.deepEqual(summary.repairedDiagnostics, []);
    fixture.verify();
  });
});
