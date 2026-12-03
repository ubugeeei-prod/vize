import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { deserialize, serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import {
  matchesCompletedNewlineRootWarning,
  observeCompletedNewlineRootWarning,
} from "./support/native-beta-dto/historical-completed-newline-root-warning.ts";
import { matchesHistoricalRootWarning } from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observeCompletedNewlineRootWarning>;
const raw = gunzipSync(
  fs.readFileSync(
    new URL(
      "../_fixtures/tooling/native-completed-newline-root-warning/47186905531-before-7.0.2.json.gz",
      import.meta.url,
    ),
  ),
);
assert.equal(raw.length, 10_746_648);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "011e4380ad4abaa6f180c30b4ecfe31296c7d34987dad17988685814d4c86a63",
);
function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
const parsed: unknown = JSON.parse(raw.toString("utf8"), (_key, value: unknown) => {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const row = object(value);
    if (row.type === "Buffer") {
      assert(Array.isArray(row.data));
      assert(
        row.data.every(
          (byte: unknown) =>
            typeof byte === "number" && Number.isInteger(byte) && byte >= 0 && byte <= 255,
        ),
      );
      return Buffer.from(row.data);
    }
  }
  return value;
});
const template = serialize(object(parsed).args);
function fixture(): Args {
  const value: unknown = deserialize(template);
  // This exact tuple's complete bytes were authenticated above, not accepted from a caller.
  function tuple(input: unknown): asserts input is Args {
    assert(Array.isArray(input) && input.length === 7);
  }
  tuple(value);
  function bind(row: unknown): void {
    if (row === null || typeof row !== "object" || Buffer.isBuffer(row)) return;
    if (Array.isArray(row)) {
      row.forEach(bind);
      return;
    }
    const fields = object(row);
    if (typeof fields.captureSha256 === "string" && typeof fields.line === "number") {
      Object.freeze(row);
      registerMergedPoint(row);
    }
    if (typeof fields.captureSha256 === "string" && typeof fields.completionLine === "number") {
      Object.freeze(row);
      registerMergedCompletion(row);
    }
    Object.values(fields).forEach(bind);
  }
  bind(value);
  for (const row of [...value[3], ...value[4]])
    if (row.completion?.returnedBy?.basis === "explicit-resume") registerExplicitIoSpan(row);
  return value;
}

