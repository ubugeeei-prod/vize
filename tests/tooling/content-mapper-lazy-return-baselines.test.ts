/** Preserve complete prior sources and every process field outside the reviewed display delta. */
import { recordedSource } from "../../.x/support/compat/content-mapper/reviewed-source.ts";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  assertContentMapperDiagnosticSuccessor,
  authenticateContentMapperBaselineRecord,
  readContentMapperBaselinePredecessor,
  restoreContentMapperBaselineSource,
} from "./support/content-mapper-lazy-return-baselines.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(recordedSource(path, root));
const bytes = read("tests/_fixtures/tooling/content-mapper-lazy-return-baselines/record.json");
const record = authenticateContentMapperBaselineRecord(bytes);
const previous = JSON.parse(read(record.genericResults.previous.path).toString("utf8"));
const current = JSON.parse(read(record.genericResults.current.path).toString("utf8"));

test("all source successors restore their complete immediate predecessors", () => {
  assert.equal(record.sources.length, 4);
  for (const source of record.sources) {
    assert.deepEqual(readContentMapperBaselinePredecessor(source.path), read(source.previous.path));
  }
});

test("edited or unrecorded sources cannot borrow the predecessor receipt", () => {
  for (const source of record.sources) {
    assert.throws(() =>
      restoreContentMapperBaselineSource(source.path, read(source.previous.path)),
    );
    assert.throws(() =>
      restoreContentMapperBaselineSource(
        source.path,
        Buffer.concat([read(source.path), Buffer.from("\n")]),
      ),
    );
  }
  assert.throws(() => restoreContentMapperBaselineSource("unrecorded.rs", Buffer.from("")));
  assert.throws(() =>
    authenticateContentMapperBaselineRecord(Buffer.concat([bytes, Buffer.from("\n")])),
  );
});

test("the eighteen observed packets differ only by two complete lazy-return displays", () => {
  assertContentMapperDiagnosticSuccessor(previous, current);
});

test("a changed code, location, stream, status or observation cannot claim the display successor", () => {
  const probes = [
    (packets: typeof current) => {
      packets[14].status = 0;
    },
    (packets: typeof current) => {
      packets[14].success = true;
    },
    (packets: typeof current) => {
      packets[14].identity.line = 6;
    },
    (packets: typeof current) => {
      packets[14].stdout = packets[14].stdout.replace("TS2339", "TS2322");
    },
    (packets: typeof current) => {
      packets[14].stderr = "unexpected stderr";
    },
    (packets: typeof current) => {
      packets[14].stdoutBytes.push(0);
    },
    (packets: typeof current) => {
      packets.pop();
    },
    (packets: typeof current) => {
      packets[0].stdout = "a formerly clean project now fails";
    },
  ];
  for (const mutate of probes) {
    const changed = structuredClone(current);
    mutate(changed);
    assert.throws(() => assertContentMapperDiagnosticSuccessor(previous, changed));
  }
  assert.throws(() => assertContentMapperDiagnosticSuccessor(previous, previous));
});

test("the published-host recursive-read record still authenticates its unchanged complete source", () => {
  const historical = JSON.parse(
    read("tests/_fixtures/tooling/lazy-constructor-return-diagnostic-span/record.json").toString(
      "utf8",
    ),
  );
  const previous = readContentMapperBaselinePredecessor(historical.source);
  assert.equal(previous.length, historical.after.bytes);
  assert.equal(createHash("sha256").update(previous).digest("hex"), historical.after.sha256);
  const original = read(
    "tests/_fixtures/tooling/lazy-constructor-return-diagnostic-span/predecessor.rs.txt",
  );
  assert.equal(original.length, historical.before.bytes);
  assert.equal(createHash("sha256").update(original).digest("hex"), historical.before.sha256);
  assert.deepEqual(historical.reference.hosts, ["typescript@7.1.0-beta", "tsrs@7.1.0-beta.tsrs8"]);
  assert.deepEqual(historical.after.recursiveRead, { code: 5114, line: 6, column: 1 });
});
