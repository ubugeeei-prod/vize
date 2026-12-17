import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { attachNpmxWorkspaceDependencies, prepareNpmxAppCheck } from "../_helpers/npmx-check.ts";

test("check requires the generated app config without running the full postinstall", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-npmx-check-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const manifest = JSON.stringify({
    scripts: {
      postinstall:
        "vp run generate:lexicons && vp run generate:sprite && nuxt prepare && vp config",
    },
  });
  fs.writeFileSync(path.join(root, "package.json"), manifest);
  const events: string[] = [];
  const fixture = {
    root,
    runProject(args: string[]) {
      events.push(args.join(" "));
    },
    verify() {
      events.push("verify");
      assert.equal(fs.readFileSync(path.join(root, "package.json"), "utf8"), manifest);
    },
  };
  assert.throws(() => prepareNpmxAppCheck(fixture), /tsconfig\.app\.json/);
  assert.deepEqual(events, [
    "vp run --no-cache generate:lexicons",
    "verify",
    "vp run --no-cache generate:sprite",
    "verify",
    "nuxt prepare",
    "verify",
  ]);
  fs.mkdirSync(path.join(root, ".nuxt"));
  fs.writeFileSync(path.join(root, ".nuxt", "tsconfig.app.json"), "{}");
  prepareNpmxAppCheck(fixture);
});

test("the check sees workspace-specific packages without overwriting authored paths", (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vize-npmx-links-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "source");
  const installRoot = path.join(base, "install");
  for (const member of ["cli", "docs"]) {
    fs.mkdirSync(path.join(root, member), { recursive: true });
    fs.mkdirSync(path.join(installRoot, member, "node_modules"), { recursive: true });
  }
  const verify = attachNpmxWorkspaceDependencies(root, installRoot);
  verify();
  assert.throws(() => attachNpmxWorkspaceDependencies(root, installRoot), { code: "EEXIST" });
  fs.unlinkSync(path.join(root, "cli/node_modules"));
  assert.throws(verify, { code: "ENOENT" });
});
