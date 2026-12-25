import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { repoRoot } from "./support/release-command.ts";
import {
  getBlockedByManualPublishCrates,
  getManualPublishCrates,
  getMetadata,
  getPublishedCrates,
} from "./support/publish-crates-plan.ts";
import { rustRoots } from "../../.x/support/repository-layout.ts";

test("publish_crates script keeps publishable workspace dependencies ordered", () => {
  const publishedCrates = getPublishedCrates();
  const publishOrder = new Map(publishedCrates.map((crateName, index) => [crateName, index]));
  const packages = new Map(getMetadata().packages.map((pkg) => [pkg.name, pkg]));

  for (const crateName of publishedCrates) {
    const pkg = packages.get(crateName);
    assert.ok(pkg, `Missing package metadata for ${crateName}`);

    for (const dependency of pkg.dependencies) {
      const dependencyOrder = publishOrder.get(dependency.name);
      const strippedOnPublish = dependency.kind === "dev";
      if (!packages.has(dependency.name) || strippedOnPublish) continue;
      assert.ok(
        dependencyOrder != null,
        `${crateName} cannot depend on deferred workspace crate ${dependency.name}`,
      );
      const crateOrder = publishOrder.get(crateName);
      assert.ok(crateOrder != null, `Missing publish order for ${crateName}`);
      assert.ok(
        dependencyOrder < crateOrder,
        `${crateName} must be published after ${dependency.name}`,
      );
    }
  }
});

test("publish_crates exactly partitions every publishable workspace crate", () => {
  const releaseCrates = [
    ...getPublishedCrates(),
    ...getManualPublishCrates(),
    ...getBlockedByManualPublishCrates(),
  ];
  const workspaceSourceDirectories = [...rustRoots, path.join(".x", "upstream", "forks")];
  const publishableCrates = getMetadata()
    .packages.filter((pkg) =>
      workspaceSourceDirectories.some((directory) =>
        path.relative(repoRoot, pkg.manifest_path).startsWith(`${directory}${path.sep}`),
      ),
    )
    .filter((pkg) => pkg.publish === null || pkg.publish.length > 0)
    .map((pkg) => pkg.name);

  assert.equal(new Set(releaseCrates).size, releaseCrates.length, "release crate lists overlap");
  assert.deepEqual(releaseCrates.sort(), publishableCrates.sort());
});

test("the release plan no longer defers existing publishable crates", () => {
  assert.deepEqual(getManualPublishCrates(), []);
  assert.deepEqual(getBlockedByManualPublishCrates(), []);
});

test("published crates pin every workspace dependency to a version", () => {
  const packages = new Map(getMetadata().packages.map((pkg) => [pkg.name, pkg]));
  const unversioned = getPublishedCrates().flatMap((crateName) =>
    packages
      .get(crateName)!
      .dependencies.filter(
        (dependency) =>
          dependency.kind !== "dev" && packages.has(dependency.name) && dependency.req === "*",
      )
      .map((dependency) => `${crateName} -> ${dependency.name}`),
  );
  assert.deepEqual(unversioned, [], "cargo publish refuses a path dependency without a version");
});
