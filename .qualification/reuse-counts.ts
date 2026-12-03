/** Reconcile native launch receipts without executing any product. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { object } from "./schema.ts";
import { readReusedRecords } from "./reuse-producer.ts";

function receipts(root: string): string[] {
  const rows: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      assert(!entry.isSymbolicLink());
      if (entry.isDirectory()) walk(file);
      else if (entry.name === "invocation.json") rows.push(file);
    }
  };
  walk(root);
  return rows.sort();
}
export function reconcileShippingCounts(): void {
  const records = readReusedRecords(),
    directBinaries = new Set(Object.values(records).map((row) => row.cli.path));
  const roots = new Set<string>();
  const lanes = [
    {
      root: "evidence/discovery-cli-raw",
      count: 1736,
      measured: 1728,
      anchors: /\/initial\/invocation\.json$/u,
    },
    {
      root: "evidence/full-cli/timing",
      count: 392,
      measured: 378,
      anchors: /\/initial-(?:base|head)\/invocation\.json$/u,
    },
    { root: "evidence/full-cli/build-artifacts", count: 2, measured: 0, anchors: /./u },
  ];
  const census: unknown[] = [];
  let measured = 0,
    untimedDirect = 0;
  for (const lane of lanes) {
    const files = receipts(lane.root);
    assert.equal(files.length, lane.count);
    let currentMeasured = 0;
    for (const file of files) {
      const receipt: unknown = JSON.parse(readFileSync(file, "utf8"));
      assert(object(receipt) && object(receipt.command) && object(receipt.cache));
      assert(
        typeof receipt.command.executable === "string" &&
          directBinaries.has(receipt.command.executable),
        "every measured command is a direct audited native ELF",
      );
      assert.equal(receipt.cache.emptyBefore, true);
      assert(typeof receipt.cache.root === "string");
      assert.equal(roots.has(receipt.cache.root), false);
      roots.add(receipt.cache.root);
      assert.equal(existsSync(receipt.cache.root), false);
      if (!lane.anchors.test(file)) currentMeasured++;
    }
    assert.equal(currentMeasured, lane.measured);
    measured += currentMeasured;
    untimedDirect += files.length - currentMeasured;
    census.push({
      root: lane.root,
      receipts: files.length,
      measured: currentMeasured,
      executableAuthority: "direct byte-exact producer normal ELF",
    });
  }
  const semanticFiles = receipts("evidence/full-cli/qualification");
  assert.equal(semanticFiles.length, 40);
  const nativeControls = receipts("evidence/full-cli/native-control");
  assert.equal(nativeControls.length, 4);
  const gateFiles = receipts("evidence/native-gates");
  assert.equal(gateFiles.length, 4);
  for (const file of [...semanticFiles, ...nativeControls]) {
    const receipt: unknown = JSON.parse(readFileSync(file, "utf8"));
    assert(
      object(receipt) && object(receipt.command) && typeof receipt.command.executable === "string",
    );
    assert(
      directBinaries.has(receipt.command.executable),
      "all44 untimed semantic/control calls are direct authenticated normal ELFs",
    );
  }
  for (const file of [...semanticFiles, ...nativeControls, ...gateFiles]) {
    const receipt: unknown = JSON.parse(readFileSync(file, "utf8"));
    assert(object(receipt) && object(receipt.cache) && object(receipt.command));
    assert(typeof receipt.command.executable === "string");
    assert.equal(receipt.cache.emptyBefore, true);
    assert(typeof receipt.cache.root === "string");
    assert.equal(roots.has(receipt.cache.root), false);
    roots.add(receipt.cache.root);
    assert.equal(existsSync(receipt.cache.root), false);
  }
  assert.equal(measured, 2106);
  assert.equal(untimedDirect, 24);
  writeFileSync(
    "evidence/native-call-census.json",
    `${JSON.stringify(
      {
        measuredNativeCalls: measured,
        directUntimedAnchorsAndArtifacts: untimedDirect,
        untimedSemanticNativeCalls: 40,
        untimedNativeControlCalls: 4,
        untimedVersionNativeCalls: 2,
        totalNativeCalls: 2176,
        nonNativeGlibcInspectionCalls: 2,
        freshUniqueCleanedCacheOwners: roots.size,
        diagnosticProbeCalls: 0,
        measuredExecutables:
          "all2106 direct authenticated normal ELF;40semantic+4controls also direct, no executed proxy",
        census,
      },
      null,
      2,
    )}\n`,
  );
  assert.equal(roots.size, 2178);
}
