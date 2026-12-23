import assert from "node:assert/strict";
import type { PacketGoldens } from "./content-mapper-instance-globals-10617.ts";

// The slot contract writes its unresolved-type guard once in `vize/virtual-ts`
// instead of repeating it inline for each attribute type.
const attributeTypes = ["VNodeProps", "AllowedComponentProps", "ComponentCustomProps"];
const inline = attributeTypes
  .map(
    (name) =>
      `({ v: $Vue${name} } extends { v: { readonly __vizeUnresolved: true } } ? {} : $Vue${name})`,
  )
  .join(" & ");
const shared = attributeTypes
  .map((name) => `import("vize/virtual-ts").$ResolvedVueType<$Vue${name}>`)
  .join(" & ");
const changed = ["slot-shadow", "mixed-slot-scope"];

/** Move the recorded packets to the shared guard; no authored position may touch the edit. */
export function withSharedVueTypeGuard(goldens: PacketGoldens): PacketGoldens {
  const next = structuredClone(goldens);
  const edited: string[] = [];
  for (const { label, result } of next.packets) {
    const pieces = result.text.split(inline);
    if (pieces.length === 1) continue;
    assert.equal(pieces.length, 2, `${label}: one inline guard`);
    edited.push(label);
    const start = Buffer.byteLength(pieces[0]!);
    const end = start + Buffer.byteLength(inline);
    const delta = Buffer.byteLength(shared) - Buffer.byteLength(inline);
    const point = (offset: number) => {
      assert.ok(offset <= start || offset >= end, `${label}: a position inside the guard`);
      return offset >= end ? offset + delta : offset;
    };
    result.text = pieces.join(shared);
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
