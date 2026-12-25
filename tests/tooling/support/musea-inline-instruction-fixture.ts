import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { roleFolderPath } from "../../../.x/support/role-move-source.ts";
import { fixtureDigest } from "../../../.x/benchmarks/scripts/instruction-counts-lib.mjs";

const root = path.resolve(fileURLToPath(new URL("../../../", import.meta.url)));

interface InstructionFixtureRow {
  readonly fixture: string;
  readonly fixture_sha256: string;
  readonly instructions: number;
  readonly window: string;
}

// An archived registry names each fixture by the folder it was in at the time.
const movedFixture = (fixture: string) =>
  fixture.replace(
    /^((?:fixture:)?)(.*)$/su,
    (_, kind: string, file: string) => `${kind}${roleFolderPath(file)}`,
  );

// Run 47505840902 verifies the original 1943-byte workload and complete parser
// result against qualified source 5b9e2ecf17fcc6697e99ee75897e2404a9870fbd.
// Only this reviewed locator moves; archived registries and numeric caps stay.
export function assertActiveInstructionFixture(
  id: string,
  active: InstructionFixtureRow,
  archived: InstructionFixtureRow,
  sourceRoot: string = root,
): void {
  if (
    id !== "musea_parse_art_inline" ||
    archived.fixture !== "examples/vite-musea/src/components/MuseaBadge.vue"
  ) {
    assert.equal(active.fixture, movedFixture(archived.fixture), `${id}: active fixture changed`);
    return;
  }
  assert.equal(
    active.fixture,
    "fixture:gallery/gallery/benches/fixtures/inline-badge.vue.txt",
    `${id}: active fixture changed`,
  );
  const expected = "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d";
  assert.equal(
    archived.fixture_sha256,
    expected,
    `${id}: archived identity differs from the reviewed frozen input`,
  );
  assert.equal(
    active.fixture_sha256,
    expected,
    `${id}: identity changed without its reviewed frozen input`,
  );
  assert.equal(archived.window, "stage-return", `${id}: archived window changed`);
  assert.equal(active.window, archived.window, `${id}: active window changed`);
  assert.equal(archived.instructions, 148057, `${id}: archived cap changed`);
  assert.ok(
    Number.isSafeInteger(active.instructions) &&
      active.instructions >= 0 &&
      active.instructions <= archived.instructions,
    `${id}: active cap raised`,
  );
  assert.equal(
    fixtureDigest(sourceRoot, active.fixture, "gallery/gallery/benches/davinci_art.rs"),
    expected,
    `${id}: identity changed without its reviewed frozen input`,
  );
}
