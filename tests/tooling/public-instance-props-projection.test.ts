/** Complete before/after producer packets; authored spans and diagnostics stay exact. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import {
  beforeReadonlyPublicProps,
  addReadonlyPublicProps,
} from "../_helpers/public-instance-props-output-transition.ts";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root));
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const directory = "tests/_fixtures/tooling/public-instance-props-projection/";
const manifest = JSON.parse(read(directory + "manifest.json").toString());
type Files = Record<string, string>;
const unpack = (name: string): Files => {
  const entry = manifest.archives[name];
  const bytes = read(directory + entry.file);
  assert.equal(bytes.length, entry.bytes);
  assert.equal(sha(bytes), entry.sha256);
  return JSON.parse(gunzipSync(bytes).toString());
};

function readonlyRanges(text: string) {
  const ranges = [...text.matchAll(/(?<=[}&,] )Readonly<Props> & /gu)].map((match) => [
    match.index!,
    match.index! + match[0].length,
  ]);
  assert.equal(ranges.length, 2, "both exact public instance projections are present");
  return ranges;
}

function restoreText(text: string): string {
  readonlyRanges(text);
  return text.replace(/(?<=[}&,] )Readonly<Props> & /gu, "");
}

function restoreMappings(text: string, generated: string): string {
  const ranges = readonlyRanges(generated);
  const point = (at: number) => {
    assert.ok(ranges.every(([start, end]) => at <= start! || at >= end!));
    return at - ranges.reduce((n, [start, end]) => n + (end! <= at ? end! - start! : 0), 0);
  };
  return text
    .split("\n")
    .map((line) => {
      if (!line) return line;
      const mapping = JSON.parse(line) as number[];
      const start = point(mapping[0]!);
      const end = point(mapping[0]! + mapping[1]!);
      return JSON.stringify([start, end - start, ...mapping.slice(2)]).replaceAll(",", ", ");
    })
    .join("\n");
}

function authenticateProbes(path: string, before: Files, after: Files): void {
  assert.equal(
    before[path.replace("import-probes.txt", "import-map.txt")],
    after[path.replace("import-probes.txt", "import-map.txt")],
  );
  for (const [axis, source] of [
    ["o", "pre-rewrite-text.ts"],
    ["v", "text.ts"],
  ]) {
    const values = (files: Files) => {
      const probes = files[path]!.split(";").filter((entry) => entry.startsWith(axis!));
      assert.equal(
        probes.length,
        Buffer.byteLength(files[path.replace("import-probes.txt", source!)]!) + 1,
      );
      return probes;
    };
    const old = values(before);
    const current = values(after);
    assert.equal(current.length - old.length, 36);
    for (let index = 0; index < old.length; index++) {
      assert.equal(current[index], old[index], `${path}: original ${axis}${index}`);
    }
    const [lastAt, lastTarget] = old.at(-1)!.slice(1).split(">").map(Number);
    for (let extra = 1; extra <= 36; extra++) {
      assert.equal(
        current[old.length - 1 + extra],
        `${axis}${lastAt! + extra}>${lastTarget! + extra}`,
      );
    }
  }
}

function documentRoster(path: string, text: string, files: Files): string {
  return text
    .split("\n")
    .map((line, index) => {
      if (!line) return line;
      const fields = line.split("|");
      assert.equal(fields.length, 4);
      const generated =
        files[path.replace("/maestro/text.txt", `/maestro-document-${index}/text.ts`)];
      assert.ok(generated !== undefined);
      assert.equal(Number(fields[2]), Buffer.byteLength(generated));
      assert.equal(fields[3], sha(generated));
      return fields.slice(0, 2).join("|");
    })
    .join("\n");
}

test("readonly props preserve all complete default and legacy producer packets", () => {
  assert.equal(manifest.schema, "vize.publicInstancePropsProjection.v1");
  assert.equal(manifest.pullRequest, 14332);
  assert.equal(sha(read(manifest.source.path)), manifest.source.after.sha256);
  const before = unpack("before");
  const after = unpack("after");
  assert.deepEqual(Object.keys(before), Object.keys(after));
  assert.equal(Object.keys(before).length, 399);
  assert.equal(manifest.files.length, 399);
  let changed = 0;
  for (const entry of manifest.files) {
    const path: string = entry.path;
    const previous = before[path]!;
    const current = after[path]!;
    for (const [text, identity] of [
      [previous, entry.before],
      [current, entry.after],
    ] as const) {
      assert.equal(Buffer.byteLength(text), identity.bytes, path);
      assert.equal(sha(text), identity.sha256, path);
    }
    if (previous === current) continue;
    changed++;
    if (path.endsWith(".ts")) {
      assert.equal(restoreText(current), previous, path);
    } else if (path.endsWith("/content-mapper/mappings.txt")) {
      assert.equal(
        restoreMappings(current, after[path.replace("mappings.txt", "text.ts")]!),
        previous,
        path,
      );
    } else if (path.endsWith("/canon/import-probes.txt")) {
      authenticateProbes(path, before, after);
    } else if (path.endsWith("/maestro/text.txt")) {
      assert.equal(
        documentRoster(path, current, after),
        documentRoster(path, previous, before),
        path,
      );
    } else {
      assert.fail(`unreviewed packet change: ${path}`);
    }
  }
  assert.equal(changed, 136);
  assert.equal(
    restoreText(read(manifest.splitScript.after).toString()),
    read(manifest.splitScript.before).toString(),
  );
});

test("all twelve projection predecessors remain frozen beside exact successor snapshots", () => {
  const entry = manifest.snapshotPredecessors;
  const archive = read(directory + entry.file);
  assert.equal(archive.length, entry.bytes);
  assert.equal(sha(archive), entry.sha256);
  const previous = JSON.parse(gunzipSync(archive).toString()) as Files;
  assert.equal(Object.keys(previous).length, 12);
  assert.equal(manifest.snapshots.length, 12);
  for (const snapshot of manifest.snapshots) {
    const current = read(snapshot.path);
    assert.equal(current.length, snapshot.after.bytes);
    assert.equal(sha(current), snapshot.after.sha256);
    assert.equal(Buffer.byteLength(previous[snapshot.path]!), snapshot.before.bytes);
    assert.equal(sha(previous[snapshot.path]!), snapshot.before.sha256);
  }
});

test("strict diagnostic vectors change only the nine recorded type displays and one value position", () => {
  const directory = "tests/_fixtures/tooling/public-instance-props-diagnostics/";
  const record = JSON.parse(read(directory + "manifest.json").toString());
  const previous = JSON.parse(
    gunzipSync(read(directory + "unit-predecessors.json.gz")).toString(),
  ) as Files;
  assert.equal(record.files.length, 3);
  assert.equal(Object.keys(previous).length, 3);
  assert.equal(
    record.files.reduce((n: number, file: any) => n + file.diagnosticCount, 0),
    15,
  );
  let changed = 0;
  let moved = 0;
  for (const file of record.files) {
    const current = read(file.path);
    assert.equal(current.length, file.after.bytes);
    assert.equal(sha(current), file.after.sha256);
    let restored = current.toString();
    for (const hunk of file.hunks.toReversed()) {
      assert.equal(restored.split(hunk.after).length - 1, 1);
      restored = restored.replace(hunk.after, hunk.before);
      changed++;
      if (hunk.beforePosition !== hunk.afterPosition) {
        assert.equal(hunk.code, 2769);
        assert.equal(hunk.beforePosition, "5:33");
        assert.equal(hunk.afterPosition, "5:35");
        moved++;
      }
    }
    assert.equal(restored, previous[file.path]);
    assert.equal(Buffer.byteLength(restored), file.before.bytes);
    assert.equal(sha(restored), file.before.sha256);
  }
  assert.equal(changed, 9);
  assert.equal(moved, 1);
});

test("generated output inverse preserves authored Readonly types and every complete captured module", () => {
  const before = unpack("before");
  const after = unpack("after");
  let compared = 0;
  for (const path of Object.keys(before)) {
    if (!path.endsWith(".ts") || before[path] === after[path]) continue;
    const authored = "\ntype Authored = Readonly<Props> & { own: true };\n";
    assert.equal(
      beforeReadonlyPublicProps(after[path]! + authored),
      before[path]! + authored,
      path,
    );
    assert.equal(addReadonlyPublicProps(before[path]! + authored), after[path]! + authored, path);
    compared++;
  }
  assert.equal(compared, 77);
});
