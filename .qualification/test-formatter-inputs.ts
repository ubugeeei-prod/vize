import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { formatterCorpusInventory, replaceVueProvider } from "./formatter-inputs.ts";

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

test("full corpus custody includes new hidden/cache/output files and refuses links", () => {
  const owner = mkdtempSync(join(tmpdir(), "vize-formatter-corpus-control-"));
  try {
    writeFileSync(join(owner, "Component0000.vue"), "<template><div /></template>\n");
    const before = formatterCorpusInventory(owner);
    for (const name of [".vize", "dist", "node_modules"]) {
      mkdirSync(join(owner, name));
      writeFileSync(join(owner, name, "new-state"), "synthetic cache data");
    }
    const after = formatterCorpusInventory(owner);
    assert.notEqual(after.sha256, before.sha256);
    assert.deepEqual(
      after.files.map((file) => file.path),
      [".vize/new-state", "Component0000.vue", "dist/new-state", "node_modules/new-state"],
    );
    symlinkSync(join(owner, "Component0000.vue"), join(owner, "linked.vue"));
    assert.throws(() => formatterCorpusInventory(owner), /must not escape through links/u);
  } finally {
    rmSync(owner, { recursive: true, force: true });
  }
});
