import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  asArray,
  asNumber,
  asRecord,
  asString,
  asStringArray,
  parseJson,
} from "../../tools/support/json-value.ts";
import { hash } from "../../tests/performance/support/current-baseline/wire.ts";
import type { LspPosition } from "../../tests/tooling/support/lsp/protocol.ts";

export const directory = fileURLToPath(new URL("./", import.meta.url));
export const assignmentSha = "3318e4bd192b7ea51e98a71d297fd43cdd5699ecc9b31fa0cf648751d1697808";
export type Role = "base" | "head";
export type Row = {
  globalRow: number;
  cell: string;
  cohort: "candidate" | "aa" | "hh";
  pair: number;
  pairPosition: number;
  logicalSide: "A" | "B";
  order: string[];
  sortKey: string;
};
export type Query = { position: LspPosition; closingPosition: LspPosition; result: unknown };
export type Fixture = {
  id: string;
  before: Buffer;
  after: Buffer;
  beforeRequest: Query;
  afterRequest: Query;
};

export function input(relative: string): Buffer {
  assert(relative.length > 0 && !path.isAbsolute(relative));
  assert(relative.split("/").every((part) => part !== "" && part !== "." && part !== ".."));
  const root = fs.realpathSync(directory),
    file = path.resolve(root, relative);
  assert(file.startsWith(root + path.sep));
  assert.equal(fs.realpathSync(file), file, "fixture symlinks are refused");
  assert(fs.lstatSync(file).isFile());
  return fs.readFileSync(file);
}

function position(value: unknown): LspPosition {
  const row = asRecord(value),
    line = asNumber(row.line),
    character = asNumber(row.character);
  assert(Number.isSafeInteger(line) && line >= 0);
  assert(Number.isSafeInteger(character) && character >= 0);
  return { line, character };
}

function query(value: unknown): Query {
  const row = asRecord(value);
  assert.deepEqual(Object.keys(row).sort(), ["closingPosition", "position", "result"]);
  return {
    position: position(row.position),
    closingPosition: position(row.closingPosition),
    result: row.result,
  };
}

export function disposition(row: Row): {
  role: Role;
  native: boolean | undefined;
  fixture: string;
} {
  const side = row.cohort === "aa" ? "A" : row.cohort === "hh" ? "B" : row.logicalSide;
  if (row.cell.startsWith("image-"))
    return { role: side === "A" ? "base" : "head", native: undefined, fixture: row.cell.slice(6) };
  assert(row.cell.startsWith("admission-"));
  return { role: "head", native: side === "B", fixture: row.cell.slice(10) };
}

export function loadPlan() {
  const protocolBytes = input("protocol.json"),
    protocol = asRecord(parseJson(protocolBytes.toString("utf8")));
  assert.equal(protocol.version, 4);
  const assignment = input("assignment-160.json");
  assert.equal(hash(assignment), assignmentSha);
  assert.equal(asRecord(protocol.assignment).sha256, assignmentSha);
  const fixtures = new Map<string, Fixture>();
  for (const value of asArray(protocol.fixtures)) {
    const item = asRecord(value),
      id = asString(item.id);
    const read = (key: string) => {
      const meta = asRecord(item[key]),
        bytes = input(asString(meta.file));
      assert.equal(bytes.length, asNumber(meta.bytes));
      assert.equal(hash(bytes), asString(meta.sha256));
      return bytes;
    };
    assert(!fixtures.has(id));
    fixtures.set(id, {
      id,
      before: read("before"),
      after: read("after"),
      beforeRequest: query(item.beforeRequest),
      afterRequest: query(item.afterRequest),
    });
  }
  assert.deepEqual([...fixtures.keys()], ["small-3471", "large-unicode-crlf-1024"]);
  const rows: Row[] = asArray(asRecord(parseJson(assignment.toString("utf8"))).rows).map(
    (value, index) => {
      const item = asRecord(value),
        cohort = asString(item.cohort),
        side = asString(item.logicalSide);
      assert(cohort === "candidate" || cohort === "aa" || cohort === "hh");
      assert(side === "A" || side === "B");
      const row: Row = {
        globalRow: asNumber(item.globalRow),
        cell: asString(item.cell),
        cohort,
        pair: asNumber(item.pair),
        pairPosition: asNumber(item.pairPosition),
        logicalSide: side,
        order: asStringArray(item.order),
        sortKey: asString(item.sortKey),
      };
      assert.equal(row.globalRow, index + 1);
      assert.deepEqual([...row.order].sort(), ["A", "B"]);
      assert.equal(row.logicalSide, row.order[row.pairPosition - 1]);
      assert(fixtures.has(disposition(row).fixture));
      return row;
    },
  );
  assert.equal(rows.length, 160);
  const pairs = new Set<string>();
  for (let index = 0; index < rows.length; index += 2) {
    const a = rows[index]!,
      b = rows[index + 1]!;
    assert.equal(a.pairPosition, 1);
    assert.equal(b.pairPosition, 2);
    for (const key of ["cell", "cohort", "pair", "sortKey"] as const) assert.equal(a[key], b[key]);
    assert.deepEqual(a.order, b.order);
    const key = `${a.cell}/${a.cohort}/${a.pair}`;
    assert(!pairs.has(key));
    pairs.add(key);
  }
  for (const cell of new Set(rows.map((row) => row.cell)))
    for (const [cohort, count] of [
      ["candidate", 24],
      ["aa", 8],
      ["hh", 8],
    ] as const)
      assert.equal(rows.filter((row) => row.cell === cell && row.cohort === cohort).length, count);
  assert.equal(new Set(rows.map((row) => row.cell)).size, 4);
  const pins = asRecord(protocol.sourcePair);
  const base = asString(pins.proposedBase),
    head = asString(pins.proposedCandidate),
    headTree = asString(pins.proposedCandidateTree);
  for (const value of [base, head, headTree]) assert.match(value, /^[a-f0-9]{40}$/);
  return {
    protocol,
    protocolHash: hash(protocolBytes),
    rows,
    fixtures,
    base,
    head,
    headTree,
    candidateCheckRun: asNumber(pins.candidateCheckRun),
    initialize: parseJson(input("fixtures/initialize-response.json").toString("utf8")),
  };
}

export const save = (file: string, value: unknown): void =>
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
