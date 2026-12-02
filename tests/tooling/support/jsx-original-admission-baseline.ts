/** Finite public-output preservation against the authenticated original source.
 * No runtime, performance, native-admission or shipping qualification is implied.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const ORIGINAL_ADMISSION_PACKETS_SHA256 =
  "057e880d3fdca6d8026cd0032f0d1699c088611a5afea13424ccae8056ac120a";
export const ORIGINAL_ADMISSION_RECEIPT_SHA256 =
  "df9fa3f34325bdf49caf21c1f295437da6b43be533e8520b27d6b478320f2900";
const fixture = new URL(
  "../../_fixtures/differential/jsx/original-admission-baseline-20261203/",
  import.meta.url,
);
const sourceIds = [
  "original-v-once-three-parameter-call",
  "already-supported-scalar",
  "single-parameter-v-once",
  "original-call-without-v-once",
  "disjoint-supported-and-error-roots",
] as const;

export interface OriginalAdmissionCase {
  readonly id: string;
  readonly source: string;
  readonly sourceSha256: string;
  readonly options: {
    readonly lang: "jsx";
    readonly jsxMode: "vdom";
    readonly jsxCompat: "native" | "babel";
    readonly sourceMap: boolean;
  };
}
export interface OriginalAdmissionSyntax {
  readonly status: number | null;
  readonly signal: string | null;
  readonly error: unknown;
}
export interface OriginalAdmissionPacket extends OriginalAdmissionCase {
  readonly actual: Readonly<Record<string, unknown>>;
  readonly ownKeys: readonly string[];
  readonly syntax: OriginalAdmissionSyntax;
}
export interface OriginalAdmissionBaseline {
  readonly packets: readonly OriginalAdmissionPacket[];
  readonly receipt: Readonly<Record<string, unknown>>;
}
export type OriginalAdmissionPolicy = "exact" | "fatal-suppressed" | "promoted";

const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
function record(value: unknown, label: string): asserts value is Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value), label);
}
function freeze(value: unknown): void {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}
function input(packet: OriginalAdmissionPacket): OriginalAdmissionCase {
  return {
    id: packet.id,
    source: packet.source,
    sourceSha256: packet.sourceSha256,
    options: packet.options,
  };
}
function policy(packet: OriginalAdmissionCase): OriginalAdmissionPolicy {
  if (packet.options.jsxCompat === "babel") return "exact";
  switch (packet.id) {
    case "already-supported-scalar":
    case "single-parameter-v-once":
      return "exact";
    case "original-call-without-v-once":
      return "promoted";
    case "original-v-once-three-parameter-call":
    case "disjoint-supported-and-error-roots":
      return "fatal-suppressed";
    default:
      throw new Error(`unregistered original admission case: ${packet.id}`);
  }
}

/** Authenticate the unmodified packet AND receipt bytes before exposing cases. */
export function authenticateOriginalAdmissionBaseline(
  packetsBytes: Uint8Array,
  receiptBytes: Uint8Array,
): OriginalAdmissionBaseline {
  assert.equal(
    digest(packetsBytes),
    ORIGINAL_ADMISSION_PACKETS_SHA256,
    "original packet byte custody",
  );
  assert.equal(
    digest(receiptBytes),
    ORIGINAL_ADMISSION_RECEIPT_SHA256,
    "original receipt byte custody",
  );
  const packets: unknown = JSON.parse(Buffer.from(packetsBytes).toString("utf8"));
  const receipt: unknown = JSON.parse(Buffer.from(receiptBytes).toString("utf8"));
  assert(Array.isArray(packets));
  assert.equal(packets.length, 20);
  record(receipt, "baseline receipt");
  assert.equal(receipt.run, 46984215718);
  assert.equal(receipt.artifact, 15661930034);
  assert.equal(receipt.packetsSha256, ORIGINAL_ADMISSION_PACKETS_SHA256);
  record(receipt.runtime, "baseline physical runtime");
  assert.equal(receipt.runtime.physicalRef, "640a99f5625fd56886aaf2234baeb5db380372ce");
  assert.equal(receipt.runtime.sourceTree, "f3acb5eab85933160eafb049f044261ac3e4e519");
  assert.equal(receipt.runtime.originalRef, "609a688ae09c01a52a3c2ffa22c2acef742691d1");
  assert.equal(
    receipt.runtime.sha256,
    "de3103fd521ca5b39176eb4045b2d66bf0e7f5d45f8d29277eef7eb0aff1641d",
  );
  record(receipt.result, "baseline result");
  assert.equal(receipt.result.runtimeSemanticsExecuted, false);
  for (const [index, row] of packets.entries()) {
    record(row, `baseline row ${index}`);
    const expectedId = sourceIds[Math.floor(index / 4)];
    assert.equal(row.id, expectedId);
    assert.equal(typeof row.source, "string");
    assert.equal(row.sourceSha256, digest(row.source as string));
    assert.deepEqual(row.options, {
      lang: "jsx",
      jsxMode: "vdom",
      jsxCompat: index % 4 < 2 ? "native" : "babel",
      sourceMap: index % 2 === 1,
    });
    record(row.actual, "baseline actual public object");
    assert.deepEqual(Reflect.ownKeys(row.actual), row.ownKeys);
  }
  freeze(packets);
  freeze(receipt);
  return Object.freeze({ packets: packets as OriginalAdmissionPacket[], receipt });
}

export function loadOriginalAdmissionBaseline(): OriginalAdmissionBaseline {
  return authenticateOriginalAdmissionBaseline(
    readFileSync(new URL("packets.json", fixture)),
    readFileSync(new URL("receipt.json", fixture)),
  );
}

