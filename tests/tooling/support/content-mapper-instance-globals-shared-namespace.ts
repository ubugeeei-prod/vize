import assert from "node:assert/strict";
import { forwardSharedNamespace } from "../../_helpers/shared-namespace-output-transition.ts";
import type { PacketGoldens } from "./content-mapper-instance-globals-10617.ts";

const importType = 'import("vize/virtual-ts").';
const qualifier = "__vize_shared.";
const namespaceImport = "import type * as __vize_shared from 'vize/virtual-ts';\n";
const changed = ["slot-shadow", "mixed-slot-scope"];

type Edit = { start: number; end: number; after: string };

/** The import types that became qualified names, and the one import they share. */
function namespaceEdits(before: string, after: string): Edit[] {
  const edits: Edit[] = [];
  let read = 0;
  let written = 0;
  while (read < before.length || written < after.length) {
    if (after.startsWith(namespaceImport, written)) {
      edits.push({ start: read, end: read, after: namespaceImport });
      written += namespaceImport.length;
    } else if (before.startsWith(importType, read) && after.startsWith(qualifier, written)) {
      edits.push({ start: read, end: read + importType.length, after: qualifier });
      read += importType.length;
      written += qualifier.length;
    } else {
      assert.equal(after[written], before[read], "only the shared import spelling changes");
      read += 1;
      written += 1;
    }
  }
  return edits.map(({ start, end, after }) => ({
    start: Buffer.byteLength(before.slice(0, start)),
    end: Buffer.byteLength(before.slice(0, end)),
    after,
  }));
}

/** Move the recorded packets to the shared import; no authored position may touch an edit. */
export function withSharedNamespaceImport(goldens: PacketGoldens): PacketGoldens {
  const next = structuredClone(goldens);
  const edited: string[] = [];
  for (const { label, result } of next.packets) {
    const text = forwardSharedNamespace(result.text);
    if (text === result.text) continue;
    edited.push(label);
    const edits = namespaceEdits(result.text, text);
    const point = (offset: number) => {
      let delta = 0;
      for (const { start, end, after } of edits) {
        if (offset <= start) break;
        assert.ok(offset >= end, `${label}: a position inside the shared import`);
        delta += Buffer.byteLength(after) - (end - start);
      }
      return offset + delta;
    };
    result.text = text;
    for (const mapping of result.mappings) {
      const finish = point(mapping[0]! + mapping[1]!);
      mapping[0] = point(mapping[0]!);
      mapping[1] = finish - mapping[0];
    }
    const { directives } = result.diagnosticDirectives as { directives: number[][] };
    for (const directive of directives) {
      directive[2] = point(directive[2]!);
      directive[3] = point(directive[3]!);
    }
  }
  assert.deepEqual(
    edited,
    ["lf", "crlf-unicode"].flatMap((variant) => changed.map((id) => `${variant}/${id}`)),
  );
  return next;
}
