import assert from "node:assert/strict";
import { historicalDemandedSfcSource } from "../../.x/support/compat/github/language-project-demanded-sfc-20261105.ts";
import { historicalDiagnosticPacketsSource } from "../../.x/support/compat/github/language-project-diagnostic-packets-20261110.ts";
import { historicalSnapshotWalkSource } from "../../.x/support/compat/github/language-project-snapshot-walk-20261109.ts";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import {
  LANGUAGE_PROJECT_CASE_ID,
  newLanguageProjectCases,
} from "../../.x/support/compat/github/language-project-fixtures.ts";
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pairs: Array<{ source: string; before: string | null; head: string }> = JSON.parse(
  fs.readFileSync(
    path.join(root, "tests/_fixtures/tooling/language-project-source-pairs-10740.json"),
    "utf8",
  ),
);
const manifest = JSON.parse(
  fs.readFileSync(
    path.join(root, "tests/_fixtures/differential/typechecker/manifest.json"),
    "utf8",
  ),
);
const rows: unknown[] = manifest.languageProjectCases;
// These registered producers changed after admission, so the registration
// authenticates their admitted bytes, frozen under the byte-custody fixtures.
const frozenProducers = new Set([
  "npm/typescript-plugin/virtual-modules.cjs",
  "tests/typescript-plugin/package-options.test.cjs",
  "tests/typescript-plugin/project-configuration.test.cjs",
]);
const read = (side: "base" | "head", file: string) => {
  const pair = pairs.find((item) => item.source === file);
  if (pair) {
    const text = side === "base" ? pair.before : pair.head;
    return text === null ? null : Buffer.from(text);
  }
  if (side === "base") return null;
  const source = frozenProducers.has(file)
    ? path.join(root, "tests/_fixtures/byte-custody", file)
    : recordedSource(file);
  return fs.existsSync(source) ? fs.readFileSync(source) : null;
};
const copy = () => structuredClone(manifest.languageProjectCases);

void test("the exact reviewed transition consumes a separate complete language-project protocol case", () => {
  const result = newLanguageProjectCases(undefined, rows, read);
  assert.deepEqual(result.ids, [LANGUAGE_PROJECT_CASE_ID]);
  assert.deepEqual(result.sources, new Set(pairs.map((pair) => pair.source)));
  assert(!manifest.cases.some((row: { id: string }) => row.id === LANGUAGE_PROJECT_CASE_ID));
  assert(
    !manifest.protocolCases.some((row: { id: string }) => row.id === LANGUAGE_PROJECT_CASE_ID),
  );
});

void test("missing or old protocol authority cannot be replaced by an ordinary batch case", () => {
  for (const current of [undefined, []])
    assert.throws(
      () => newLanguageProjectCases(undefined, current, read),
      /requires one new protocol case/,
    );
  assert.throws(() => newLanguageProjectCases(rows, rows, read), /requires one new protocol case/);
  const batch = copy();
  batch[0].targets = ["batch"];
  assert.throws(() => newLanguageProjectCases(undefined, batch, read), /unregistered targets/);
  assert.throws(() => newLanguageProjectCases(undefined, [...rows, ...rows], read), /duplicate ID/);
});

void test("every original input, before witness, producer and target remains checked", () => {
  const stale = copy();
  stale[0].inputs[1].sha256 = "0".repeat(64);
  assert.throws(() => newLanguageProjectCases(undefined, stale, read), /missing or stale input/);
  const producer = copy();
  producer[0].tests[0].sha256 = "0".repeat(64);
  assert.throws(() => newLanguageProjectCases(undefined, producer, read), /missing or stale input/);
  const incomplete = copy();
  incomplete[0].tests.pop();
  assert.throws(() => newLanguageProjectCases(undefined, incomplete, read), /all actual producers/);
  const before = copy();
  before[0].witness.run++;
  assert.throws(
    () => newLanguageProjectCases(undefined, before, read),
    /before provenance changed/,
  );
  const open = copy();
  open[0].nativeParity = true;
  assert.throws(() => newLanguageProjectCases(undefined, open, read), /closed schema/);
});

void test("different or future Canon edits retain the ordinary requirement and receive no source exemption", () => {
  const different = (side: "base" | "head", file: string) => {
    const bytes = read(side, file);
    return side === "head" && file === pairs[0]!.source
      ? Buffer.concat([bytes!, Buffer.from("\n")])
      : bytes;
  };
  assert.throws(
    () => newLanguageProjectCases(undefined, rows, different),
    /unregistered source transition/,
  );
  assert.deepEqual(newLanguageProjectCases(rows, rows, different), { ids: [], sources: new Set() });
  assert.deepEqual(newLanguageProjectCases(undefined, undefined, different), {
    ids: [],
    sources: new Set(),
  });
  const absent = () => null;
  assert.deepEqual(newLanguageProjectCases(undefined, undefined, absent), {
    ids: [],
    sources: new Set(),
  });
});

