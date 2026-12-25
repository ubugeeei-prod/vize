import assert from "node:assert/strict";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  array,
  decode,
  json,
  object,
  parse,
  run,
  sha,
  string,
  writeJson,
  type Json,
} from "./literal-style-io.ts";

export const creusotRevision = "65349025c67e69fcd7479f1f420fa5904f69bc27";
export const creusotWrapperSha256 =
  "b4bdf19b4c3abbdeb51a3b22bdce58d2e517bdc78f01349fcb2497d5c0bdb2e6";
export const metadataCounts = {
  "Cargo.lock": 497,
  "shared/incremental/providers/graph/Cargo.lock": 203,
  "language_tools/editors/zed/Cargo.lock": 86,
  "tests/formal/creusot/Cargo.lock": 44,
} as const;

export function verifyCreusot(source: string, artifacts: string): string {
  const selected = process.env.VIZE_LITERAL_CREUSOT_SOURCE;
  if (selected === undefined) throw new Error("Pinned Creusot source is required");
  const checkout = realpathSync(selected);
  assert.equal(
    checkout,
    join(dirname(realpathSync(source)), "creusot-context"),
    "Creusot checkout must be outside and beside source",
  );
  assert.equal(
    decode(
      run("git", ["-C", checkout, "rev-parse", "HEAD"], source, artifacts, "creusot-revision"),
    ).trim(),
    creusotRevision,
  );
  assert.equal(
    decode(
      run("git", ["-C", checkout, "status", "--porcelain"], source, artifacts, "creusot-status"),
    ),
    "",
    "pinned Creusot checkout unchanged",
  );
  const flake = object(
    parse(readFileSync(join(source, ".x/nix/creusot/flake.lock"))),
    "owning Creusot flake",
  );
  const pinned = object(
    object(object(flake.nodes, "flake nodes").creusot, "Creusot input").locked,
    "locked Creusot input",
  );
  assert.equal(pinned.rev, creusotRevision, "actual owning flake revision");
  const wrapper = readFileSync(join(checkout, "nix/creusot/mkCreusotWrapped.nix"));
  writeFileSync(join(artifacts, "creusot-wrapper.bin"), wrapper);
  assert.equal(sha(wrapper), creusotWrapperSha256, "exact audited upstream wrapper bytes");
  const standard = realpathSync(join(checkout, "creusot-std"));
  writeJson(join(artifacts, "creusot-context.json"), {
    revision: creusotRevision,
    wrapperSha256: sha(wrapper),
    creusotStdPath: standard,
    owningPatch: "patch.crates-io.creusot-std.path",
    ownerRun: 46934025055,
    ownerArtifactSha256: "f246dc2352d0bb3b2dff68ee594f6890bfdaffcd8ce177a22e9ec3d8ff0b75d8",
  });
  return standard;
}

export function validateMetadata(value: unknown, expectedCount: number, standard?: string): Json {
  const metadata = object(value, "full locked metadata");
  const packages = array(metadata.packages, "complete packages").map((value) =>
    object(value, "package"),
  );
  const nodes = array(
    object(metadata.resolve, "complete resolve").nodes,
    "complete resolver nodes",
  ).map((value) => object(value, "resolver node"));
  assert.equal(packages.length, expectedCount, "actual owning package count");
  assert.equal(nodes.length, expectedCount, "actual owning resolver count");
  const packageIds = packages.map((value) => string(value.id, "package ID"));
  const nodeIds = nodes.map((value) => string(value.id, "resolver ID"));
  assert.equal(new Set(packageIds).size, expectedCount, "unique package IDs");
  assert.equal(new Set(nodeIds).size, expectedCount, "unique resolver IDs");
  assert.deepEqual(
    [...nodeIds].sort(),
    [...packageIds].sort(),
    "complete package/resolver identity sets",
  );
  for (const node of nodes)
    for (const dependency of array(node.deps, "complete node dependencies"))
      assert.ok(
        packageIds.includes(
          string(object(dependency, "dependency").pkg, "resolved dependency package"),
        ),
        "dependency remains in complete graph",
      );
  const pin19 = packages.filter((value) => value.name === "pin-project-lite");
  assert.equal(pin19.length, 1, "one resolved pin-project-lite");
  const pin = pin19.at(0);
  if (pin === undefined) throw new Error("Missing pin-project-lite");
  assert.equal(pin.version, "0.2.19", "resolved pin19");
  assert.equal(pin.source, "registry+https://github.com/rust-lang/crates.io-index");
  if (standard !== undefined) {
    const std = packages.filter((value) => value.name === "creusot-std");
    assert.equal(std.length, 1, "one owning Creusot standard library");
    const selected = std.at(0);
    if (selected === undefined) throw new Error("Missing Creusot standard library");
    assert.equal(selected.version, "0.14.0");
    assert.equal(selected.source, null, "Creusot standard library is the pinned path package");
    assert.equal(
      selected.manifest_path,
      join(standard, "Cargo.toml"),
      "exact owning wrapper patch target",
    );
  }
  return json({
    packages: packages.length,
    resolverNodes: nodes.length,
    pinProjectLite: "0.2.19",
    creusotStdPath: standard ?? null,
  });
}
