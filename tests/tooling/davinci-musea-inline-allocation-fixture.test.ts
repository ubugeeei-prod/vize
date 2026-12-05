import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

void test("the inline Art allocation probe preserves its qualified defineArt workload", () => {
  const benchmark = readFileSync(
    new URL("../../crates/vize_musea/benches/davinci_art.rs", import.meta.url),
    "utf8",
  );
  assert.match(benchmark, /include_str!\("fixtures\/inline-badge\.vue\.txt"\)/u);
  assert.doesNotMatch(benchmark, /include_str!\([^)]*examples\//u);
  const fixture = readFileSync(
    new URL(
      "../../crates/vize_musea/benches/fixtures/inline-badge.vue.txt",
      import.meta.url,
    ),
  );
  assert.equal(fixture.length, 1943);
  assert.equal(
    createHash("sha256").update(fixture).digest("hex"),
    "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d",
  );
  const expected = JSON.parse(
    readFileSync(
      new URL(
        "../../crates/vize_musea/benches/fixtures/inline-badge.expected.json.txt",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  assert.equal(expected.filename, "");
  assert.equal(expected.source, fixture.toString("utf8"));
  assert.equal(expected.metadata.component, "./MuseaBadge.vue");
  assert.deepEqual(expected.metadata.tags, ["badge", "tag", "label"]);
  assert.deepEqual(expected.variants.map((variant: { name: string }) => variant.name), [
    "Default",
    "Variants",
    "Sizes",
  ]);
});