/** All twenty cases, in the original source/compatibility/map order. */
export function originalAdmissionCases(): readonly OriginalAdmissionCase[] {
  return Object.freeze(
    loadOriginalAdmissionBaseline().packets.map((packet) => Object.freeze(input(packet))),
  );
}

function assertSyntax(value: unknown, status: number): void {
  record(value, "candidate syntax result");
  assert.equal(value.status, status, "Node --check status");
  assert.equal(value.signal, null, "Node --check must finish without a signal");
  assert.equal(value.error, null, "Node --check must have no spawn/transport error");
  // Stream bytes/paths/hashes are retained by the controller, not compared to
  // the old runner's absolute temporary filenames.
}
function assertPromotionMap(actual: unknown, baseline: unknown, source: string): void {
  assert.equal(typeof actual, "string", "promoted mapped route needs a map string");
  assert.equal(typeof baseline, "string");
  const map: unknown = JSON.parse(actual as string);
  const original: unknown = JSON.parse(baseline as string);
  record(map, "promoted source map");
  record(original, "original source map");
  assert.deepEqual(Object.keys(map).sort(), Object.keys(original).sort(), "source-map facet set");
  assert.equal(map.version, 3);
  assert.equal(map.file, original.file);
  assert.deepEqual(map.sources, original.sources);
  assert.deepEqual(map.sourcesContent, [source], "exact authored source content");
  assert(
    typeof map.mappings === "string" && map.mappings.length > 0,
    "nonempty generated mappings",
  );
  assert(/^[A-Za-z0-9+/;,]+$/.test(map.mappings), "encoded source-map mappings");
  assert(Array.isArray(map.names) && map.names.every((name: unknown) => typeof name === "string"));
}

function compareRow(value: unknown, baseline: OriginalAdmissionPacket): OriginalAdmissionPolicy {
  record(value, "candidate packet row");
  assert.deepEqual(
    Object.keys(value).sort(),
    ["id", "source", "sourceSha256", "options", "actual", "ownKeys", "syntax"].sort(),
    "closed candidate packet schema",
  );
  assert.deepEqual(
    {
      id: value.id,
      source: value.source,
      sourceSha256: value.sourceSha256,
      options: value.options,
    },
    input(baseline),
    "exact input, options and order",
  );
  record(value.actual, "candidate actual public object");
  assert.deepEqual(
    Reflect.ownKeys(value.actual),
    value.ownKeys,
    "ownKeys must describe the complete current object in order",
  );
  const selected = policy(baseline);
  if (selected === "exact") {
    assert.deepEqual(value.ownKeys, baseline.ownKeys, "exact public own-key order");
    assert.deepEqual(value.actual, baseline.actual, "complete original public packet");
    assertSyntax(value.syntax, baseline.syntax.status as number);
  } else if (selected === "fatal-suppressed") {
    const expected = Object.fromEntries(
      Object.entries(baseline.actual)
        .filter(([name]) => name !== "map")
        .map(([name, facet]) => [name, name === "code" ? "" : facet]),
    );
    assert.deepEqual(
      value.ownKeys,
      baseline.ownKeys.filter((name) => name !== "map"),
      "fatal output has no map key",
    );
    assert.deepEqual(value.actual, expected, "only fatal code/map publication may change");
    assertSyntax(value.syntax, 0);
  } else {
    assert.deepEqual(
      value.ownKeys,
      baseline.ownKeys,
      "promoted route keeps the exact public facet set and order",
    );
    assert(
      typeof value.actual.code === "string" && value.actual.code.trim().length > 0,
      "promoted route needs a nonempty module",
    );
    const expected: Record<string, unknown> = {
      ...baseline.actual,
      code: value.actual.code,
      errors: [],
      warnings: [],
    };
    if (baseline.options.sourceMap) {
      assertPromotionMap(value.actual.map, baseline.actual.map, baseline.source);
      expected.map = value.actual.map;
    }
    assert.deepEqual(
      value.actual,
      expected,
      "only promoted code, errors and mapped coordinates may change",
    );
    assertSyntax(value.syntax, 0);
  }
  return selected;
}

/** Check all twenty rows even when an earlier row fails. No skip/retry path. */
export function validateOriginalAdmissionPackets(rows: unknown) {
  const baseline = loadOriginalAdmissionBaseline();
  assert(Array.isArray(rows), "candidate packets must be an array");
  assert.equal(rows.length, 20, "all twenty candidate packets are mandatory");
  const failures: Error[] = [];
  const compared: { index: number; id: string; policy: OriginalAdmissionPolicy }[] = [];
  for (const [index, original] of baseline.packets.entries()) {
    try {
      compared.push({ index, id: original.id, policy: compareRow(rows[index], original) });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      failures.push(
        new Error(
          `original admission packet ${index} (${original.id}, ${original.options.jsxCompat}, map=${original.options.sourceMap}) failed: ${detail}`,
          { cause },
        ),
      );
    }
  }
  if (failures.length > 0)
    throw new AggregateError(
      failures,
      `${failures.length} of 20 original admission packets differ`,
    );
  const count = (selected: OriginalAdmissionPolicy) =>
    compared.filter((row) => row.policy === selected).length;
  assert.deepEqual([count("exact"), count("fatal-suppressed"), count("promoted")], [14, 4, 2]);
  return {
    routes: 20,
    exact: 14,
    fatalSuppressed: 4,
    promoted: 2,
    baselinePacketsSha256: ORIGINAL_ADMISSION_PACKETS_SHA256,
    baselineReceiptSha256: ORIGINAL_ADMISSION_RECEIPT_SHA256,
    runtimeSemanticsExecuted: false,
    scope:
      "original public packets and JavaScript syntax only; no runtime, performance, shipping or merge credit",
    compared,
  };
}
