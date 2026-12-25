import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import {
  lowerSfcJsxLikePlugin,
  sfcJsxFailureSite,
  type SfcJsxPacket,
} from "../../../../../tools/support/compat/v1/compiler-five-case-sfc-jsx.ts";
import * as compiler from "../compiler.ts";
import * as assembler from "../utils/index.ts";
import * as product from "./sfc-jsx.ts";

// The release qualification calls these functions from outside the package.
// Running its own call here makes a changed signature fail with the change.
for (const vapor of [false, true]) {
  for (const lang of ["jsx", "tsx"] as const) {
    void test(`the release qualification can lower a ${vapor ? "Vapor" : "VDOM"} ${lang} SFC`, () => {
      const packet: SfcJsxPacket = {
        compiledModule: null,
        assemblyOptions: null,
        assembledModule: null,
        nativeModule: null,
      };
      const messages: unknown[] = [];
      lowerSfcJsxLikePlugin({ product, compiler, assembler }, packet, {
        filename: "/project/Counter.vue",
        lang,
        source: `<script lang="${lang}">\nexport default () => <span>count</span>;\n</script>\n`,
        production: true,
        vapor,
        log:
          (level) =>
          (...args) =>
            messages.push([level, ...args]),
      });
      assert.deepEqual(messages, []);
      assert.match(packet.assembledModule!.code, /<span>count<\/span>/u);
      assert.ok(packet.nativeModule);
      assert.notEqual(packet.nativeModule.code, packet.assembledModule!.code);
      assert.doesNotMatch(packet.nativeModule.code, /=> <span>/u);
    });
  }
}

void test("the release qualification finds where a JSX failure is reported", () => {
  const packet: SfcJsxPacket = {
    compiledModule: null,
    assemblyOptions: null,
    assembledModule: null,
    nativeModule: null,
  };
  const { line } = sfcJsxFailureSite(path.resolve(import.meta.dirname, "../../../../.."));
  assert.throws(
    () =>
      lowerSfcJsxLikePlugin({ product, compiler, assembler }, packet, {
        filename: "/project/Broken.vue",
        lang: "jsx",
        source: `<script lang="jsx">\nexport default () => <div><span>x</div>;\n</script>\n`,
        production: true,
        vapor: true,
        log: () => () => {},
      }),
    (error: Error) => {
      assert.equal(error.name, "VizeSfcCompileError");
      assert.ok(error.stack?.includes(`sfc-jsx.ts:${line}:`), error.stack);
      return true;
    },
  );
});
