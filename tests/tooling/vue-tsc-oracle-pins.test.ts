import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { workspace } from "./support/upstream/vue-language-tools.ts";
import {
  currentVueTsc,
  listPins,
  oracleInputs,
  oracleKey,
  pinDirectory,
  pinnedResolutions,
  pinnedRun,
  readPin,
  verifyResolution,
} from "./support/vue-tsc-oracle-pins.ts";

function caught(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return (error as Error).message;
  }
  return "did not throw";
}

test("an input set without a pin fails with the recording instruction", (t) => {
  const directory = workspace("vue-tsc-oracle-unpinned-");
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, "tsconfig.json"), '{ "include": ["*.ts"] }\n');
  fs.writeFileSync(path.join(directory, "unpinned.ts"), `export const at = ${Date.now()};\n`);
  const inputs = oracleInputs(directory);
  assert.equal(readPin(inputs.key), undefined);
  assert.equal(
    caught(() => pinnedRun(directory)),
    `vue-tsc oracle has no pin ${inputs.key} for inputs [tsconfig.json, unpinned.ts] ` +
      `(vue-tsc ${inputs.vueTsc}). Record it with VIZE_VUE_TSC_ORACLE=record node --test ` +
      "<this test file>, then commit tests/tooling/fixtures/vue-tsc-oracle.",
  );
});

test("the key covers every visible file and nothing vize-only", (t) => {
  const directory = workspace("vue-tsc-oracle-key-");
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.mkdirSync(path.join(directory, "src"));
  fs.writeFileSync(path.join(directory, "tsconfig.json"), "{}\n");
  fs.writeFileSync(path.join(directory, "src/a.ts"), "export {};\n");
  const base = oracleInputs(directory);
  assert.deepEqual(base.files, { "src/a.ts": "export {};\n", "tsconfig.json": "{}\n" });
  assert.deepEqual(base.modules, { "": "tests/node_modules" });
  fs.writeFileSync(path.join(directory, "vite.config.mjs"), "export default { vue: {} };\n");
  const withConfig = oracleInputs(directory);
  assert.equal(withConfig.key, base.key);
  assert.deepEqual(withConfig.vizeOnly, ["vite.config.mjs"]);
  fs.writeFileSync(path.join(directory, "src/a.ts"), "export {}; \n");
  assert.notEqual(oracleInputs(directory).key, base.key);
  fs.writeFileSync(path.join(directory, "src/a.ts"), "export {};\n");
  fs.writeFileSync(path.join(directory, "src/b.d.ts"), "");
  assert.notEqual(oracleInputs(directory).key, base.key);
});

test("every committed pin is keyed by its own inputs and current packages", () => {
  const keys = listPins();
  assert.notEqual(keys.length, 0);
  const resolutions = new Set<string>();
  for (const key of keys) {
    const pin = readPin(key);
    assert.ok(pin);
    assert.equal(pin.schema, "vize.vue-tsc-oracle.pin");
    assert.equal(oracleKey(pin.vueTsc, pin.modules, pin.files), key, `${key} is not its own key`);
    assert.equal(
      pin.vueTsc,
      currentVueTsc(),
      `${key}: vue-tsc changed; run node tools/commands/fixtures/vue-tsc-oracle-pins.ts refresh`,
    );
    assert.ok(pin.result.status === 0 || pin.result.status === 2, key);
    verifyResolution(pin.resolution, key);
    resolutions.add(pin.resolution);
  }
  assert.deepEqual(pinnedResolutions().sort(), [...resolutions].sort(), pinDirectory);
});
