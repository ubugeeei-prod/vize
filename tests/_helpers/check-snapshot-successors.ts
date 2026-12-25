import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export const SNAPSHOT_BOOK = "tests/_fixtures/check-snapshot-successors-463bb/manifest.json";
export const SNAPSHOT_BOOK_SHA256 =
  "54fa386e7d9261c58bd4839d8a0b7b288e0ee909a5e2aa40de8148c309ec6b2f";
const IDS = ["compiler-macros", "style-preprocessors", "typecheck-errors", "vue2-elm-js-mixin"];
const SOURCE = "463bb1ce6fa9ba3354a14314bfbb88d2404db05c";
const sha = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");
type Image = {
  path: string;
  bytes: number;
  sha256: string;
  encoding?: string;
  decodedBytes?: number;
  decodedSha256?: string;
};
type Snapshot = { path: string; sha256: string; receipt: Record<string, unknown> | null };
type Report = {
  files: Array<{ file: string; diagnostics: string[]; [key: string]: unknown }>;
  [key: string]: unknown;
};
type SlotTransitionRow = {
  id: string;
  file: string;
  edits: Array<{ before: string; after: string }>;
};
export type SnapshotBook = {
  schema: string;
  version: number;
  source: string;
  observations: {
    qualificationCredit: boolean;
    originalAssertionsRetained: boolean;
    [key: string]: unknown;
  };
  scope: Record<string, boolean>;
  rows: Array<{
    id: string;
    snapshotName: string;
    previous: Snapshot;
    current: Snapshot;
    intermediate?: Snapshot;
    files: string[];
    counts: { previous: Record<string, number>; current: Record<string, number> };
    delta: unknown[];
    inputs: Array<Image | { gitlink: string; commit: string }>;
  }>;
  cause: { source: string; paths: Array<Image & { file: string; preservedPath: string }> };
  captured: Image[];
  provider: unknown;
  vue2Profile: Record<string, unknown>;
  slotTransition?: {
    source: string;
    originalOutcome: { pass: number; fail: number; skip: number; qualificationCredit: boolean };
    previousManifest: { path: string; sha256: string };
    rows: SlotTransitionRow[];
    captures: Image[];
    causes: Array<Image & { preservedPath: string }>;
  };
};

/** Only the reviewed authored-name checks may extend these two complete packets. */
export function assertSlotNameTransition(
  before: Report,
  after: Report,
  transition: SlotTransitionRow,
): void {
  const expected = structuredClone(before);
  const file = expected.files.find(({ file }) => file === transition.file);
  assert.ok(file);
  assert.equal(typeof file.virtualTs, "string");
  let virtualTs = file.virtualTs as string;
  for (const edit of transition.edits) {
    assert.equal(virtualTs.split(edit.before).length, 2, "each reviewed insertion has one owner");
    virtualTs = virtualTs.replace(edit.before, edit.after);
  }
  file.virtualTs = virtualTs;
  assert.deepEqual(
    after,
    expected,
    "all constructors, map text, diagnostics and opaque fields stay exact",
  );
}

