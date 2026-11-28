import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export interface Diagnostic {
  readonly code: number;
  readonly category: number;
  readonly file: string;
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly message: string | { text: string; next?: readonly unknown[] };
  readonly relatedInformation?: readonly Diagnostic[];
}
export interface Packet {
  readonly format: string;
  readonly formatVersion: number;
  readonly typescript: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Authored contracts identify each intended failure independently of generated SDK declarations. */
export const negativeCases = [
  {
    id: "stack-gap-string",
    file: "types/negative.vue",
    token: "gap",
    occurrence: 0,
    code: 2322,
    message: "Type 'string' is not assignable to type 'number'.",
  },
  {
    id: "text-number",
    file: "types/negative.vue",
    token: "text",
    occurrence: 0,
    code: 2322,
    message: "Type 'number' is not assignable to type 'string'.",
  },
  {
    id: "text-required",
    file: "types/negative.vue",
    token: "NativeText",
    occurrence: 2,
    code: 2345,
    messagePrefix: "Argument of type '{}' is not assignable to parameter of type '",
  },
  {
    id: "button-label-boolean",
    file: "types/negative.vue",
    token: "label",
    occurrence: 0,
    code: 2322,
    message: "Type 'boolean' is not assignable to type 'string'.",
  },
  {
    id: "press-payload",
    file: "types/negative-emits.ts",
    token: "1",
    occurrence: 0,
    code: 2554,
    message: "Expected 1 arguments, but got 2.",
  },
  {
    id: "unsupported-event",
    file: "types/negative-emits.ts",
    token: '"click"',
    occurrence: 0,
    code: 2345,
    message: `Argument of type '"click"' is not assignable to parameter of type '"press"'.`,
  },
] as const;

function sourceSpan(source: string, token: string, occurrence: number) {
  let start = -1;
  for (let index = 0; index <= occurrence; index++) start = source.indexOf(token, start + 1);
  assert(start >= 0, `authored negative token must exist: ${token}`);
  return { start, end: start + token.length };
}

export function admitNegativePackets(
  installed: Packet,
  source: Packet,
  fixture: (file: string) => string,
) {
  assert.equal(source.format, "vize.native-runtime.type-diagnostics");
  assert.equal(source.formatVersion, 1);
  assert.equal(source.typescript, "6.0.3");
  const used = new Set<Diagnostic>();
  for (const expected of negativeCases) {
    const range = sourceSpan(fixture(expected.file), expected.token, expected.occurrence);
    const matches = source.diagnostics.filter(
      (item) => item.file === expected.file && item.start === range.start && item.end === range.end,
    );
    assert.equal(matches.length, 1, `one exact source-oracle diagnostic for ${expected.id}`);
    const actual = matches[0]!;
    assert.equal(actual.category, 1);
    assert.equal(actual.code, expected.code, expected.id);
    assert.equal(actual.text, expected.token, expected.id);
    const head = typeof actual.message === "string" ? actual.message : actual.message.text;
    if ("message" in expected) {
      assert.equal(head, expected.message, expected.id);
      if (typeof actual.message !== "string")
        assert.equal(actual.message.next, undefined, expected.id);
    } else {
      assert(head.startsWith(expected.messagePrefix), expected.id);
      assert(
        JSON.stringify(actual.message).includes("Property 'text' is missing in type '{}'"),
        expected.id,
      );
    }
    used.add(actual);
  }
  assert.equal(used.size, source.diagnostics.length, "no unrelated source-oracle diagnostics");
  // Includes complete nested message chains, related information and all mapped positions.
  // Only the collector's enclosing consumer root is normalized, never symbols or messages.
  assert.deepEqual(
    installed,
    source,
    "installed public declarations must retain the full source diagnostic packets",
  );
  return {
    format: "vize.native-runtime.negative-type-admission",
    formatVersion: 1,
    cases: negativeCases.map((item) => item.id),
    diagnosticPacketSha256: createHash("sha256").update(JSON.stringify(installed)).digest("hex"),
    sourceOracleEqual: true,
    installedPacket: installed,
    sourcePacket: source,
  };
}
