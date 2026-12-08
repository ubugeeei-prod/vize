import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { assertScopedVueHelperConfig } from "../../tools/support/ci/vue-helper-config.ts";

const generated = resolve("target/helper-config-contract/generated");
const configFile = resolve(generated, "apps/web/tsconfig.json");
const scoped = resolve(generated, "apps/web/__vize_helpers.d.ts");
const unscoped = resolve(generated, "__vize_helpers.d.ts");
const check = (config: unknown) =>
  assertScopedVueHelperConfig(config, configFile, scoped, unscoped);
const helper = "../../apps/web/__vize_helpers.d.ts";

for (const field of ["files", "include"]) {
  test(`native helper receipt accepts the scoped helper in generated ${field}`, () => {
    check({ [field]: [helper, "../../apps/web/Counter.vue.ts"] });
    check({ [field]: ["./__vize_helpers.d.ts"] });
    check({ [field]: [scoped] });
  });
  test(`native helper receipt rejects missing, foreign and malformed ${field}`, () => {
    for (const roots of [
      [],
      ["../../__vize_helpers.d.ts"],
      ["Counter.vue.ts"],
      null,
      helper,
      [42],
      [null],
    ]) {
      assert.throws(() => check({ [field]: roots }));
    }
    assert.throws(() => check({ [field]: [helper, "../../__vize_helpers.d.ts"] }));
  });
}

test("native helper receipt validates both root fields and preserves scope exclusions", () => {
  check({ files: [helper], include: ["Counter.vue.ts"] });
  check({ include: [helper], files: ["Counter.vue.ts"] });
  assert.throws(() => check({ files: [helper], include: ["../../__vize_helpers.d.ts"] }));
  assert.throws(() => check({ include: [helper], files: ["../../__vize_helpers.d.ts"] }));
  assert.throws(() => check({ files: [helper], include: "malformed" }));
  for (const config of [null, [], {}, "foreign"]) assert.throws(() => check(config));
});