/** Check complete predecessors and successors; no field or path is rewritten. */
export function validateSnapshotBook(book: SnapshotBook, read: (file: string) => Buffer): void {
  assert.equal(book.schema, "vize.check-complete-snapshot-successors");
  assert.equal(book.version, 1);
  assert.equal(book.source, SOURCE);
  assert.deepEqual(
    book.rows.map(({ id }) => id),
    IDS,
  );
  assert.equal(book.observations.qualificationCredit, false);
  assert.equal(book.observations.originalAssertionsRetained, true);
  assert.deepEqual(book.scope, {
    thirdPartyRoleCredit: false,
    cm04Credit: false,
    publicAcceptanceCredit: false,
    performanceCredit: false,
    ecosystemCredit: false,
  });
  assert.equal(book.cause.source, SOURCE);
  const step = book.slotTransition;
  assert.ok(step);
  assert.equal(step.source, "25420d260b8c1aacb3c985be29f5beee07961afa");
  assert.deepEqual(
    step.rows.map(({ id }) => id),
    ["compiler-macros", "typecheck-errors"],
  );
  assert.deepEqual(step.originalOutcome, { pass: 4, fail: 2, skip: 0, qualificationCredit: false });
  const previous = read(step.previousManifest.path);
  assert.equal(
    step.previousManifest.sha256,
    "a70014c36b79bf26013d3aa8e3dfae6c87d0a22c6a1315bf11cae0a0a68c0b86",
  );
  assert.equal(sha(previous), step.previousManifest.sha256);
  const restored = structuredClone(book);
  delete restored.slotTransition;
  for (const row of restored.rows)
    if (row.intermediate) {
      row.current = row.intermediate;
      delete row.intermediate;
      row.snapshotName = `${row.id}-current-463bb-check`;
    }
  assert.deepEqual(
    restored,
    JSON.parse(previous.toString()),
    "the complete prior authority is preserved",
  );
  for (const image of [
    ...book.captured,
    ...book.cause.paths.map((row) => ({ ...row, path: row.preservedPath })),
    ...step.captures,
    ...step.causes.map((row) => ({ ...row, path: row.preservedPath })),
  ]) {
    const bytes = read(image.path);
    assert.equal(bytes.length, image.bytes, image.path);
    assert.equal(sha(bytes), image.sha256, image.path);
    if (image.encoding === "gzip") {
      const decoded = gunzipSync(bytes);
      assert.equal(decoded.length, image.decodedBytes);
      assert.equal(sha(decoded), image.decodedSha256);
    }
  }
  assert.deepEqual(
    book.provider,
    JSON.parse(read("tests/_fixtures/check-snapshot-successors-463bb/runtime.json.txt").toString()),
  );
  for (const row of book.rows) {
    assert.equal(
      row.snapshotName,
      `${row.id}-current-${row.intermediate ? "25420" : "463bb"}-check`,
    );
    const reports = [row.previous, row.current].map((snapshot) => {
      const bytes = read(snapshot.path);
      assert.equal(sha(bytes), snapshot.sha256, snapshot.path);
      return JSON.parse(bytes.toString()) as Report;
    });
    const transition: SlotTransitionRow | undefined = step.rows.find(({ id }) => id === row.id);
    assert.equal(Boolean(row.intermediate), Boolean(transition));
    if (row.intermediate && transition) {
      const bytes = read(row.intermediate.path);
      assert.equal(sha(bytes), row.intermediate.sha256);
      assertSlotNameTransition(JSON.parse(bytes.toString()), reports[1], transition);
    }
    for (const [index, report] of reports.entries()) {
      assert.deepEqual(Object.keys(report).sort(), [
        "errorCount",
        "fileCount",
        "files",
        "warningCount",
      ]);
      assert.deepEqual(
        report.files.map(({ file }) => file),
        row.files,
      );
      assert.equal(report.fileCount, row.files.length);
      assert.deepEqual(
        Object.fromEntries(
          ["fileCount", "errorCount", "warningCount"].map((key) => [key, report[key]]),
        ),
        index === 0 ? row.counts.previous : row.counts.current,
      );
      assert.equal(new Set(row.files).size, row.files.length);
    }
    const delta = reports[0].files.flatMap((before, index) => {
      const after = reports[1].files[index];
      const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
        .sort()
        .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
      return fields.length
        ? [
            {
              file: before.file,
              fields,
              removedDiagnostics: before.diagnostics.filter(
                (value) => !after.diagnostics.includes(value),
              ),
              addedDiagnostics: after.diagnostics.filter(
                (value) => !before.diagnostics.includes(value),
              ),
            },
          ]
        : [];
    });
    assert.deepEqual(delta, row.delta);
    if (row.current.receipt) {
      const old = row.previous.receipt!;
      const expected = { ...old, snapshotSha256: row.current.sha256 };
      if (row.id === "typecheck-errors")
        Object.assign(expected, {
          diagnosticSha256: sha(
            JSON.stringify(
              reports[1].files.map(({ file, diagnostics }) => ({ file, diagnostics })),
            ),
          ),
        });
      assert.deepEqual(row.current.receipt, expected);
      assert.equal(old.snapshotSha256, row.previous.sha256);
    } else assert.equal(row.previous.receipt, null);
  }
  assert.equal(book.vue2Profile.finiteBridgeHasIndexSignature, false);
  assert.equal(book.vue2Profile.newAnyExpansion, false);
  assert.equal(book.vue2Profile.vue3PublicInstanceControlIsVue2Oracle, false);
  assert.equal(book.vue2Profile.independentVue2DeclarationTypeOracleCredit, false);
}

