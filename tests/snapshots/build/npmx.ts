import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { npmxApp, VIZE_BIN, requireVizeBin } from "../../_helpers/apps.ts";
import { assertParsesAsModule } from "../../_helpers/assertions.ts";

import { prepareLintFixtureDependencies } from "../../_helpers/lint-fixture-dependencies.ts";
import { prepareNpmxAppCheck } from "../../_helpers/npmx-check.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = npmxApp;
let fixture: ReturnType<typeof prepareLintFixtureDependencies>;

describe(`${app.name} build (compiler)`, () => {
  before(() => {
    requireVizeBin();
    fixture = prepareLintFixtureDependencies(app, "build");
    prepareNpmxAppCheck(fixture);
  });
  after(() => fixture?.verify());

  it("vize build compiles without errors", () => {
    const { cwd, patterns } = fixture.app.check!;
    assert.equal(cwd, fixture.root);
    const outDir = path.join(__dirname, "__snapshots__", `${app.name}-build-output`);
    fs.rmSync(outDir, { recursive: true, force: true });

    const args = ["build", ...patterns, "-o", outDir, "--continue-on-error"];
    console.log("Running", VIZE_BIN, args);
    const stdout = execFileSync(VIZE_BIN, args, {
      cwd,
      env: fixture.env,
      timeout: 120_000,
      maxBuffer: 100 * 1024 * 1024,
    }).toString();

    console.log(stdout);

    assert.ok(fs.existsSync(outDir), "output directory should exist");
    const jsFiles = fs
      .readdirSync(outDir, { recursive: true })
      .filter((f) => String(f).endsWith(".js"));
    console.log(`Generated ${jsFiles.length} JS files`);
    assert.ok(jsFiles.length > 0, "should produce .js output files");
  });

  it("compiled output is valid JavaScript", () => {
    const outDir = path.join(__dirname, "__snapshots__", `${app.name}-build-output`);
    if (!fs.existsSync(outDir)) {
      assert.fail("output directory does not exist - run build test first");
    }

    const jsFiles = fs
      .readdirSync(outDir, { recursive: true })
      .filter((f) => String(f).endsWith(".js"));

    for (const entry of jsFiles) {
      const file = String(entry);
      const filePath = path.join(outDir, file);
      const content = fs.readFileSync(filePath, "utf-8");
      assertParsesAsModule(content, file);
      console.log(`Valid: ${file}`);
    }
  });
});
