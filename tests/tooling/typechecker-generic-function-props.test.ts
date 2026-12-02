import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readPinnedArtifact } from "../differential/harness.mjs";
import {
  genericFunctionOracle,
  genericFunctionPack,
  selectGenericFunctionAuthority,
} from "../differential/typechecker-generic-function-props.ts";
import { loadTypecheckerManifest, type TypecheckerCase } from "../differential/typechecker.ts";

const root = fileURLToPath(new URL("../_fixtures/differential/typechecker/", import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const frozen = JSON.parse(
  fs.readFileSync(path.join(root, genericFunctionPack, "cases.json"), "utf8"),
);
function original(index: number): TypecheckerCase {
  return {
    ...structuredClone(
      manifest.cases.filter((item: TypecheckerCase) => item.pack === genericFunctionPack)[index],
    ),
    diagnostics: structuredClone(frozen.cases[index].diagnostics),
  };
}

await test("the canonical manifest retains all four projects and adds only two independent strict rows", () => {
  const loaded = loadTypecheckerManifest(path.join(root, "manifest.json"));
  const rows = loaded.cases.filter((item) => item.pack === genericFunctionPack);
  assert.equal(rows.length, 4);
  for (const i of [0, 1, 2]) assert.deepEqual(rows[i], original(i));
  const before = original(3),
    selected = selectGenericFunctionAuthority(root, before);
  assert.deepEqual(before, original(3), "the historical four-row packet is never mutated");
  assert.equal(selected.diagnostics.length, 6);
  assert.deepEqual(
    selected.diagnostics.map((d) => [d.line, d.column, d.code]),
    [
      [6, 32, 2353],
      [7, 34, 2353],
      [8, 27, 2353],
      [10, 32, 2353],
      [11, 34, 2353],
      [12, 27, 2353],
    ],
  );
  assert.deepEqual(rows[3], selected);
});

await test("the pinned independent vue-tsc reproduces all six exact diagnostics from the original sources", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-generic-function-oracle-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const request = createRequire(fileURLToPath(new URL("../package.json", import.meta.url)));
  const vueTscManifest = request.resolve("vue-tsc/package.json");
  const oracleRequest = createRequire(vueTscManifest);
  assert.equal(JSON.parse(fs.readFileSync(vueTscManifest, "utf8")).version, "3.3.14");
  assert.equal(oracleRequest("typescript/package.json").version, "6.0.3");
  assert.equal(request("vue/package.json").version, "3.6.0-beta.10");
  fs.mkdirSync(path.join(directory, "node_modules"));
  fs.symlinkSync(
    fs.realpathSync(path.dirname(request.resolve("vue/package.json"))),
    path.join(directory, "node_modules/vue"),
    process.platform === "win32" ? "junction" : "dir",
  );
  for (const input of frozen.cases[3].inputs) {
    const destination = path.join(directory, input.file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(root, genericFunctionPack, input.source), destination);
  }
  const result = spawnSync(
    process.execPath,
    [
      path.join(path.dirname(vueTscManifest), "bin/vue-tsc.js"),
      "--project",
      "tsconfig.json",
      "--noEmit",
      "--pretty",
      "false",
    ],
    { cwd: directory, encoding: "utf8", timeout: 120_000 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 2);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout, readPinnedArtifact(root, genericFunctionOracle).toString("utf8"));
});

await test("the real authority refuses changed source, history, successor, raw oracle and manifest", async (t) => {
  const files = [
    "cases.json",
    "strict-functional-props-current.json",
    "strict-vue-tsc-3.3.14.txt",
    ...frozen.cases[3].inputs.map((i: { source: string }) => i.source),
  ];
  for (const file of [...files, "manifest.json"])
    await t.test(file, () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-generic-function-refusal-"));
      try {
        fs.copyFileSync(path.join(root, "manifest.json"), path.join(directory, "manifest.json"));
        fs.cpSync(path.join(root, genericFunctionPack), path.join(directory, genericFunctionPack), {
          recursive: true,
        });
        if (file === "manifest.json") {
          const changed = structuredClone(manifest);
          changed.cases.find((item: TypecheckerCase) => item.pack === genericFunctionPack).state =
            "unregistered";
          fs.writeFileSync(path.join(directory, file), JSON.stringify(changed));
        } else fs.appendFileSync(path.join(directory, genericFunctionPack, file), " ");
        assert.throws(() => selectGenericFunctionAuthority(directory, original(3)));
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
  for (const field of ["diagnostics", "sourceRevision", "inputs", "case"])
    await t.test(`historical context ${field}`, () => {
      const fixture = original(3);
      Reflect.set(fixture, field, null);
      assert.throws(() => selectGenericFunctionAuthority(root, fixture));
    });
});
