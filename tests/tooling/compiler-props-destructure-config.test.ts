import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveViteConfigExport } from "../../crates/vize_carton/src/config/loader/vite-runtime.mjs";
import { loadCompilerManifest } from "../differential/compiler.mjs";
import {
  COMPILER_PROPS_DESTRUCTURE_ROOT,
  loadConfiguredCompilerProjectInputs,
} from "../differential/compiler-configured-project.ts";
import { analyzeLegacyFix } from "../../tools/support/compat/github/report-legacy-fix-fixtures.ts";

const root = fileURLToPath(new URL("../_fixtures/differential/compiler/", import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const fixture = manifest.cases.find(
  (row: { id: string }) => row.id === `compiler/project/${COMPILER_PROPS_DESTRUCTURE_ROOT}`,
);
const prefix = "tests/_fixtures/differential/compiler/";
const envelope = (cases: unknown[]) =>
  Buffer.from(
    JSON.stringify({
      schema: "vize.differential.manifest",
      version: 1,
      baseRevision: "a".repeat(40),
      product: "compiler",
      cases,
    }),
  );
const files = () =>
  new Map<string, Buffer>(
    [
      ...fixture.inputs.files.map(
        (file: { path: string }) => `${fixture.inputs.root}/${file.path}`,
      ),
      fixture.reference.path,
    ].map((file: string) => [file, fs.readFileSync(path.join(root, file))]),
  );
function gate(row = fixture, bodies = files()) {
  return analyzeLegacyFix({
    title: "fix(compiler): honor props destructure configuration",
    paths: ["crates/vize_atelier_sfc/src/compile/props_destructure_tests.rs"],
    readFile: (side, file) =>
      file === prefix + "manifest.json"
        ? envelope(side === "base" ? [] : [row])
        : (bodies.get(file.slice(prefix.length)) ?? null),
  });
}

void test("canonical compiler script configuration preserves False, True and Error and rejects other values", async () => {
  for (const propsDestructure of [false, true, "error"] as const) {
    const result = await resolveViteConfigExport({
      vue: { compiler: { script: { propsDestructure } } },
    });
    assert.ok(typeof result === "object" && result !== null && "compiler" in result);
    assert.ok(
      typeof result.compiler === "object" &&
        result.compiler !== null &&
        "script" in result.compiler,
    );
    const script = result.compiler.script;
    assert.ok(typeof script === "object" && script !== null && "propsDestructure" in script);
    assert.equal(script.propsDestructure, propsDestructure);
  }
  for (const propsDestructure of ["false", "reactive", 0, [], {}]) {
    await assert.rejects(
      () => resolveViteConfigExport({ vue: { compiler: { script: { propsDestructure } } } }),
      /propsDestructure/,
    );
  }
});

void test("disabled props fixture and complete module are authenticated by the production loader and fix gate", () => {
  const loaded = loadCompilerManifest(path.join(root, "manifest.json")).cases.find(
    (row: { id: string }) => row.id === fixture.id,
  );
  assert.ok(loaded);
  assert.equal(
    loaded.configuredProjectFiles[1].bytes.toString(),
    "export default { vue: { compiler: { script: { propsDestructure: false } } } };\n",
  );
  assert.deepEqual(gate().products, [
    { product: "compiler", state: "new-inputs-registered", cases: [fixture.id] },
  ]);
});

void test("missing or consistently rehashed enabled/error configs cannot replace the pinned False regression", () => {
  for (const replacement of [
    null,
    Buffer.from("forged"),
    Buffer.from("export default { vue: { compiler: { script: { propsDestructure: true } } } };\n"),
    Buffer.from(
      "export default { vue: { compiler: { script: { propsDestructure: 'error' } } } };\n",
    ),
  ]) {
    const row = structuredClone(fixture);
    const bodies = files();
    const name = `${fixture.inputs.root}/vite.config.mjs.txt`;
    if (replacement === null) bodies.delete(name);
    else {
      bodies.set(name, replacement);
      row.inputs.files[1].sha256 = createHash("sha256").update(replacement).digest("hex");
    }
    assert.equal(gate(row, bodies).products[0]?.state, "invalid-manifest-or-input");
    assert.throws(() =>
      loadConfiguredCompilerProjectInputs(row, (file) => bodies.get(file) ?? null),
    );
  }
  const bodies = files();
  bodies.set(fixture.reference.path, Buffer.from("forged module"));
  assert.equal(gate(fixture, bodies).products[0]?.state, "invalid-manifest-or-input");
});
