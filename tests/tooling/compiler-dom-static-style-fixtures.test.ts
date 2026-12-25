import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { analyzeLegacyFix } from "../../.x/support/compat/github/report-legacy-fix-fixtures.ts";
import {
  COMPILER_DOM_STATIC_STYLE_REGISTRATION as approved,
  newCompilerDomStaticStyleCases,
} from "../../.x/support/compat/github/compiler-dom-static-style-fixtures.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

const fixture = "tests/_fixtures/differential/compiler/constant-style-hoist-14738/";
const base = new Map<string, Buffer>([
  [approved.sources[0].path, fs.readFileSync(fixture + "before/directives.rs")],
  [approved.sources[1].path, fs.readFileSync(fixture + "before/hoist-props.rs")],
  [approved.sources[2].path, fs.readFileSync(fixture + "before/hoist-static.rs")],
  [approved.sources[3].path, fs.readFileSync(fixture + "before/static-type.rs")],
  [approved.sources[4].path, fs.readFileSync(fixture + "before/scan.rs")],
  [approved.sources[5].path, fs.readFileSync(fixture + "before/static-merge.rs")],
  [approved.witness.path, fs.readFileSync(fixture + "before/witness.rs")],
]);
const head = new Map<string, Buffer>([
  ...approved.sources.map(({ path }) => [path, fs.readFileSync(recordedSource(path))] as const),
  ...[approved.input, approved.reference, approved.witness].map(
    ({ path }) => [path, fs.readFileSync(recordedSource(path))] as const,
  ),
]);
const manifestPath = "tests/_fixtures/differential/compiler/manifest.json";
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const previous = structuredClone(manifest);
delete previous.compilerDomStaticStyleCases;
base.set(manifestPath, Buffer.from(JSON.stringify(previous)));
head.set(manifestPath, Buffer.from(JSON.stringify(manifest)));
const read = (side: "base" | "head", path: string) =>
  (side === "base" ? base : head).get(path) ??
  (side === "head" && fs.existsSync(recordedSource(path))
    ? fs.readFileSync(recordedSource(path))
    : null);

test("the real fix gate admits the exact source-bound original style witness without CLI or native parity credit", () => {
  for (const source of [...approved.sources, approved.witness]) {
    assert.equal(
      createHash("sha256").update(base.get(source.path)!).digest("hex"),
      source.beforeSha256,
    );
  }
  const report = analyzeLegacyFix({
    title: "fix(atelier-core): keep constant styles",
    paths: [...approved.sources.map(({ path }) => path), approved.witness.path],
    readFile: read,
  });
  assert.equal(report.products[0].state, "new-inputs-registered");
  assert.deepEqual(report.products[0].cases, [approved.id]);
  const witness = head.get(approved.witness.path)!.toString();
  assert(witness.includes("for hoist in [false, true]"));
  assert(witness.includes("constant-style-hoist-14738/original.template.html"));
  assert(witness.includes("constant-style-hoist-14738/render.expected.json"));
});

test("every original input, whole reference, source and witness must retain its exact bytes", () => {
  for (const [side, files] of [
    ["base", base],
    ["head", head],
  ] as const) {
    for (const [path, bytes] of files) {
      if (path === manifestPath) continue;
      for (const mutation of [null, Buffer.concat([bytes, Buffer.from(" altered")])]) {
        const changed = (s: "base" | "head", p: string) =>
          s === side && p === path ? mutation : read(s, p);
        assert.throws(
          () => newCompilerDomStaticStyleCases(undefined, [approved], changed),
          `${side}/${path}`,
        );
      }
    }
  }
});

test("the registered family cannot cover an unrelated compiler edit or lose a historical authority", () => {
  const report = analyzeLegacyFix({
    title: "fix(atelier-core): unrelated change",
    paths: [approved.sources[0].path, "crates/vize_atelier_core/src/codegen/element.rs"],
    readFile: read,
  });
  assert.equal(report.products[0].state, "new-input-missing");
  assert.throws(() => newCompilerDomStaticStyleCases([approved], [], read));
  const changed = { ...structuredClone(approved), targets: ["ssr"] };
  assert.throws(() => newCompilerDomStaticStyleCases(undefined, [changed], read));
  assert.deepEqual(newCompilerDomStaticStyleCases([approved], [approved], read).ids, []);
});
