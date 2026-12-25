import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

import {
  inversePatinaPublicApiDocs,
  publicApiDocSourcePaths,
} from "./support/lint-preset-latest-default-expansion.ts";

void test("public API docs have one exact finite inverse", () => {
  for (const name of publicApiDocSourcePaths) {
    const live = fs.readFileSync(recordedSource(name));
    inversePatinaPublicApiDocs(name, live);
    for (const changed of [
      live.subarray(0, live.length - 1),
      Buffer.concat([live, Buffer.from("\n")]),
      Buffer.concat([Buffer.from("// unrelated\n"), live]),
    ])
      assert.throws(() => inversePatinaPublicApiDocs(name, changed));
  }
});