export function readSnapshotBook(repoRoot: string): SnapshotBook {
  const bytes = fs.readFileSync(recordedSource(SNAPSHOT_BOOK));
  return loadSnapshotBook(bytes, (file) => fs.readFileSync(recordedSource(file)));
}

export function loadSnapshotBook(bytes: Buffer, read: (file: string) => Buffer): SnapshotBook {
  assert.equal(sha(bytes), SNAPSHOT_BOOK_SHA256, "closed snapshot authority changed");
  const book = JSON.parse(bytes.toString()) as SnapshotBook;
  validateSnapshotBook(book, read);
  return book;
}

/** Each live module explicitly selects one successor; unsupported IDs fail. */
export function readSnapshotSuccessor<T extends Record<string, unknown> | null>(
  repoRoot: string,
  id: string,
  previousReceipt: T,
): { snapshotName: string; receipt: T } {
  const book = readSnapshotBook(repoRoot);
  const row = book.rows.find((row) => row.id === id);
  assert.ok(row, `unknown snapshot role: ${id}`);
  assert.deepEqual(previousReceipt, row.previous.receipt, "historical receipt must remain intact");
  for (const input of row.inputs) {
    if ("gitlink" in input) {
      assert.equal(
        execFileSync("git", ["rev-parse", `HEAD:${input.gitlink}`], {
          cwd: repoRoot,
          encoding: "utf8",
        }).trim(),
        input.commit,
      );
    } else {
      const bytes = fs.readFileSync(recordedSource(input.path));
      assert.equal(bytes.length, input.bytes, input.path);
      assert.equal(sha(bytes), input.sha256, input.path);
    }
  }
  return { snapshotName: row.snapshotName, receipt: row.current.receipt as T };
}

/** Preserve the raw current packet and producing process before any assertion. */
export function retainSnapshotObservation(
  repoRoot: string,
  id: string,
  observation: unknown,
): void {
  assert.ok(IDS.includes(id));
  const image = (filename: string) => {
    const realPath = fs.realpathSync(filename);
    const descriptor = fs.openSync(realPath, "r");
    const digest = createHash("sha256");
    const chunk = Buffer.alloc(1024 * 1024);
    try {
      let count: number;
      while ((count = fs.readSync(descriptor, chunk)) > 0) digest.update(chunk.subarray(0, count));
    } finally {
      fs.closeSync(descriptor);
    }
    return {
      path: filename,
      realPath,
      bytes: fs.statSync(realPath).size,
      sha256: digest.digest("hex"),
    };
  };
  const packet = observation as {
    process?: { command: string; args: string[] };
    corsaPath?: string;
  };
  const cli = packet.process?.command ?? process.env.VIZE_TEST_BIN;
  const args = packet.process?.args ?? [];
  const corsa =
    packet.corsaPath ??
    (args.includes("--corsa-path") ? args[args.indexOf("--corsa-path") + 1] : undefined);
  const receiptPath = cli && `${cli}.differential-build.json`;
  const binaries = {
    cli: cli ? image(cli) : null,
    corsa: corsa ? image(corsa) : null,
    buildReceipt:
      receiptPath && fs.existsSync(receiptPath)
        ? JSON.parse(fs.readFileSync(receiptPath, "utf8"))
        : null,
  };
  const out = path.join(repoRoot, "target/differential/check-snapshot-successors", `${id}.json`);
  const require = createRequire(path.join(repoRoot, "tests/package.json"));
  const packages = ["vue", "@vue/compiler-sfc", "typescript"].map((specifier) => {
    const filename = require.resolve(`${specifier}/package.json`);
    const bytes = fs.readFileSync(filename);
    return {
      specifier,
      path: filename,
      realPath: fs.realpathSync(filename),
      bytes: bytes.length,
      sha256: sha(bytes),
      version: JSON.parse(bytes.toString()).version,
      entry: image(require.resolve(specifier)),
    };
  });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(
    out,
    `${JSON.stringify({ observation, source: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim(), node: process.version, packages, binaries, historicalCaptureQualificationCredit: false }, null, 2)}\n`,
  );
}
