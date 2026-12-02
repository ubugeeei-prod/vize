import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  neutralUseGroups,
  readNeutralUsePacket,
  sourceHash,
  supportedAliasExports,
} from "./support/jsx-frontend-neutral-use-cases.ts";
import { referenceAsInput } from "./support/jsx-frontend-neutral-use-control.ts";
import {
  sameRouteWithMap,
  validateFrontendRoute,
} from "./support/jsx-frontend-neutral-use-metadata.ts";
import { runNeutralUseGroup } from "./support/jsx-frontend-neutral-use-worker.ts";

test("the unchanged six independent packets supply sixty exact original sources", () => {
  assert.equal(
    neutralUseGroups.reduce((count, group) => count + readNeutralUsePacket(group).cases.length, 0),
    60,
  );
});

test("reference-as-input exercises all120 routes and full960 phase observations", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-frontend-neutral-use-reference-"));
  const input = referenceAsInput();
  const file = path.join(directory, "reference-control-modules.json");
  fs.writeFileSync(file, JSON.stringify(input) + "\n");
  const runtime = path.join(directory, "runtime");
  const stdout = fs.openSync(path.join(directory, "stdout.txt"), "w");
  const stderr = fs.openSync(path.join(directory, "stderr.txt"), "w");
  let result;
  try {
    result = spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL("./jsx-vapor-oracle/frontend-neutral-uses.ts", import.meta.url)),
        file,
        runtime,
      ],
      { stdio: ["ignore", stdout, stderr] },
    );
  } finally {
    fs.closeSync(stdout);
    fs.closeSync(stderr);
  }
  const receipt = JSON.parse(fs.readFileSync(path.join(runtime, "receipt.json"), "utf8"));
  assert.equal(result.status, 0, fs.readFileSync(path.join(directory, "stderr.txt"), "utf8"));
  assert.equal(receipt.kind, "reference-as-input");
  assert.deepEqual(receipt.actualImportFamilies, supportedAliasExports);
  assert.equal(receipt.sources, 60);
  assert.equal(receipt.routes, 120);
  assert.equal(receipt.phases, 960);
  assert.deepEqual(receipt.problems, []);
});

test("source, map, refusal and actual import mutations fail without altering references", () => {
  const input = referenceAsInput();
  for (const original of input.routes) {
    const group = neutralUseGroups.find((group) => group.id === original.group)!;
    const reference = readNeutralUsePacket(group).cases.find((row) => row.id === original.id)!;
    validateFrontendRoute(original, group, reference);
  }
  const route = input.routes[1]!;
  const group = neutralUseGroups[0];
  const reference = readNeutralUsePacket(group).cases[0]!;
  const mutations: ((value: typeof route) => void)[] = [
    (value) => {
      value.source += "\n";
    },
    (value) => {
      value.sourceSha256 = "0".repeat(64);
    },
    (value) => {
      value.map = null;
    },
    (value) => {
      value.map = JSON.stringify({ ...JSON.parse(value.map!), sourcesContent: ["normalized"] });
    },
    (value) => {
      value.diagnostics = [{ error: true, message: "new refusal" }];
    },
    (value) => {
      value.panic = "failed";
    },
    (value) => {
      value.domRuntimeImports = [];
    },
    (value) => {
      value.domRuntimeImports[0]!.imports[0]!.alias = "_guessed";
    },
    (value) => {
      value.domRuntimeImports[0]!.runtime.name = "foreign";
    },
    (value) => {
      value.domRuntimeImports[0]!.preambleImportsLen -= 1;
    },
    (value) => {
      value.domRuntimeImports[0]!.rootIndex = 1;
    },
  ];
  for (const mutate of mutations) {
    const changed = structuredClone(route);
    mutate(changed);
    assert.throws(() => validateFrontendRoute(changed, group, reference));
  }
  const pair = input.routes.slice(0, 2);
  const changed = structuredClone(pair[1]!);
  changed.code += "\n";
  assert.throws(() => sameRouteWithMap(pair[0]!, changed));
});

test("a failed early metadata route preserves every later raw runtime packet", async () => {
  const input = referenceAsInput();
  input.routes[0]!.domRuntimeImports = [];
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "vize-frontend-neutral-use-bad-metadata-"),
  );
  const receipt = await runNeutralUseGroup("value", input, directory);
  assert.equal(receipt.routes, 22);
  assert.equal(receipt.phases, 176);
  assert.equal(receipt.failedRoutes, 1);
  assert.deepEqual(
    receipt.problems.map((problem) => problem.stage),
    ["0:metadata/maps/source", "bound-registered-string:same-emission-with-map"],
  );
  const first = JSON.parse(fs.readFileSync(path.join(directory, "route-0.json"), "utf8"));
  const last = JSON.parse(fs.readFileSync(path.join(directory, "route-21.json"), "utf8"));
  assert.deepEqual(first.actual, first.expected.expected);
  assert.deepEqual(last.actual, last.expected.expected);
  assert.deepEqual(last.problems, []);
});

test("a failed original-code execution is recorded and cannot skip remaining routes", async () => {
  const input = referenceAsInput();
  input.routes[0]!.code = "const = broken;";
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-frontend-neutral-use-bad-code-"));
  const receipt = await runNeutralUseGroup("value", input, directory);
  assert.equal(receipt.routes, 22);
  assert.equal(receipt.phases, 168);
  assert.equal(receipt.failedRoutes, 1);
  assert.deepEqual(
    receipt.problems.map((problem) => problem.stage),
    [
      "0:metadata/maps/source",
      "0:runtime-execution",
      "bound-registered-string:same-emission-with-map",
    ],
  );
  const first = JSON.parse(fs.readFileSync(path.join(directory, "route-0.json"), "utf8"));
  const last = JSON.parse(fs.readFileSync(path.join(directory, "route-21.json"), "utf8"));
  assert.equal(first.actual, null);
  assert.equal(typeof first.runtimeError, "string");
  assert.deepEqual(last.actual, last.expected.expected);
  assert.deepEqual(last.problems, []);
});

test("the additive false-children observer preserves every previous helper byte", () => {
  const file = new URL("./support/jsx-component-reference-contract.ts", import.meta.url);
  const current = fs.readFileSync(file, "utf8");
  const marker =
    "\n/** Additive observer for value/scope/original-byte packets without slot reads. */\n";
  const start = current.indexOf(marker);
  assert.notEqual(start, -1);
  assert.equal(current.indexOf(marker, start + marker.length), -1);
  assert.equal(
    sourceHash(current.slice(0, start)),
    "153ed9f47a9948c87d5cccaedc26626434add7322c2eb8770497c34f2e45e479",
  );
});
