import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeComponentDisplayNames } from "../../_fixtures/byte-custody/tests/_helpers/component-display-names-transition.ts";
import type { PacketGoldens, Transform } from "./content-mapper-instance-globals-10617.ts";
import { selectPacketGoldens as selectPredecessor } from "./content-mapper-instance-globals-packets-10617.ts";
import { withSharedNamespaceImport } from "./content-mapper-instance-globals-shared-namespace-10617.ts";
import { withSharedVueTypeGuard } from "./content-mapper-instance-globals-shared-types-10617.ts";
export {
  hasCompleteHostMatrix,
  hasCompletePacketQualification,
} from "./content-mapper-instance-globals-packets-10617.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const directory = path.join(root, "tests/_fixtures/instance-globals-packet-successors");
export const INSTANCE_GLOBALS_SUCCESSOR_SHA256 =
  "2175125da7169191c4cdc6daa0587ab4b2d217f647a9b0ed00762e6334a2d7fe";
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

type Edit = { start: number; end: number; after: string; before: string };
type Row = {
  label: string;
  edits: Edit[];
  remainders: Array<{ after: string; before: string }>;
};
type Book = {
  schema: string;
  version: number;
  qualificationCredit: boolean;
  before: { path: string; sha256: string };
  after: { path: string; sha256: string };
  inverse: { path: string; sha256: string; frozen: string };
  capture: {
    launch: string;
    launchSha256: string;
    producer: Record<string, unknown> & {
      sourceRevision: string;
      binarySha256: string;
      predecessor: unknown;
    };
  };
  rows: Row[];
};

/** The live campaign uses the closed successor; historical selectors retain their own images. */
export function selectPacketGoldens(...args: Parameters<typeof selectPredecessor>) {
  const previous = selectPredecessor(...args);
  return previous
    ? withSharedNamespaceImport(withSharedVueTypeGuard(readInstanceGlobalPacketSuccessor(previous)))
    : undefined;
}

function readPinned(file: string, digest: string): Buffer {
  const bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), digest, file);
  return bytes;
}

/** Preserve the named component alias already present in this older packet family. */
function previousText(current: string, previous: string, row: Row): string {
  const alias = /^type ([\w$]+) = (.+);\n(?=declare const __vize_component__: \1;)/m.exec(previous);
  assert.ok(alias, `${row.label}: original named component owner`);
  const name = alias[1]!;
  assert.equal(current.split(`type ${name} = `).length, 2);
  assert.equal(current.split(`declare const __vize_component__: ${name};`).length, 2);
  let text = beforeComponentDisplayNames(current);
  const declaration = /^declare const __vize_component__: (.+);$/gm;
  assert.equal([...text.matchAll(declaration)].length, 1);
  text = text.replace(
    declaration,
    (_, body: string) => `type ${name} = ${body};\ndeclare const __vize_component__: ${name};`,
  );
  for (const edit of row.remainders) {
    assert.ok(edit.after.length > 0);
    assert.equal(text.split(edit.after).length, 2, `${row.label}: one explicit helper hunk`);
    text = text.replace(edit.after, () => edit.before);
  }
  assert.equal(text, previous, `${row.label}: complete source-derived text inverse`);
  return text;
}

