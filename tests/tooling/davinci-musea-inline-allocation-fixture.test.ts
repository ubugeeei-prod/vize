import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertActiveInstructionFixture } from "./support/musea-inline-instruction-fixture.ts";

void test("the inline Art allocation probe preserves its qualified defineArt workload", () => {
  const benchmark = readFileSync(
    new URL("../../crates/vize_musea/benches/davinci_art.rs", import.meta.url),
    "utf8",
  );
  assert.match(benchmark, /include_str!\("fixtures\/inline-badge\.vue\.txt"\)/u);
  assert.doesNotMatch(benchmark, /include_str!\([^)]*examples\//u);
  const fixture = readFileSync(
    new URL("../../crates/vize_musea/benches/fixtures/inline-badge.vue.txt", import.meta.url),
  );
  assert.equal(fixture.length, 1943);
  assert.equal(
    createHash("sha256").update(fixture).digest("hex"),
    "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d",
  );
  const windowsCheckout = execFileSync(
    "git",
    [
      "-c",
      "core.autocrlf=true",
      "cat-file",
      "--filters",
      "HEAD:crates/vize_musea/benches/fixtures/inline-badge.vue.txt",
    ],
    { cwd: path.resolve(fileURLToPath(new URL("../../", import.meta.url))) },
  );
  assert.ok(windowsCheckout.equals(fixture), "Windows checkout must preserve the frozen bytes");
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
  assert.deepEqual(
    expected.variants.map((variant: { name: string }) => variant.name),
    ["Default", "Variants", "Sizes"],
  );
});

void test("the inline instruction locator successor refuses foreign identities and larger caps", () => {
  const id = "musea_parse_art_inline";
  const archived = {
    fixture: "examples/vite-musea/src/components/MuseaBadge.vue",
    fixture_sha256: "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d",
    instructions: 148057,
    window: "stage-return",
  };
  const active = {
    ...archived,
    fixture: "fixture:crates/vize_musea/benches/fixtures/inline-badge.vue.txt",
    fixture_sha256: "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d",
  };
  assertActiveInstructionFixture(id, active, archived);
  assert.throws(() => assertActiveInstructionFixture("foreign_probe", active, archived));
  for (const change of [
    { fixture: `${active.fixture}.foreign` },
    { fixture: archived.fixture },
    { fixture_sha256: "0".repeat(64) },
    { window: "routine-return" },
    { instructions: active.instructions + 1 },
    { instructions: 1.5 },
    { instructions: -1 },
  ]) {
    assert.throws(() => assertActiveInstructionFixture(id, { ...active, ...change }, archived));
  }
  assert.throws(() =>
    assertActiveInstructionFixture(id, active, { ...archived, fixture: "foreign-input.vue" }),
  );
  assert.throws(() =>
    assertActiveInstructionFixture(id, active, { ...archived, fixture_sha256: "0".repeat(64) }),
  );
  assert.throws(() =>
    assertActiveInstructionFixture(id, active, { ...archived, instructions: 148058 }),
  );
  assert.throws(() =>
    assertActiveInstructionFixture(id, active, { ...archived, window: "routine-return" }),
  );
  const temporary = mkdtempSync(path.join(tmpdir(), "musea-inline-identity-"));
  try {
    const file = path.join(temporary, active.fixture.slice("fixture:".length));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "foreign fixture bytes");
    assert.throws(
      () => assertActiveInstructionFixture(id, active, archived, temporary),
      /identity changed without its reviewed frozen input/u,
    );
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  assertActiveInstructionFixture("foreign_probe", archived, archived);
});
