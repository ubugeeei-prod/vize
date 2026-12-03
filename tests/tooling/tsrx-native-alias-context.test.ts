/** Complete retained7.0.2 context replay; aliases never supply native/source coverage. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { nativeContextFixture } from "./tsrx-native-context-fixture.ts";
import { validateNativeCache } from "../../tools/benchmarks/scripts/tsrx-observation/native-checked-cache.ts";
import type { RawCacheSnapshot } from "../../tools/benchmarks/scripts/tsrx-observation/raw-cache-snapshot.ts";

type Fixture = ReturnType<typeof nativeContextFixture>;
function validate(f: Fixture, snapshot: RawCacheSnapshot) {
  const rows = snapshot.files.map((row) => ({ ...row, path: join(row.root, row.path) }));
  return validateNativeCache(
    {
      root: f.lease.cache.root,
      evidence: join(f.directory, "validation"),
      files: rows.filter((row) => row.path.endsWith(".tsbuildinfo")),
      inputs: rows,
    },
    false,
    f.context,
  );
}
const aliasCases: [string, (f: Fixture) => string, RegExp][] = [
  ["required native buildinfo", (f) => f.nativeFile, /actual Corsa build-info required/],
  ["required paired receipt", (f) => f.receiptFile, /actual nonempty native receipt required/],
  [
    "required generated config",
    (f) => join(f.generated, "tsconfig.json"),
    /retained generated config\/root source required/,
  ],
  [
    "required generated root source",
    (f) => join(f.generated, "src/App.vue.ts"),
    /retained generated config\/root source required/,
  ],
  [
    "required native directory",
    (f) => dirname(f.nativeFile),
    /actual nonempty native receipt required/,
  ],
  [
    "required generated project ancestor",
    (f) => f.generated,
    /actual nonempty native receipt required/,
  ],
];
for (const [name, select, reason] of aliasCases)
  test(`complete native context refuses ${name} available only through an alias`, () => {
    const f = nativeContextFixture();
    try {
      const original = select(f),
        external = join(f.directory, "external-required-member");
      fs.renameSync(original, external);
      fs.symlinkSync(external, original);
      const snapshot = f.snapshot();
      const link = snapshot.members.find(
        (row) => row.kind === "symlink" && row.original === original,
      );
      assert(link && link.kind === "symlink");
      assert.deepEqual(link.linkTarget, Buffer.from(external));
      assert.equal(
        snapshot.files.some(
          (row) => row.original === original || row.original.startsWith(original + "/"),
        ),
        false,
      );
      assert.throws(() => validate(f, snapshot), reason);
      assert.equal(fs.readlinkSync(original), external);
      assert(fs.existsSync(external));
    } finally {
      f.cleanup();
    }
  });
test("regular complete native context tolerates an unrelated link with target bytes excluded from coverage", () => {
  const f = nativeContextFixture();
  try {
    const external = join(f.directory, "external-unrelated-provider"),
      alias = join(f.generated, "unrelated-provider");
    fs.mkdirSync(external);
    const foreign = Buffer.from([0xff, 0xfe, 0, 91, 42]);
    fs.writeFileSync(join(external, "foreign-native.tsbuildinfo"), foreign);
    fs.symlinkSync(external, alias);
    const snapshot = f.snapshot();
    const link = snapshot.members.find((row) => row.kind === "symlink" && row.original === alias);
    assert(link && link.kind === "symlink");
    assert.deepEqual(link.linkTarget, Buffer.from(external));
    assert.equal(
      snapshot.files.some(
        (row) => row.original.startsWith(alias + "/") || row.data.equals(foreign),
      ),
      false,
    );
    const result = validate(f, snapshot);
    assert.equal(result.programs.length, 1);
    assert.equal(result.receipts.length, 1);
    assert.equal(result.programs[0]!.entry.original, f.nativeFile);
    assert.equal(result.receipts[0]!.entry.original, f.receiptFile);
    assert.equal(fs.readlinkSync(alias), external);
  } finally {
    f.cleanup();
  }
});
