import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import {
  assertRouterFormattedCompilerSuccessor,
  routerFormattedCompilerSuccessor,
} from "../_helpers/vue-router-formatted-compiler-successor.ts";

const pins = {
  sourceSha256: "f5c888da7bae9c61151c7fbfde578ccdb768e75fbe2e69637d8298ca4f702c96",
  formattedSourceSha256: "28cf96bec91ca56fff12447fa4fb135c28a40586421729ff274e9c5f9764f712",
  packetSha256: "ba44075a761657226cd3dd5778f16e1a5cdd69c219f61bd362b218c248e9030c",
  codeSha256: "96aa37af88d4fb125777215fd8aaa6560c7434f89fad3964242ecfb7e524cfc2",
};
const source = {
  pinned: fs.readFileSync(
    new URL(
      "../_fixtures/compiler-patch-successors-10923/vue-router.clean.vue.txt",
      import.meta.url,
    ),
    "utf8",
  ),
  formattedSha256: pins.formattedSourceSha256,
};

test("formatted Router derives exact old pins through the reviewed complete successor chain", () => {
  const expected = routerFormattedCompilerSuccessor();
  assertRouterFormattedCompilerSuccessor(expected.raw, source, pins);
  // Complete UTF-8 capture from run 47190056773, job 144554495719.
  assert.equal(
    createHash("sha256").update(expected.raw).digest("hex"),
    "584a0f985232954504f829eaa42e21ad952b783b26bf9a553dae0dd73e667fd9",
  );
  assert.equal(expected.output.code.includes('rel: "noopener noreferrer",\n      target:'), true);
});

test("formatted Router refuses wrong sources, pins, extra changes and serialization drift", () => {
  const expected = routerFormattedCompilerSuccessor();
  for (const changed of [
    { ...source, pinned: source.pinned + "\n" },
    { ...source, formattedSha256: "0".repeat(64) },
  ])
    assert.throws(() => assertRouterFormattedCompilerSuccessor(expected.raw, changed, pins));
  for (const key of Object.keys(pins)) {
    assert.throws(() =>
      assertRouterFormattedCompilerSuccessor(expected.raw, source, {
        ...pins,
        [key]: "0".repeat(64),
      }),
    );
  }
  for (const field of Object.keys(expected.output)) {
    const missing = { ...expected.output } as Partial<typeof expected.output>;
    delete missing[field as keyof typeof missing];
    for (const altered of [
      { ...expected.output, [field]: "unrelated" },
      { ...expected.output, unknownFacet: true },
      missing,
    ]) {
      assert.throws(() =>
        assertRouterFormattedCompilerSuccessor(JSON.stringify(altered, null, 2), source, pins),
      );
    }
  }
  for (const altered of [
    expected.raw + "\n",
    JSON.stringify(expected.output),
    expected.raw.replace("required: true", "required: false"),
    expected.raw.replace("__name", "__NAME"),
  ])
    assert.throws(() => assertRouterFormattedCompilerSuccessor(altered, source, pins));
  const reversedOrder = expected.output.code.replace(
    '      rel: "noopener noreferrer",\n      target: "_blank",',
    '      target: "_blank",\n      rel: "noopener noreferrer",',
  );
  assert.notEqual(reversedOrder, expected.output.code);
  assert.throws(() =>
    assertRouterFormattedCompilerSuccessor(
      JSON.stringify({ ...expected.output, code: reversedOrder }, null, 2),
      source,
      pins,
    ),
  );
});
