import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSfc } from "../../ffi/node/index.js";
import { fileURLToPath } from "node:url";
import { soleChildVueAuthority } from "../differential/formatter-sole-child-width-reference.mjs";

test("native formatter selects Vue 2 filters explicitly and defaults to Vue 3", () => {
  const source =
    "<template><p :title=\"message | format-date('en')\">{{message|format-date('en')|suffix('!')}}</p></template>\n";
  const vue2 =
    '<template>\n  <p :title="message | format-date(\'en\')">{{ message | format-date("en") | suffix("!") }}</p>\n</template>\n';
  const vue3 =
    '<template>\n  <p :title="message | (format - date(\'en\'))">{{ message | (format - date("en")) | suffix("!") }}</p>\n</template>\n';
  const authority = soleChildVueAuthority(fileURLToPath(new URL("../../", import.meta.url)));
  const row = authority.records.find((item: any) => item.id === "native-hardcoded-3");
  assert.equal(row.input.content, source);
  assert.equal(row.historical.content, vue3);
  const currentVue3 = row.expected;
  for (const vueVersion of [undefined, "3", "2", "2.7"]) {
    const options = vueVersion === undefined ? {} : { vueVersion };
    const expected = vueVersion === "2" || vueVersion === "2.7" ? vue2 : currentVue3;
    const first = formatSfc(source, options);
    assert.deepEqual(first, { code: expected, changed: true });
    for (let pass = 2; pass <= 3; pass += 1) {
      assert.deepEqual(formatSfc(first.code, options), { code: expected, changed: false });
    }
  }
  for (const vueVersion of ["unknown", "0", "2.0"]) {
    assert.throws(() => formatSfc(source, { vueVersion }), /vue.version/);
  }
});