test("the complete captured newline warning remains an exact historical negative", () => {
  const args = fixture(),
    before = serialize(args);
  const result = observeCompletedNewlineRootWarning(...args);
  assert.equal(result.kind, "completed-newline-root-warning");
  assert.equal(result.completedStderr.bytes, 33);
  assert.equal(result.observedRootRegistrationAcknowledged, true);
  assert.equal(result.stderrOutputComplete, true);
  assert.equal(result.rawIOComplete, true);
  assert.equal(result.stderrWrites.length, 2);
  assert.deepEqual(serialize(args), before);
  for (const key of [
    "nativeQualification",
    "candidateFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(result[key], false);
  const disposition = buildRoleDisposition({
    source: args[2].source,
    role: "before",
    sdk: "7.0.2",
    baseline: false,
    stableRegistrationBaseline: true,
    registrationRefusals: 0,
    nativeOwners: 7,
    watcher: [],
    split: [],
    terminal: [],
    rootWarnings: [{ observation: result }],
  });
  for (const key of [
    "nativeQualification",
    "dtoFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(disposition[key], false);
});

test("the new matcher does not alter bare, header or cancellation authority", () => {
  const exact = Buffer.from("\n1 paths ineligible for watching\n");
  assert.equal(matchesCompletedNewlineRootWarning(exact), true);
  assert.equal(matchesHistoricalRootWarning(exact), false);
  assert.equal(matchesHistoricalRootWarning(exact.subarray(1)), true);
  for (const bytes of [
    exact.subarray(1),
    Buffer.concat([Buffer.from("\n"), exact]),
    Buffer.concat([exact, Buffer.from("other\n")]),
    Buffer.concat([exact, Buffer.from("errors updating watches: invented\n")]),
  ])
    assert.equal(matchesCompletedNewlineRootWarning(bytes), false);
});

test("context, whole channels, two exact writes and raw merged order are mandatory", () => {
  const mutants: Array<[string, (args: Args) => void]> = [
    [
      "candidate",
      (a) => {
        a[2].role = "after";
      },
    ],
    [
      "foreign source",
      (a) => {
        a[2].source = "0".repeat(40);
      },
    ],
    [
      "beta",
      (a) => {
        a[2].sdkVersion = "7.1.0-beta";
      },
    ],
    [
      "foreign image",
      (a) => {
        a[2].sdkSha256 = "0".repeat(64);
      },
    ],
    [
      "foreign root",
      (a) => {
        a[2].projectRoots = ["/tmp/foreign"];
      },
    ],
    [
      "wrong API prefix",
      (a) => {
        a[6].precedingNonProtocolBytes = 0;
      },
    ],
    [
      "missing watch log",
      (a) => {
        a[1] = a[1].slice(0, -1);
      },
    ],
    [
      "missing watcher ACK",
      (a) => {
        a[0] = a[0].slice(0, -1);
      },
    ],
    [
      "extra whole TABglob packet",
      (a) => {
        const info = a[1].map(object).find((row) => object(row.result ?? {}).configFilePath);
        assert(info);
        const config = object(info.result).configFilePath;
        assert(typeof config === "string");
        const packet = {
          jsonrpc: "2.0",
          method: "window/logMessage",
          params: { type: 3, message: `\t${config.slice(0, -"/tsconfig.json".length)}/**/*` },
        };
        const payload = Buffer.from(JSON.stringify(packet));
        const frame = Buffer.concat([
          Buffer.from(`Content-Length: ${payload.length}\r\n\r\n`),
          payload,
        ]);
        const last = a[3].filter((row) => row.op === "write" && row.fd === 1).at(-1)!;
        last.data = Buffer.concat([frame, last.data]);
        a[1] = [...a[1].slice(0, -1), packet, a[1].at(-1)];
      },
    ],
    [
      "foreign owner",
      (a) => {
        a[5].nativeOwner += 1_000_000;
      },
    ],
    [
      "foreign parent",
      (a) => {
        a[5].members[1]!.parent = 0;
      },
    ],
    [
      "missing thread exit",
      (a) => {
        a[5].threadExits.pop();
      },
    ],
    [
      "nonzero exit",
      (a) => {
        a[5].threadExits[0]!.code = 1;
      },
    ],
    [
      "foreign writer",
      (a) => {
        a[3].find((r) => r.fd === 2)!.tid += 1_000_000;
      },
    ],
    [
      "extra LF",
      (a) => {
        a[3].find((r) => r.fd === 2)!.data = Buffer.from("\n\n");
      },
    ],
    [
      "unrelated error",
      (a) => {
        a[3].filter((r) => r.fd === 2)[1]!.data = Buffer.from("unrelated error\n");
      },
    ],
    [
      "added cancellation",
      (a) => {
        const r = a[3].filter((r) => r.fd === 2)[1]!;
        r.data = Buffer.concat([r.data, Buffer.from("errors updating watches: invented\n")]);
      },
    ],
    [
      "one joined write",
      (a) => {
        const rows = a[3].filter((r) => r.fd === 2);
        rows[0]!.data = Buffer.concat(rows.map((r) => r.data));
        a[3] = a[3].filter((r) => r !== rows[1]);
      },
    ],
    [
      "wrong EOF",
      (a) => {
        a[4][0]!.fd = 7;
      },
    ],
    ...(
      ["unknownWrites", "failedWrites", "zeroCapacityReads", "unfinishedOperations"] as const
    ).map((field): [string, (args: Args) => void] => [
      `nonempty ${field}`,
      (args) => {
        Object.defineProperty(args[5], field, { value: [{}] });
      },
    ]),
    [
      "no merged metadata with plausible times",
      (a) => {
        for (const r of [...a[3], ...a[4]]) {
          delete r.mergedEntry;
          if (r.completion) delete r.completion.merged;
        }
        delete a[5].exitGroups[0]!.mergedEntry;
      },
    ],
    [
      "forged entry",
      (a) => {
        const r = a[3].find((r) => r.fd === 2)!;
        r.mergedEntry = { ...r.mergedEntry!, line: 1 };
      },
    ],
    [
      "forged completion",
      (a) => {
        const r = a[3].find((r) => r.fd === 2)!;
        r.completion!.merged = { ...r.completion!.merged!, completionLine: 1 };
      },
    ],
    [
      "borrowed genuine earlier completion",
      (a) => {
        const lf = a[3].find((row) => row.fd === 2)!;
        const donor = a[3].find(
          (row) =>
            row.fd !== 2 &&
            row.completion?.merged &&
            row.completion.merged.completionLine < lf.mergedEntry!.line,
        )!;
        assert(donor?.completion?.merged);
        lf.completion!.merged = donor.completion.merged;
      },
    ],
    [
      "borrowed genuine explicit completion",
      (a) => {
        const lf = a[3].find((row) => row.fd === 2)!;
        const donor = a[3].find(
          (row) =>
            row.fd !== 2 &&
            row.completion?.returnedBy?.basis === "explicit-resume" &&
            row.completion.merged &&
            row.completion.merged.completionLine < lf.mergedEntry!.line,
        )!;
        assert(donor?.completion?.merged);
        lf.completion!.merged = donor.completion.merged;
      },
    ],
    [
      "borrowed whole genuine header endpoint",
      (a) => {
        const lf = a[3].find((row) => row.fd === 2)!;
        const donor = a[3].find(
          (row) =>
            row.fd === 1 &&
            row.tid === lf.tid &&
            row.completion?.returnedBy?.basis === "explicit-resume" &&
            row.completion.merged &&
            row.completion.merged.completionLine < lf.mergedEntry!.line,
        )!;
        assert(donor);
        Object.assign(lf, {
          tid: donor.tid,
          at: donor.at,
          line: donor.line,
          startedLine: donor.startedLine,
          mergedEntry: donor.mergedEntry,
          completion: donor.completion,
        });
      },
    ],
    [
      "foreign capture",
      (a) => {
        const r = a[3].find((r) => r.fd === 2)!;
        r.mergedEntry = { ...r.mergedEntry!, captureSha256: "0".repeat(64) };
      },
    ],
    [
      "no group provenance",
      (a) => {
        delete a[5].exitGroups[0]!.mergedEntry;
      },
    ],
  ];
  for (const [name, mutate] of mutants) {
    const args = fixture();
    mutate(args);
    assert.throws(() => observeCompletedNewlineRootWarning(...args), assert.AssertionError, name);
  }
});
