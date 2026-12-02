import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  assertGenericFunctionalConstantClosure,
  beforeGenericFunctionalProps,
  beforeGenericFunctionalPropsIn,
} from "../../tools/support/compat/content-mapper/generic-functional-props-transition.ts";
import {
  beforeComponentListenerKeys,
  beforeComponentListenerKeysIn,
} from "../../tools/support/compat/content-mapper/component-listener-keys-transition.ts";

type Identity = { bytes: number; sha256: string };
type Entry = {
  path: string;
  before: Identity;
  after: Identity;
  hunks: { before: string; after: string }[];
  afterImage?: string;
};
type Record = {
  schema: string;
  credit: { compiled: boolean; native: boolean; performance: boolean };
  source: { before: string; after: string };
  files: Entry[];
  compiledPreambles: Entry[];
  observation: {
    capturedAt: { source: string; runId: number };
    unchangedConstantClosure: { files: { path: string; bytes: number; sha256: string }[] };
  };
};
const repository = fileURLToPath(new URL("../../", import.meta.url));
const recordFile = "tests/_fixtures/tooling/generic-functional-props-14306.json";
const moduleFile = "tools/support/compat/content-mapper/generic-functional-props-transition.ts";
const record = JSON.parse(fs.readFileSync(path.join(repository, recordFile), "utf8")) as Record;
const listenerBytes = fs.readFileSync(
  path.join(repository, "tests/_fixtures/tooling/component-listener-keys.json"),
);
const listener = JSON.parse(listenerBytes.toString("utf8")) as Record;
const identity = (text: string | Buffer): Identity => ({
  bytes: Buffer.byteLength(text),
  sha256: createHash("sha256").update(text).digest("hex"),
});
const read = (file: string) => fs.readFileSync(path.join(repository, file), "utf8");

await test("the finite source layer reconstructs every exact predecessor without native credit", () => {
  assert.deepEqual(record.credit, { compiled: false, native: false, performance: false });
  assert.equal(record.files.length, 8);
  assert.deepEqual(record.observation.capturedAt, {
    source: "5907c9bd575c8a73b1c1c29c4b46379de3410d51",
    runId: 46924847118,
    sourceUri: "https://github.com/ubugeeei-prod/vize/actions/runs/46924847118",
  });
  assertGenericFunctionalConstantClosure(read);
  for (const file of record.observation.unchangedConstantClosure.files) {
    const text = read(file.path);
    for (const changed of [text + "\n", "foreign\n" + text, text.slice(1)])
      assert.throws(() =>
        assertGenericFunctionalConstantClosure((path) =>
          path === file.path ? changed : read(path),
        ),
      );
    assert.throws(() =>
      assertGenericFunctionalConstantClosure((path) => {
        if (path === file.path) throw new Error("missing owning closure input");
        return read(path);
      }),
    );
  }
  for (const file of record.files) {
    const current = read(file.path);
    assert.deepEqual(identity(current), file.after);
    const previous = beforeGenericFunctionalProps(file.path, current);
    assert.notEqual(previous, current, file.path);
    assert.deepEqual(identity(previous), file.before, file.path);
    assert.equal(beforeGenericFunctionalProps(file.path, previous), previous);
    assert.equal(beforeGenericFunctionalProps("unrelated", current), current);
  }
  assert.equal(
    identity(listenerBytes).sha256,
    "2d660405a4f2db7611d01c5679660f5ccbc8aac2caeb0195361c3854b4096c53",
  );
  for (const file of listener.files)
    assert.deepEqual(
      identity(beforeComponentListenerKeys(file.path, read(file.path))),
      file.before,
      `the immutable listener layer still reconstructs ${file.path}`,
    );
});

await test("both captured compiled images restore the entire immutable listener predecessors", () => {
  assert.equal(record.compiledPreambles.length, 2);
  for (const [index, file] of record.compiledPreambles.entries()) {
    assert.equal(typeof file.afterImage, "string");
    const current = read(file.afterImage!);
    assert.deepEqual(identity(current), file.after);
    assert.deepEqual(file.before, listener.compiledPreambles[index]!.after);
    const previous = beforeGenericFunctionalPropsIn(current);
    assert.deepEqual(identity(previous), file.before);
    assert.equal(beforeGenericFunctionalPropsIn(previous), previous);
    assert.deepEqual(
      identity(beforeComponentListenerKeysIn(current)),
      listener.compiledPreambles[index]!.before,
    );
  }
  assert.equal(beforeGenericFunctionalPropsIn("unrelated"), "unrelated");
});

await test("changed, missing, duplicated and foreign source images receive no inverse", async (t) => {
  for (const file of [...record.files, ...record.compiledPreambles]) {
    const current = read(file.afterImage ?? file.path);
    const apply = file.afterImage
      ? beforeGenericFunctionalPropsIn
      : (text: string) => beforeGenericFunctionalProps(file.path, text);
    const first = file.hunks[0]!.after;
    for (const [name, changed] of [
      ["extra bytes", current + "\n"],
      ["missing hunk", current.replace(first, "")],
      ["duplicated image", current + current],
      ["foreign prefix", "foreign\n" + current],
    ])
      await t.test(`${file.path}: ${name}`, () => assert.equal(apply(changed!), changed));
  }
});

await test("the real module refuses corrupted record identities and hunk inventories before loading", async (t) => {
  const mutations: [string, (copy: Record) => void][] = [
    [
      "changed schema",
      (copy) => {
        copy.schema = "foreign";
      },
    ],
    [
      "foreign source",
      (copy) => {
        copy.source.after = "0".repeat(40);
      },
    ],
    [
      "native credit",
      (copy) => {
        copy.credit.native = true;
      },
    ],
    [
      "missing source",
      (copy) => {
        copy.files.pop();
      },
    ],
    [
      "changed digest",
      (copy) => {
        copy.files[0]!.after.sha256 = "0".repeat(64);
      },
    ],
    [
      "missing hunk",
      (copy) => {
        copy.files[0]!.hunks.pop();
      },
    ],
    [
      "duplicated hunk",
      (copy) => {
        copy.files[0]!.hunks.push(copy.files[0]!.hunks[0]!);
      },
    ],
    [
      "extra preamble",
      (copy) => {
        copy.compiledPreambles.push(copy.compiledPreambles[0]!);
      },
    ],
  ];
  for (const [name, change] of mutations)
    await t.test(name, () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-functional-custody-refusal-"));
      try {
        const target = path.join(directory, moduleFile);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(repository, moduleFile), target);
        const copy = structuredClone(record);
        change(copy);
        fs.mkdirSync(path.dirname(path.join(directory, recordFile)), { recursive: true });
        fs.writeFileSync(path.join(directory, recordFile), JSON.stringify(copy, null, 2) + "\n");
        const result = spawnSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `await import(${JSON.stringify(pathToFileURL(target).href)})`,
          ],
          { cwd: directory, encoding: "utf8", timeout: 30_000 },
        );
        assert.equal(result.error, undefined);
        assert.equal(result.signal, null);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /AssertionError/);
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });
});
