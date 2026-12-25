import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import {
  assertWholeTransform,
  fullPacketMutations,
  readGlobalsFixture,
  type PacketGoldens,
  type Transform,
} from "./support/content-mapper-instance-globals-10617.ts";
import { selectPacketGoldens } from "./support/content-mapper-instance-globals-packets-10617.ts";
import {
  readInstanceGlobalPacketSuccessor,
  restoreInstanceGlobalPacket,
  selectPacketGoldens as selectCurrentPacketGoldens,
} from "./support/content-mapper-instance-globals-successor-10617.ts";
import { withSharedNamespaceImport } from "./support/content-mapper-instance-globals-shared-namespace-10617.ts";
import { withSharedVueTypeGuard } from "./support/content-mapper-instance-globals-shared-types-10617.ts";

const { authority, files, cases } = readGlobalsFixture();
const before = JSON.parse(files.get(authority.currentSourcePackets)!) as PacketGoldens;
const after = readInstanceGlobalPacketSuccessor(before);
const book = JSON.parse(
  fs.readFileSync(
    new URL("../_fixtures/instance-globals-packet-successors/manifest.json", import.meta.url),
    "utf8",
  ),
);

test("the real selector retains all 80 complete packets and their independent predecessor", () => {
  assert.deepEqual(
    selectCurrentPacketGoldens(authority, files, cases),
    withSharedNamespaceImport(withSharedVueTypeGuard(after)),
  );
  assert.deepEqual(selectPacketGoldens(authority, files, cases), before);
  assert.equal(
    before.producer && (before.producer as { sourceRevision: string }).sourceRevision,
    "463bb1ce6fa9ba3354a14314bfbb88d2404db05c",
  );
  assert.equal(after.packets.length, 80);
  for (let index = 0; index < after.packets.length; index++) {
    assertWholeTransform(
      restoreInstanceGlobalPacket(
        after.packets[index]!.result,
        before.packets[index]!.result,
        book.rows[index],
      ),
      before.packets[index]!.result,
    );
  }
  assert.deepEqual(
    book.rows
      .filter((row: { remainders: unknown[] }) => row.remainders.length > 0)
      .map((row: { label: string }) => row.label),
    ["lf", "crlf-unicode"].flatMap((variant) =>
      ["slot-shadow", "options-own-method", "mixed-slot-scope"].map((id) => `${variant}/${id}`),
    ),
  );
  assert.equal(book.qualificationCredit, false);
});

test("successor provenance describes its own capture and the inverse uses frozen bytes", () => {
  assert.notEqual(after.status, before.status);
  assert.match(after.status as string, /48857298032 on 447a74763784/);
  assert.equal(after.provenance, "manifest.json");
  assert.deepEqual(after.producer, book.capture.producer);
  assert.equal(
    book.inverse.path,
    "tests/_fixtures/byte-custody/tests/_helpers/component-display-names-transition.ts",
  );
});

test("actual packets still use the original strict full-packet assertion", () => {
  const current = after.packets[0]!.result;
  fullPacketMutations(current, after.packets.find((row) => row.label === "lf/loop-shadow")!.result);
  const changed = structuredClone(current);
  changed.text = changed.text.replace("GlobalsInstance", "WrongInstance");
  assert.notEqual(changed.text, current.text);
  assert.throws(() => assertWholeTransform(changed, current));
});

test("source positions, mapping order, directives and unknown fields cannot disappear in the inverse", () => {
  const mutations: Array<(packet: Transform) => void> = [
    (packet) => {
      packet.mappings[0]![2]!++;
    },
    (packet) => {
      packet.mappings.reverse();
    },
    (packet) => {
      const directives = packet.diagnosticDirectives as { directives: number[][] };
      directives.directives[0]![3]!++;
    },
    (packet) => {
      packet.opaqueSentinel = { retained: [1, "日本語🍣"] };
    },
  ];
  for (const label of ["lf/original", "crlf-unicode/original"]) {
    const index = after.packets.findIndex((row) => row.label === label);
    assert.ok(index >= 0);
    for (const mutate of mutations) {
      const changed = structuredClone(after.packets[index]!.result);
      mutate(changed);
      assert.throws(() =>
        restoreInstanceGlobalPacket(changed, before.packets[index]!.result, book.rows[index]),
      );
    }
  }
});

test("a generated boundary inside a changed token has no invented projection", () => {
  const changed = structuredClone(after.packets[0]!.result);
  const edit = book.rows[0].edits.find(
    (row: { start: number; end: number }) => row.end - row.start > 2,
  );
  assert.ok(edit);
  changed.mappings[0]![0] = edit.start + 1;
  changed.mappings[0]![1] = 1;
  assert.throws(
    () => restoreInstanceGlobalPacket(changed, before.packets[0]!.result, book.rows[0]),
    /boundary cannot be hidden inside an edited token/,
  );
});

test("a foreign or provisional predecessor cannot acquire the recorded successor", () => {
  for (const mutate of [
    (packets: PacketGoldens) => {
      packets.complete = false;
    },
    (packets: PacketGoldens) => {
      packets.packets.reverse();
    },
    (packets: PacketGoldens) => {
      packets.packets[0]!.result.text += "\n// foreign source";
    },
  ]) {
    const changed = structuredClone(before);
    mutate(changed);
    assert.throws(() => readInstanceGlobalPacketSuccessor(changed));
  }
});
