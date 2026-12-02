import assert from "node:assert/strict";
import test from "node:test";
import { replaceVueProvider } from "./formatter-inputs.ts";

test("provider relocation preserves every other config value and exact original bytes on inversion", () => {
  const original = Buffer.from(
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          paths: { vue: ["/original/vue"], other: ["./keep"] },
          custom: { ordered: [2, 1, 2] },
        },
        include: ["./*.vue"],
      },
      null,
      2,
    ) + "\n",
  );
  const derived = replaceVueProvider(original, "/original/vue", "/declared/new/vue");
  assert(replaceVueProvider(derived, "/declared/new/vue", "/original/vue").equals(original));
  assert.throws(() => replaceVueProvider(original, "/wrong/provider", "/new/vue"));
  assert.throws(() =>
    replaceVueProvider(Buffer.from(original.toString().trim()), "/original/vue", "/new/vue"),
  );
});