void test("typed producer admission retains whole originals and rejects a manifest-only repin", () => {
  const custody = "tests/_fixtures/tooling/typescript-plugin-producer-port-10890/custody.json.txt";
  const snapshot =
    "tests/_fixtures/tooling/typescript-plugin-producer-port-10890/before/inherited-config.ts.txt";
  for (const file of [custody, snapshot]) {
    assert.throws(
      () =>
        newLanguageProjectCases(undefined, rows, (side, source) =>
          side === "head" && source === file ? null : read(side, source),
        ),
      /producer port/,
    );
    assert.throws(
      () =>
        newLanguageProjectCases(undefined, rows, (side, source) => {
          const bytes = read(side, source);
          return side === "head" && source === file && bytes
            ? Buffer.concat([bytes, Buffer.from("\n")])
            : bytes;
        }),
      /producer port/,
    );
  }
  const source = "tests/typescript-plugin/inherited-config.ts";
  const changed = Buffer.concat([read("head", source)!, Buffer.from("\n")]);
  const altered = copy();
  const producer = altered[0].tests.find(
    (row: { selector: string }) => row.selector === "checkInheritedConfig",
  );
  assert(producer);
  producer.sha256 = createHash("sha256").update(changed).digest("hex");
  assert.throws(
    () =>
      newLanguageProjectCases(undefined, altered, (side, file) =>
        side === "head" && file === source ? changed : read(side, file),
      ),
    /unreviewed producer registration/,
  );
});

void test("metadata instrumentation retains whole predecessor custody and refuses unregistered edits", () => {
  const record = "tests/_fixtures/tooling/typescript-plugin-metadata-observer-11260.json";
  const observer = "tools/support/ci/cargo-metadata-observer.ts";
  const observerTest = "tests/tooling/cargo-metadata-observer.test.ts";
  for (const source of [record, observer, observerTest]) {
    assert.throws(
      () =>
        newLanguageProjectCases(undefined, rows, (side, file) => {
          const bytes = read(side, file);
          return side === "head" && file === source && bytes
            ? Buffer.concat([bytes, Buffer.from("\n")])
            : bytes;
        }),
      /metadata observer custody changed|observer dependency changed/,
    );
  }
  const source = ".github/workflows/typescript-plugin.yml";
  const changed = Buffer.concat([read("head", source)!, Buffer.from("\n")]);
  const altered = copy();
  altered[0].tests.find((row: { source: string }) => row.source === source).sha256 = createHash(
    "sha256",
  )
    .update(changed)
    .digest("hex");
  assert.throws(
    () =>
      newLanguageProjectCases(undefined, altered, (side, file) =>
        side === "head" && file === source ? changed : read(side, file),
      ),
    /unreviewed producer registration/,
  );
});

void test("lazy SFC source successors refuse missing, partial, duplicate, future and repinned producers", () => {
  const record = JSON.parse(
    read(
      "head",
      "tests/_fixtures/tooling/language-project-current-20261105/plugin-source-successor.json",
    )!.toString("utf8"),
  );
  // Exercise this retained transition against its authenticated whole current
  // producer. The demanded-SFC successor has separate live mutation controls.
  const retained = (side: "base" | "head", file: string) =>
    historicalDemandedSfcSource(
      read,
      side,
      file,
      historicalSnapshotWalkSource(
        read,
        side,
        file,
        historicalDiagnosticPacketsSource(read, side, file, read(side, file)),
      ),
    );
  for (const entry of record.transitions) {
    if (!entry.path.startsWith("npm/typescript-plugin/")) continue;
    const source = entry.path;
    const current = retained("head", source)!.toString("utf8");
    const edit = entry.edits[0];
    assert.equal(current.split(edit.after).length, 2);
    for (const body of [
      null,
      Buffer.from(`// unregistered prefix\n${current}`),
      Buffer.from(`${current}\n`),
      Buffer.from(current.replace(edit.after, "")),
      Buffer.from(current.replace(edit.after, `${edit.after}${edit.after}`)),
      Buffer.from(current.replace(edit.after, edit.after.replace("const ", "let "))),
    ]) {
      if (body) assert.notDeepEqual(body, Buffer.from(current));
      const altered = (side: "base" | "head", file: string) =>
        side === "head" && file === source ? body : retained(side, file);
      assert.throws(() => newLanguageProjectCases(undefined, rows, altered), {
        message: `invalid language project case: missing or stale input: ${source}`,
      });
      if (!body) continue;
      const repinned = copy();
      const producer = repinned[0].tests.find((test: { source: string }) => test.source === source);
      producer.sha256 = createHash("sha256").update(body).digest("hex");
      assert.throws(
        () => newLanguageProjectCases(undefined, repinned, altered),
        /historical registration bytes differ/,
      );
    }
  }
});
