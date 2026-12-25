import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  extensionReleaseVersion,
  extensionVersion,
} from "../../../.x/support/release/extension-version.ts";
import { satisfiesVersionRange } from "../../../.x/support/compat/npm/smoke-release-semver.ts";
import { admitPrereleasePeer } from "../../../.x/support/release/prerelease-peer.ts";
import { replaceExtensionManifestVersion } from "../../../.x/support/release/release/preparation.ts";
import { priorReleaseCompleteness } from "../../../.x/support/release/release/main.ts";
import {
  compareReleaseVersions,
  isPublishableVersion,
  isUnclaimedVersion,
  nextReleaseVersion,
  priorReleaseVersion,
} from "../../../.x/support/release/release/versions.ts";

const claimed = ["0.474.0", "v0.935.0", "0.935.0", "v0.0.1-alpha.106", "0.0.1-alpha.106"];

test("release versions follow semver precedence", () => {
  const ordered = [
    "0.0.1-alpha.106",
    "0.935.0",
    "1.0.0-alpha.1",
    "1.0.0-alpha.2",
    "1.0.0-alpha.10",
    "1.0.0-beta.0",
    "1.0.0-rc.1",
    "1.0.0",
    "1.0.1",
  ];
  const shuffled = [...ordered].reverse();
  assert.deepEqual(
    shuffled.toSorted((left, right) => compareReleaseVersions(left, right)!),
    ordered,
  );
  assert.equal(compareReleaseVersions("1.0.0-alpha.1", "1.0.0-alpha.1"), 0);
  assert.equal(compareReleaseVersions("1.0.0-alpha.01", "1.0.0"), null);
});

test("only stable versions and numbered alphas, betas and rcs are published", () => {
  for (const version of ["0.936.0", "1.0.0-alpha.1", "1.0.0-beta.0", "1.0.0-rc.12"])
    assert.ok(isPublishableVersion(version), version);
  // npm would publish an unknown label on `latest`.
  for (const version of [
    "1.0.0-alpha",
    "1.0.0-canary.1",
    "1.0.0-alpha.01",
    "1.0.0-alpha.1+b",
    "v1.0.0",
  ])
    assert.ok(!isPublishableVersion(version), version);
});

test("a prerelease is cut above every claimed version and never blocks a stable fix", () => {
  assert.ok(isUnclaimedVersion("1.0.0-alpha.1", claimed));
  assert.ok(!isUnclaimedVersion("0.0.1-alpha.107", claimed));
  const afterAlpha = [...claimed, "v1.0.0-alpha.1", "1.0.0-alpha.1"];
  assert.ok(!isUnclaimedVersion("1.0.0-alpha.1", afterAlpha));
  assert.ok(isUnclaimedVersion("1.0.0-alpha.2", afterAlpha));
  assert.ok(isUnclaimedVersion("0.936.0", afterAlpha));
  assert.equal(nextReleaseVersion(afterAlpha), "0.936.0");
});

test("a prerelease waits for the release before it, a stable one for the last stable", async () => {
  const tags = ["v0.0.1-alpha.106", "v0.935.0", "v1.0.0-alpha.1"];
  assert.equal(priorReleaseVersion(["v0.0.1-alpha.106", "v0.935.0"], "1.0.0-alpha.1"), "0.935.0");
  assert.equal(priorReleaseVersion(tags, "1.0.0-alpha.2"), "1.0.0-alpha.1");
  assert.equal(priorReleaseVersion(tags, "0.936.0"), "0.935.0");
  assert.equal(priorReleaseVersion(tags), "0.935.0");

  const published = async () => ({ kind: "published" }) as const;
  assert.deepEqual(
    (await priorReleaseCompleteness(tags, ["0.935.0"], published, "1.0.0-alpha.2")).incomplete,
    ["npm:vize@1.0.0-alpha.1"],
  );
  assert.deepEqual(
    (await priorReleaseCompleteness(tags, ["0.935.0"], published, "0.936.0")).incomplete,
    [],
  );
});

test("editor extensions carry a numeric version between the last 0.x and 1.0", () => {
  assert.equal(extensionVersion("0.935.0"), "0.935.0");
  assert.equal(extensionVersion("1.0.0-alpha.1"), "0.1000.1");
  const ordered = [
    "0.999.0",
    ...["1.0.0-alpha.0", "1.0.0-alpha.1", "1.0.0-alpha.12", "1.0.0-beta.0", "1.0.0-rc.1"].map(
      extensionVersion,
    ),
    "1.0.0",
  ];
  for (let index = 1; index < ordered.length; index++) {
    assert.match(ordered[index], /^\d+\.\d+\.\d+$/u);
    assert.ok(compareReleaseVersions(ordered[index], ordered[index - 1])! > 0, ordered[index]);
  }
  for (const version of ["1.0.0-alpha", "0.2.0-beta.1", "1.1.0-rc.1", "0.0.0-alpha.1"])
    assert.throws(() => extensionVersion(version), /has no editor extension version/u);
});

test("an extension manifest names the release it belongs to", () => {
  const alpha = { version: "0.1000.1", releaseVersion: "1.0.0-alpha.1" };
  assert.equal(extensionReleaseVersion(alpha), "1.0.0-alpha.1");
  assert.equal(extensionReleaseVersion({ version: "0.935.0" }), "0.935.0");
  assert.throws(
    () => extensionReleaseVersion({ ...alpha, version: "0.1000.2" }),
    /does not belong/u,
  );
  assert.throws(() => extensionReleaseVersion({ version: "1.0.0-alpha.1" }), /does not belong/u);
});

test("a stamped extension manifest carries both versions and the pre-release channel", () => {
  const manifest = '{\n  "name": "vize",\n  "version": "0.935.0"\n}\n';
  assert.deepEqual(
    JSON.parse(replaceExtensionManifestVersion(manifest, "0.935.0", "1.0.0-alpha.1")),
    {
      name: "vize",
      releaseVersion: "1.0.0-alpha.1",
      vsce: { preRelease: true },
      version: "0.1000.1",
    },
  );
  assert.equal(
    replaceExtensionManifestVersion(manifest, "0.935.0", "0.936.0"),
    manifest.replace("0.935.0", "0.936.0"),
  );
});

test("open peer ranges between Vize packages admit a prerelease of the same release", () => {
  for (const [file, peer] of [
    ["builders/nuxt/package.json", "oxlint-plugin-vize"],
    ["linter/plugin-sdk/package.json", "@vizejs/native"],
  ]) {
    const manifest = JSON.parse(
      readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8"),
    ) as { peerDependencies: Record<string, string> };
    const range = manifest.peerDependencies[peer];
    assert.ok(!satisfiesVersionRange("1.0.0-alpha.1", range), "npm refuses the authored range");
    const published = admitPrereleasePeer(range, "1.0.0-alpha.1");
    for (const version of ["1.0.0-alpha.1", "1.0.0-alpha.2", "1.0.0-rc.1", "0.935.0", "1.0.0"])
      assert.ok(satisfiesVersionRange(version, published), `${file}: ${version}`);
    assert.equal(admitPrereleasePeer(range, "0.936.0"), range);
  }
  assert.equal(admitPrereleasePeer("^1.64.0", "1.0.0-alpha.1"), "^1.64.0");
});