/** Invert generated UTF-8 coordinates; source coordinates and opaque values stay intact. */
export function restoreInstanceGlobalPacket(
  current: Transform,
  previous: Transform,
  row: Row,
): Transform {
  const bytes = Buffer.from(current.text);
  let end = 0;
  for (const edit of row.edits) {
    assert.ok(Number.isInteger(edit.start) && Number.isInteger(edit.end));
    assert.ok(edit.start >= end && edit.end >= edit.start && edit.end <= bytes.length);
    assert.deepEqual(bytes.subarray(edit.start, edit.end), Buffer.from(edit.after));
    end = edit.end;
  }
  let inverse = bytes;
  for (const edit of [...row.edits].reverse()) {
    inverse = Buffer.concat([
      inverse.subarray(0, edit.start),
      Buffer.from(edit.before),
      inverse.subarray(edit.end),
    ]);
  }
  assert.equal(inverse.toString(), previousText(current.text, previous.text, row));
  const point = (offset: number, role: "start" | "end") => {
    assert.ok(Number.isInteger(offset) && offset >= 0 && offset <= bytes.length);
    let delta = 0;
    for (const edit of row.edits) {
      if (offset < edit.start) break;
      const beforeLength = Buffer.byteLength(edit.before);
      if (edit.start === edit.end && offset === edit.start)
        return offset + delta + (role === "start" ? beforeLength : 0);
      if (offset === edit.start) return offset + delta;
      assert.ok(
        offset >= edit.end,
        `${row.label}: a generated boundary cannot be hidden inside an edited token`,
      );
      delta += beforeLength - (edit.end - edit.start);
    }
    return offset + delta;
  };
  const restored = structuredClone(current);
  restored.text = inverse.toString();
  for (const mapping of restored.mappings) {
    assert.equal(mapping.length, 6);
    const start = point(mapping[0]!, "start");
    const finish = point(mapping[0]! + mapping[1]!, "end");
    assert.ok(finish >= start);
    mapping[0] = start;
    mapping[1] = finish - start;
  }
  const directives = restored.diagnosticDirectives as { directives: number[][] };
  assert.ok(directives && Array.isArray(directives.directives));
  for (const directive of directives.directives) {
    assert.equal(directive.length, 6);
    directive[2] = point(directive[2]!, "start");
    directive[3] = point(directive[3]!, "end");
  }
  assert.equal(
    JSON.stringify(restored),
    JSON.stringify(previous),
    `${row.label}: every original byte, mapping, directive and opaque field must return`,
  );
  return restored;
}

export function readInstanceGlobalPacketSuccessor(previous: PacketGoldens): PacketGoldens {
  const book = JSON.parse(
    readPinned(path.join(directory, "manifest.json"), INSTANCE_GLOBALS_SUCCESSOR_SHA256).toString(),
  ) as Book;
  assert.equal(book.schema, "vize.instance-global-packet-successor");
  assert.equal(book.version, 1);
  assert.equal(book.qualificationCredit, false);
  assert.deepEqual(
    JSON.parse(readPinned(path.join(root, book.before.path), book.before.sha256).toString()),
    previous,
  );
  readPinned(path.join(root, book.inverse.path), book.inverse.sha256);
  readPinned(path.join(directory, book.inverse.frozen), book.inverse.sha256);
  const launch = JSON.parse(
    readPinned(path.join(directory, book.capture.launch), book.capture.launchSha256).toString(),
  ) as { receipt: { sourceRevision: string; binarySha256: string } };
  assert.equal(launch.receipt.sourceRevision, book.capture.producer.sourceRevision);
  assert.equal(launch.receipt.binarySha256, book.capture.producer.binarySha256);
  assert.deepEqual(book.capture.producer.predecessor, previous.producer);
  const current = JSON.parse(
    readPinned(path.join(directory, book.after.path), book.after.sha256).toString(),
  ) as PacketGoldens;
  assert.deepEqual(current.producer, book.capture.producer);
  for (const key of ["schema", "version", "issue", "complete", "transport", "globalsSha256Meaning"])
    assert.deepEqual(current[key], previous[key]);
  assert.equal(current.provenance, "manifest.json");
  const expectedRemainders = ["lf", "crlf-unicode"].flatMap((variant) =>
    ["slot-shadow", "options-own-method", "mixed-slot-scope"].map((id) => `${variant}/${id}`),
  );
  assert.deepEqual(
    book.rows.filter((row) => row.remainders.length > 0).map((row) => row.label),
    expectedRemainders,
  );
  assert.equal(book.rows.length, 80);
  assert.deepEqual(
    book.rows.map(({ label }) => label),
    previous.packets.map(({ label }) => label),
  );
  assert.deepEqual(
    current.packets.map(({ label }) => label),
    previous.packets.map(({ label }) => label),
  );
  const restored = structuredClone(current);
  restored.packets.forEach((packet, index) => {
    packet.result = restoreInstanceGlobalPacket(
      packet.result,
      previous.packets[index]!.result,
      book.rows[index]!,
    );
  });
  assert.deepEqual(
    restored.packets,
    previous.packets,
    "the complete 80-packet predecessor remains immutable",
  );
  return current;
}
