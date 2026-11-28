import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import { inventory, selectedFiles } from "./artifacts.ts";
import { SPEC } from "./design.ts";

test("artifact selection retains raw/ZIP/wrappers/bundles/locks while omitting only installed dependencies and duplicate extracted image", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "vize-resource-artifacts-"));
  try {
    const keep = [
      "native-source-image.zip",
      "native-source-image/index.js",
      "native-source-image/.artifacts/native/build-token-receipt.json",
      "build-provider/package-lock.json",
      "host-provider/package-lock.json",
      "providers.json",
      "processes/c0-r0-p0-s0.json",
      "processes/c0-r0-p0-s0-native.jsonl",
      "cohort.json",
      "analysis.json",
      "bundles/A/cli.mjs",
      "bundles/B/index.d.mts",
      "native-entry/A/native-binding.js",
      "native-entry/B/index.js",
    ];
    const omit = [
      `native-source-image/${SPEC.native.binaryName}`,
      "build-provider/node_modules/large/provider.node",
      "host-provider/node_modules/oxlint/bin/oxlint",
      "corpus/node_modules/oxlint/bin/oxlint",
    ];
    for (const file of [...keep, ...omit]) {
      mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      writeFileSync(path.join(root, file), file);
    }
    assert.deepEqual(
      selectedFiles(root)
        .map((file) => file.path)
        .sort(),
      [...keep].sort(),
    );
    inventory(root);
    const manifest = JSON.parse(
      readFileSync(path.join(root, "selection-manifest.json"), "utf8"),
    ) as { files: { path: string; sha256: string }[]; providerRetention: string };
    assert.match(manifest.providerRetention, /metadata-only/);
    assert.ok(manifest.files.every((file) => /^[a-f0-9]{64}$/.test(file.sha256)));
    assert.deepEqual(
      selectedFiles(root)
        .map((file) => file.path)
        .sort(),
      [...keep].sort(),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
