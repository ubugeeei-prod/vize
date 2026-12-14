import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  controlledPublishFixture,
  maxActivePublishers,
} from "./support/publish-npm-package-dirs-fixture.ts";
import { runReleaseCommand } from "./support/release-command.ts";

function manifest(root: string, index: number, patch: Record<string, unknown>) {
  const file = path.join(root, `pkg-${index}`, "package.json");
  fs.writeFileSync(
    file,
    JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), ...patch }),
  );
}

test("dependent publishers wait for visible prerequisites while independent work remains concurrent", () => {
  const f = controlledPublishFixture(4);
  try {
    manifest(f.baseDir, 0, { dependencies: { "@test/pkg-1": "1.0.0" } });
    manifest(f.baseDir, 1, { dependencies: { "@test/pkg-2": "1.0.0" } });
    const result = runReleaseCommand(
      "publish_npm_package_dirs",
      [f.baseDir, "--concurrency", "2", "--provenance", "--no-wait"],
      { env: f.env },
    );
    assert.equal(result.status, 0, result.stderr);
    const events = f.events();
    const at = (phase: string, name: string) =>
      events.findIndex((e) => e.phase === phase && e.package === name);
    assert(at("end", "pkg-2") < at("start", "pkg-1"));
    assert(at("end", "pkg-1") < at("start", "pkg-0"));
    assert.equal(maxActivePublishers(events), 2);
    for (const event of events) {
      assert.equal(event.args.includes("--no-wait"), ["pkg-0", "pkg-3"].includes(event.package));
      assert(event.args.includes("--provenance"));
      assert(event.args.includes("--prepared"));
    }
  } finally {
    f.cleanup();
  }
});

test("optional npm aliases order their provider and peer dependencies do not create cycles", () => {
  const f = controlledPublishFixture(3);
  try {
    manifest(f.baseDir, 0, { optionalDependencies: { alias: "npm:@test/pkg-1@1.0.0" } });
    manifest(f.baseDir, 1, { peerDependencies: { "@test/pkg-0": "*" } });
    const result = runReleaseCommand("publish_npm_package_dirs", [f.baseDir, "--no-wait"], {
      env: f.env,
    });
    assert.equal(result.status, 0, result.stderr);
    const events = f.events();
    assert(
      events.findIndex((e) => e.phase === "end" && e.package === "pkg-1") <
        events.findIndex((e) => e.phase === "start" && e.package === "pkg-0"),
    );
  } finally {
    f.cleanup();
  }
});

test("a failed prerequisite blocks its whole dependent chain without stopping independent packages", () => {
  const f = controlledPublishFixture(4);
  try {
    manifest(f.baseDir, 0, { dependencies: { "@test/pkg-1": "1.0.0" } });
    manifest(f.baseDir, 1, { dependencies: { "@test/pkg-2": "1.0.0" } });
    const result = runReleaseCommand(
      "publish_npm_package_dirs",
      [f.baseDir, "--concurrency", "2"],
      { env: { ...f.env, MOCK_PUBLISH_FAIL_PACKAGE: "pkg-2" } },
    );
    assert.equal(result.status, 1);
    assert.deepEqual(
      f
        .events()
        .filter((e) => e.phase === "start")
        .map((e) => e.package)
        .sort(),
      ["pkg-2", "pkg-3"],
    );
    assert.match(result.stderr, /Skipped .*pkg-0/u);
    assert.match(result.stderr, /Skipped .*pkg-1/u);
    assert.match(result.stdout, /Published 1\/4 packages/u);
  } finally {
    f.cleanup();
  }
});

test("cycles and ambiguous source directories fail before any publisher starts", () => {
  for (const mode of ["cycle", "ambiguous"]) {
    const f = controlledPublishFixture(3);
    try {
      if (mode === "cycle") {
        manifest(f.baseDir, 0, { dependencies: { "@test/pkg-1": "1.0.0" } });
        manifest(f.baseDir, 1, { dependencies: { "@test/pkg-0": "1.0.0" } });
      } else {
        manifest(f.baseDir, 1, { name: "@test/pkg-0" });
      }
      const result = runReleaseCommand("publish_npm_package_dirs", [f.baseDir], { env: f.env });
      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        mode === "cycle" ? /Dependency cycle/u : /Ambiguous npm package/u,
      );
      assert(!fs.existsSync(f.env.MOCK_PUBLISH_EVENTS));
    } finally {
      f.cleanup();
    }
  }
});
