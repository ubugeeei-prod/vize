/** Persist every full result before the aggregate verdict. No reference updates. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  neutralUseGroups,
  supportedAliasExports,
  type FrontendInput,
} from "../support/jsx-frontend-neutral-use-cases.ts";
import { runNeutralUseGroup } from "../support/jsx-frontend-neutral-use-worker.ts";

const script = fileURLToPath(import.meta.url);
const errorText = (error: unknown) =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);
export function runFrontendNeutralUseOracle(inputPath: string, directory: string) {
  fs.mkdirSync(directory, { recursive: true });
  const input = JSON.parse(fs.readFileSync(inputPath, "utf8")) as FrontendInput;
  const problems: { stage: string; error: string }[] = [];
  const check = (stage: string, action: () => void) => {
    try {
      action();
    } catch (error) {
      problems.push({ stage, error: errorText(error) });
    }
  };
  check("input-contract", () => {
    assert.deepEqual(
      Object.keys(input).sort(),
      ["schema", "kind", "groups", "helperAliasExports", "routes"].sort(),
    );
    assert.equal(input.schema, "vize.jsx-frontend-neutral-uses/v1");
    assert.ok(input.kind === "actual-frontend" || input.kind === "reference-as-input");
    assert.deepEqual(input.groups, neutralUseGroups);
    assert.deepEqual(input.helperAliasExports, supportedAliasExports);
    assert.equal(input.routes.length, 120);
    assert.equal(
      new Set(input.routes.map((route) => JSON.stringify([route.group, route.id, route.mapped])))
        .size,
      120,
    );
    assert.equal(
      input.routes.filter((route) => !neutralUseGroups.some((group) => group.id === route.group))
        .length,
      0,
    );
  });
  const receipts: Awaited<ReturnType<typeof runNeutralUseGroup>>[] = [];
  for (const group of neutralUseGroups) {
    const groupDirectory = path.join(directory, group.id);
    fs.mkdirSync(groupDirectory, { recursive: true });
    const stdout = fs.openSync(path.join(groupDirectory, "stdout.txt"), "w");
    const stderr = fs.openSync(path.join(groupDirectory, "stderr.txt"), "w");
    let result;
    try {
      result = spawnSync(
        process.execPath,
        [script, "--worker", group.id, inputPath, groupDirectory],
        { stdio: ["ignore", stdout, stderr] },
      );
    } finally {
      fs.closeSync(stdout);
      fs.closeSync(stderr);
    }
    fs.writeFileSync(
      path.join(groupDirectory, "process.json"),
      JSON.stringify({
        status: result.status,
        signal: result.signal,
        error: result.error?.stack ?? null,
      }) + "\n",
    );
    check(`${group.id}:worker-receipt`, () => {
      const receipt = JSON.parse(
        fs.readFileSync(path.join(groupDirectory, "receipt.json"), "utf8"),
      ) as Awaited<ReturnType<typeof runNeutralUseGroup>>;
      receipts.push(receipt);
      assert.equal(receipt.routes, group.count * 2);
      assert.equal(receipt.phases, group.count * 2 * 2 * 4);
      assert.deepEqual(receipt.problems, []);
    });
    check(`${group.id}:worker-process`, () => {
      assert.equal(result.error, undefined);
      assert.equal(result.signal, null);
      assert.equal(result.status, 0);
    });
  }
  const exports = new Set(
    input.routes.flatMap((route) =>
      route.domRuntimeImports.flatMap((packet) => packet.imports.map((row) => row.export)),
    ),
  );
  const actualImportFamilies = supportedAliasExports.filter((name) => exports.has(name));
  check("four-actual-import-families", () =>
    assert.deepEqual(actualImportFamilies, supportedAliasExports),
  );
  const receipt = {
    kind: input.kind,
    actualImportFamilies,
    groups: receipts,
    sources: receipts.reduce((n, row) => n + row.sources, 0),
    routes: receipts.reduce((n, row) => n + row.routes, 0),
    phases: receipts.reduce((n, row) => n + row.phases, 0),
    problems,
  };
  fs.writeFileSync(path.join(directory, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n");
  return receipt;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(script)) {
  try {
    if (process.argv[2] === "--worker") {
      const input = JSON.parse(fs.readFileSync(process.argv[4]!, "utf8")) as FrontendInput;
      const receipt = await runNeutralUseGroup(process.argv[3]!, input, process.argv[5]!);
      process.stdout.write(JSON.stringify(receipt) + "\n");
      process.exitCode = receipt.problems.length === 0 ? 0 : 1;
    } else {
      const receipt = runFrontendNeutralUseOracle(process.argv[2]!, process.argv[3]!);
      process.stdout.write(JSON.stringify(receipt) + "\n");
      process.exitCode = receipt.problems.length === 0 ? 0 : 1;
    }
  } catch (error) {
    const directory = process.argv[2] === "--worker" ? process.argv[5] : process.argv[3];
    if (directory) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(
        path.join(directory, "fatal.json"),
        JSON.stringify({ error: errorText(error) }) + "\n",
      );
    }
    process.stderr.write(errorText(error) + "\n");
    process.exitCode = 1;
  }
}
