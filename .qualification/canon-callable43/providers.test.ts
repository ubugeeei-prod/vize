import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { identity, json } from "./plan.ts";
import { admitProviders, quarantineProviders } from "./providers.ts";

function fixture(context: TestContext) {
  const base = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "callable-provider-refusal-")),
  );
  context.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const root = path.join(base, "source"),
    evidence = path.join(base, "evidence");
  const files = {
    node: path.join(base, "node-fixture"),
    corsa: path.join(root, "node_modules/@typescript/typescript-linux-x64/lib/tsc"),
    corsaPackage: path.join(root, "node_modules/@typescript/typescript-linux-x64/package.json"),
    vuePackage: path.join(root, "tests/node_modules/vue/package.json"),
  };
  for (const file of Object.values(files)) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(files.node, "source-only Node image fixture; never executed\n");
  fs.writeFileSync(files.corsa, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0]));
  fs.chmodSync(files.corsa, 0o751);
  fs.writeFileSync(
    files.corsaPackage,
    JSON.stringify({ name: "@typescript/typescript-linux-x64", version: "7.0.2" }),
  );
  fs.writeFileSync(
    files.vuePackage,
    JSON.stringify({
      name: "vue",
      version: "3.6.0-beta.10",
      types: "index.d.ts",
      main: "index.cjs",
    }),
  );
  fs.writeFileSync(
    path.join(path.dirname(files.vuePackage), "index.cjs"),
    "// resolution only; never loaded\n",
  );
  fs.writeFileSync(path.join(path.dirname(files.vuePackage), "index.d.ts"), "export {};\n");
  fs.writeFileSync(path.join(root, "tests/package.json"), "{}\n");
  return { root, evidence, files, output: path.join(evidence, "provider-quarantine/before") };
}
function assertRetained(f: ReturnType<typeof fixture>) {
  const receipt = json(path.join(f.output, "quarantine.json")) as {
    admitted: boolean;
    complete: boolean;
    members: Record<
      string,
      { retained: string; image: ReturnType<typeof identity> & { mode: number } }
    >;
  };
  assert.equal(receipt.admitted, false);
  for (const [id, original] of Object.entries(f.files)) {
    const row = receipt.members[id]!;
    assert(row);
    assert.deepEqual(fs.readFileSync(row.retained), fs.readFileSync(original));
    assert.deepEqual({ bytes: row.image.bytes, sha256: row.image.sha256 }, identity(original));
    assert.equal(row.image.mode, fs.lstatSync(original).mode);
  }
  return receipt;
}

test("corrupt ELF, package JSON/version and blocked exports retain every eligible original before refusing", (context) => {
  for (const refusal of [
    "elf",
    "utf8",
    "json",
    "corsa-version",
    "vue-json",
    "vue-version",
    "exports",
    "module",
  ]) {
    const f = fixture(context);
    if (refusal === "elf") fs.writeFileSync(f.files.corsa, "not an ELF\n");
    if (refusal === "utf8") fs.writeFileSync(f.files.corsaPackage, Buffer.from([0xff]));
    if (refusal === "json") fs.writeFileSync(f.files.corsaPackage, "{");
    if (refusal === "corsa-version")
      fs.writeFileSync(
        f.files.corsaPackage,
        JSON.stringify({ name: "@typescript/typescript-linux-x64", version: "wrong" }),
      );
    if (refusal === "vue-json") fs.writeFileSync(f.files.vuePackage, "{");
    if (refusal === "vue-version")
      fs.writeFileSync(
        f.files.vuePackage,
        JSON.stringify({ name: "vue", version: "wrong", types: "index.d.ts" }),
      );
    if (refusal === "exports")
      fs.writeFileSync(
        f.files.vuePackage,
        JSON.stringify({
          name: "vue",
          version: "3.6.0-beta.10",
          types: "index.d.ts",
          exports: { ".": "./index.cjs" },
        }),
      );
    if (refusal === "module") fs.rmSync(path.join(path.dirname(f.files.vuePackage), "index.cjs"));
    assert.throws(() => admitProviders(f.root, f.evidence, "before", f.files.node), refusal);
    assert.equal(assertRetained(f).complete, true);
    const admission = json(path.join(f.output, "admission.json")) as {
      admitted: boolean;
      complete: boolean;
    };
    assert.equal(admission.admitted, false);
    assert.equal(admission.complete, false);
  }
});
test("a missing known provider remains incomplete while other raw members survive", (context) => {
  const f = fixture(context);
  fs.rmSync(f.files.corsa);
  assert.throws(
    () => quarantineProviders(f.root, f.evidence, "before", f.files.node),
    /incomplete/,
  );
  const receipt = json(path.join(f.output, "quarantine.json")) as {
    admitted: boolean;
    complete: boolean;
    failures: string[];
    members: Record<string, unknown>;
  };
  assert.equal(receipt.admitted, false);
  assert.equal(receipt.complete, false);
  assert.equal(receipt.members.corsa, undefined);
  assert(receipt.failures.some((error) => error.startsWith("corsa:")));
  for (const id of ["node", "corsaPackage", "vuePackage"])
    assert(fs.existsSync(path.join(f.output, `${id}.image`)));
  assert.throws(() => admitProviders(f.root, f.evidence, "before", f.files.node));
  assert.equal(
    (json(path.join(f.output, "admission.json")) as { admitted: boolean }).admitted,
    false,
  );
});
test("quarantine stays non-authoritative and successful file checks bind exactly retained modes and images", (context) => {
  const f = fixture(context);
  assert.equal(quarantineProviders(f.root, f.evidence, "before", f.files.node).admitted, false);
  const result = admitProviders(f.root, f.evidence, "before", f.files.node);
  assert.equal(result.corsa, fs.realpathSync(f.files.corsa));
  assert.equal(result.vueVersion, "3.6.0-beta.10");
  const receipt = assertRetained(f);
  assert.equal(receipt.complete, true);
  assert.deepEqual(result.files[result.corsa], receipt.members.corsa!.image);
  assert.equal(
    (json(path.join(f.output, "admission.json")) as { admitted: boolean }).admitted,
    false,
  );
});
test("a repeated quarantine never overwrites prior bytes or relabels changed providers", (context) => {
  const f = fixture(context);
  quarantineProviders(f.root, f.evidence, "before", f.files.node);
  const retained = fs.readFileSync(path.join(f.output, "corsa.image"));
  fs.writeFileSync(f.files.corsa, "changed later\n");
  assert.throws(() => quarantineProviders(f.root, f.evidence, "before", f.files.node));
  assert.throws(() => admitProviders(f.root, f.evidence, "before", f.files.node));
  assert.deepEqual(fs.readFileSync(path.join(f.output, "corsa.image")), retained);
  assert.equal(
    (json(path.join(f.output, "admission.json")) as { admitted: boolean }).admitted,
    false,
  );
});
