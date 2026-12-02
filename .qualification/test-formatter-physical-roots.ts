/** Real local link/copy negatives; no CLI, corpus generation or product data. */
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  copyFormatterInputDirectory,
  formatterCorpusInventory,
  formatterVueInventory,
} from "./formatter-inputs.ts";
import { assertPhysicalFormatterFile } from "./formatter-physical-roots.ts";

function fixture() {
  const owner = mkdtempSync(join(tmpdir(), "vize-formatter-physical-control-"));
  const sourceOwner = join(owner, "source-owner"),
    destinationOwner = join(owner, "destination-owner"),
    source = join(sourceOwner, "corpus"),
    outside = join(owner, "outside");
  for (const directory of [sourceOwner, destinationOwner, source, outside]) mkdirSync(directory);
  for (const directory of [source, outside]) {
    writeFileSync(join(directory, "tsconfig.json"), '{"synthetic":"original bytes"}\n');
    writeFileSync(join(directory, "keep.txt"), "unchanged fixture bytes\n");
  }
  return { owner, sourceOwner, destinationOwner, source, outside };
}

for (const fault of [
  "source-root",
  "source-parent",
  "source-owner",
  "destination-root",
  "destination-parent",
  "destination-owner",
  "dangling-destination",
  "inside-source",
] as const) {
  test(`physical ${fault} refuses copy/write and preserves every outside/source byte`, () => {
    const f = fixture();
    try {
      let source = f.source,
        sourceOwner = f.sourceOwner,
        destination = join(f.destinationOwner, "copied"),
        destinationOwner = f.destinationOwner;
      if (fault === "source-root") {
        source = join(f.sourceOwner, "source-link");
        symlinkSync(f.outside, source);
      } else if (fault === "source-parent") {
        mkdirSync(join(f.outside, "nested"));
        source = join(f.sourceOwner, "source-parent-link", "nested");
        symlinkSync(f.outside, join(f.sourceOwner, "source-parent-link"));
      } else if (fault === "source-owner") {
        sourceOwner = join(f.owner, "source-owner-link");
        symlinkSync(f.sourceOwner, sourceOwner);
        source = join(sourceOwner, "corpus");
      } else if (fault === "destination-root") {
        symlinkSync(f.outside, destination);
      } else if (fault === "destination-parent") {
        symlinkSync(f.outside, join(f.destinationOwner, "parent-link"));
        destination = join(f.destinationOwner, "parent-link", "copied");
      } else if (fault === "destination-owner") {
        destinationOwner = join(f.owner, "destination-owner-link");
        symlinkSync(f.outside, destinationOwner);
        destination = join(destinationOwner, "copied");
      } else if (fault === "dangling-destination") {
        symlinkSync(join(f.outside, "missing"), destination);
      } else destination = join(f.source, "new-copy");
      const beforeSource = formatterCorpusInventory(f.source, f.sourceOwner);
      const beforeOutside = formatterCorpusInventory(f.outside, f.owner);
      const beforeOutsideNames = readdirSync(f.outside);
      assert.throws(() => {
        copyFormatterInputDirectory({
          source,
          sourceOwner,
          destination,
          destinationOwner: fault === "inside-source" ? f.sourceOwner : destinationOwner,
          kind: "corpus",
        });
        writeFileSync(join(destination, "tsconfig.json"), "escaped rewrite must never run");
      });
      assert.deepEqual(formatterCorpusInventory(f.source, f.sourceOwner), beforeSource);
      assert.deepEqual(formatterCorpusInventory(f.outside, f.owner), beforeOutside);
      assert.deepEqual(readdirSync(f.outside), beforeOutsideNames);
      assert.equal(existsSync(join(f.outside, "copied")), false);
      assert.equal(existsSync(join(f.source, "new-copy")), false);
    } finally {
      rmSync(f.owner, { recursive: true, force: true });
    }
  });
}

test("provider and corpus traversal reject a symlink root before reading metadata", () => {
  const f = fixture();
  try {
    const link = join(f.sourceOwner, "root-link");
    symlinkSync(f.outside, link);
    const original = readFileSync(join(f.outside, "tsconfig.json"));
    assert.throws(() => formatterCorpusInventory(link, f.sourceOwner), /actual non-symlink/u);
    assert.throws(() => formatterVueInventory(link, f.sourceOwner), /actual non-symlink/u);
    assert(readFileSync(join(f.outside, "tsconfig.json")).equals(original));
  } finally {
    rmSync(f.owner, { recursive: true, force: true });
  }
});

test("a valid physical copy permits only its owned metadata rewrite and preserves source", () => {
  const f = fixture();
  try {
    const destination = join(f.destinationOwner, "nested", "copy"),
      before = formatterCorpusInventory(f.source, f.sourceOwner);
    copyFormatterInputDirectory({
      source: f.source,
      sourceOwner: f.sourceOwner,
      destination,
      destinationOwner: f.destinationOwner,
      kind: "corpus",
    });
    assert.deepEqual(formatterCorpusInventory(destination, f.destinationOwner).files, before.files);
    assertPhysicalFormatterFile(join(destination, "tsconfig.json"), f.destinationOwner);
    writeFileSync(join(destination, "tsconfig.json"), "owned synthetic rewrite\n");
    assert.deepEqual(formatterCorpusInventory(f.source, f.sourceOwner), before);
    symlinkSync(join(f.outside, "keep.txt"), join(destination, "metadata-link"));
    assert.throws(
      () => assertPhysicalFormatterFile(join(destination, "metadata-link"), f.destinationOwner),
      /regular non-symlink/u,
    );
  } finally {
    rmSync(f.owner, { recursive: true, force: true });
  }
});
