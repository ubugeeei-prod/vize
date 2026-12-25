/** Native default/legacy packets retain every original source and mapping. */
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import {
  beforeLazyConstructorReturn,
  constructorBytePoint,
  lazyConstructorEdits,
} from "../_helpers/lazy-constructor-return-output-transition.ts";
import { readLazyConstructorSuccessor } from "./support/lazy-constructor-return-snapshot.ts";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(recordedSource(file, root));
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const directory = "tests/_fixtures/tooling/lazy-constructor-return-projection/";
const manifest = JSON.parse(read(directory + "manifest.json").toString());
type Files = Record<string, string>;
function unpack(side: "before" | "after"): Files {
  const entry = manifest.archives[side];
  const archive = read(entry.path);
  assert.equal(archive.length, entry.bytes);
  assert.equal(sha(archive), entry.sha256);
  return JSON.parse(gunzipSync(archive).toString());
}

function mappings(text: string, generated: string): string {
  const edits = lazyConstructorEdits(generated, true);
  assert.equal(edits.length, 2);
  return text
    .split("\n")
    .map((line) => {
      if (!line) return line;
      const values = JSON.parse(line) as number[];
      const start = constructorBytePoint(generated, edits, values[0]!);
      const end = constructorBytePoint(generated, edits, values[0]! + values[1]!);
      return JSON.stringify([start, end - start, ...values.slice(2)]).replaceAll(",", ", ");
    })
    .join("\n");
}

function probes(path: string, before: Files, after: Files): void {
  assert.equal(
    before[path.replace("import-probes.txt", "import-map.txt")],
    after[path.replace("import-probes.txt", "import-map.txt")],
  );
  for (const [axis, source] of [
    ["o", "pre-rewrite-text.ts"],
    ["v", "text.ts"],
  ]) {
    const values = (files: Files) => {
      const points = files[path]!.split(";").filter((entry) => entry.startsWith(axis!));
      assert.equal(
        points.length,
        Buffer.byteLength(files[path.replace("import-probes.txt", source!)]!) + 1,
      );
      return points;
    };
    const previous = values(before);
    const current = values(after);
    assert.equal(current.length - previous.length, 9);
    assert.deepEqual(current.slice(0, previous.length), previous);
    const [at, target] = previous.at(-1)!.slice(1).split(">").map(Number);
    for (let extra = 1; extra <= 9; extra++)
      assert.equal(
        current[previous.length - 1 + extra],
        `${axis}${at! + extra}>${target! + extra}`,
      );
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

test("all 399 native packets preserve their complete ordered predecessor membership", () => {
  assert.equal(manifest.schema, "vize.lazyConstructorReturnProjection.v1");
  assert.equal(manifest.sourceIssue, 14325);
  assert.equal(
    sha(readLazyConstructorSuccessor(manifest.source.path)),
    manifest.source.after.sha256,
  );
  const before = unpack("before");
  const after = unpack("after");
  assert.deepEqual(Object.keys(before), Object.keys(after));
  assert.equal(Object.keys(before).length, 399);
  assert.equal(manifest.files.length, 399);
  assert.deepEqual(
    manifest.files.map((entry: { path: string }) => entry.path),
    Object.keys(before).sort(),
  );
  let changed = 0;
  let modules = 0;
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
      assert.equal(beforeLazyConstructorReturn(current), previous, path);
      assert.equal(Buffer.byteLength(current) - Buffer.byteLength(previous), 9);
      modules++;
    } else if (path.endsWith("/content-mapper/mappings.txt")) {
      assert.equal(
        mappings(current, after[path.replace("mappings.txt", "text.ts")]!),
        previous,
        path,
      );
    } else if (path.endsWith("/canon/import-probes.txt")) {
      probes(path, before, after);
    } else if (path.endsWith("/maestro/text.txt")) {
      assert.equal(
        documentRoster(path, current, after),
        documentRoster(path, previous, before),
        path,
      );
    } else assert.fail(`unreviewed native packet change: ${path}`);
  }
  assert.equal(changed, 136);
  assert.equal(modules, 77);
  assert.equal(
    beforeLazyConstructorReturn(read(manifest.splitScript.after).toString()),
    read(manifest.splitScript.before).toString(),
  );
});

function renderedField(files: Files, prefix: string, lane: string, field: string): string {
  const base = `${prefix}/${lane}/`;
  let text: string;
  let count: number;
  if (field === "text") {
    if (lane === "maestro") {
      text = files[base + "text.txt"]!;
      count = text
        .split("\n")
        .filter(Boolean)
        .reduce((total, line) => total + Number(line.split("|")[2]), 0);
    } else {
      text = files[base + "text.ts"]!;
      count = Buffer.byteLength(text);
    }
  } else if (field === "pre-rewrite-text") {
    assert.equal(lane, "canon");
    text = files[base + "pre-rewrite-text.ts"]!;
    count = Buffer.byteLength(text);
  } else if (field === "import-source-map-probes") {
    assert.equal(lane, "canon");
    text = files[base + "import-probes.txt"]!;
    count = text.split(";").filter(Boolean).length;
  } else {
    assert.equal(field, "mappings");
    assert.equal(lane, "content-mapper");
    text = files[base + "mappings.txt"]!;
    count = text.split("\n").filter(Boolean).length;
  }
  assert.equal(typeof text, "string");
  return `${count}:${sha(text)}`;
}

test("all twelve current projection records bind to the full native packets", () => {
  const directory = "tests/_fixtures/tooling/lazy-constructor-return-output/";
  const outputs = JSON.parse(read(directory + "manifest.json").toString());
  const archive = read(directory + outputs.predecessors.file);
  assert.equal(sha(archive), outputs.predecessors.sha256);
  assert.equal(archive.length, outputs.predecessors.bytes);
  const predecessors = JSON.parse(gunzipSync(archive).toString()) as Files;
  const records = outputs.files.filter(
    (file: { kind: string }) => file.kind === "projection-record",
  );
  assert.equal(records.length, 12);
  const before = unpack("before");
  const after = unpack("after");
  const body = (text: string) => text.split("---\n").slice(2).join("---\n");
  for (const record of records) {
    const old = predecessors[record.path]!;
    const current = readLazyConstructorSuccessor(record.path);
    assert.equal(sha(Buffer.from(old)), record.before.sha256);
    assert.equal(sha(current), record.after.sha256);
    const oldLines = body(old).split("\n");
    const newLines = body(current.toString()).split("\n");
    assert.equal(oldLines.length, newLines.length);
    assert.equal(oldLines[0], newLines[0]);
    const fixture = newLines[0]!.slice("fixture=".length);
    const label = record.path.includes("legacy-generators-enabled") ? "legacy" : "default";
    const prefix = `${label}/${fixture}`;
    assert.equal(newLines[1], `source-sha256=${sha(after[prefix + "/original.vue"]!)}`);
    let lane = "";
    for (let index = 0; index < oldLines.length; index++) {
      const previous = oldLines[index]!;
      const current = newLines[index]!;
      if (current.startsWith("[")) lane = current.slice(1, -1);
      if (previous === current) continue;
      const equals = current.indexOf("=");
      assert.ok(equals > 0);
      const field = current.slice(0, equals);
      assert.equal(previous.slice(0, equals), field);
      assert.equal(previous.slice(equals + 1), renderedField(before, prefix, lane, field));
      assert.equal(current.slice(equals + 1), renderedField(after, prefix, lane, field));
    }
  }
});
