import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { deserialize, serialize } from "node:v8";
import { observeCompletedRootWarning } from "./support/native-beta-dto/historical-completed-root-warning.ts";
import { matchesCompletedStdoutSeparatorRootWarning } from "./support/native-beta-dto/historical-stdout-separator-root-warning.ts";
import {
  observeRootWatchWarning,
  observePreviousRootWatchWarning,
} from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observeCompletedRootWarning>;
const path = new URL(
  "../_fixtures/tooling/native-completed-root-warning/47066414653-before-7.0.2.json.gz",
  import.meta.url,
);
const raw = gunzipSync(fs.readFileSync(path));
assert.equal(raw.length, 10_844_429);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "0c80592d51b87a28e349235a6cc83f6e5920131d6f34fad6941b04801f68f4d1",
);
function object(value: unknown): Record<string, unknown> {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return Object.fromEntries(Object.entries(value));
}
function bindFixtureRows(value: unknown): void {
  if (value === null || typeof value !== "object" || Buffer.isBuffer(value)) return;
  if (Array.isArray(value)) {
    for (const child of value) bindFixtureRows(child);
    return;
  }
  const row = object(value);
  // Fixture capability binding follows authentication of every saved byte.
  // The separate original-capture replay uses readNativeTrace itself.
  if (typeof row.captureSha256 === "string" && typeof row.line === "number")
    registerMergedPoint(value);
  if (typeof row.captureSha256 === "string" && typeof row.completionLine === "number")
    registerMergedCompletion(value);
  for (const child of Object.values(row)) bindFixtureRows(child);
}
const template = serialize(
  JSON.parse(raw.toString("utf8"), (_key, value: unknown) => {
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const row = object(value);
      if (row.type === "Buffer") {
        assert(Array.isArray(row.data));
        assert(row.data.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255));
        return Buffer.from(row.data);
      }
    }
    return value;
  }),
);
function fixture(): Args {
  const parsed: unknown = deserialize(template);
  const row = object(parsed);
  assert(Array.isArray(row.args) && row.args.length === 7);
  const args = row.args as Args;
  bindFixtureRows(args);
  return args;
}

void test("the complete original capture remains a before-only unacknowledged-root refusal", () => {
  const args = fixture();
  const result = observeCompletedRootWarning(...args);
  assert.deepEqual(observeRootWatchWarning(...args), result);
  assert.equal(result.kind, "completed-root-warning-without-received-ack");
  assert.equal(result.nativeOwner, 20188);
  assert.equal(result.observedRootRegistrationAcknowledged, false);
  assert.equal(result.stderrOutputComplete, true);
  assert.equal(result.rawIOComplete, false);
  assert.equal(result.shutdownAndRootWatchDuringEof, true);
  assert.deepEqual(result.completedStderr, {
    bytes: 32,
    sha256: "183701f01acaf73a469fc46325d61c9ee90539c3fa44a8ede8251bdb73ece072",
    hex: Buffer.from("1 paths ineligible for watching\n").toString("hex"),
  });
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
    registrationRefusals: 1,
    nativeOwners: 7,
    watcher: [],
    split: [],
    terminal: [],
    rootWarnings: [{ observation: result }],
  });
  assert.equal(disposition.roleKind, "baseline-observation-root-watch-warning");
  assert.equal(disposition.observedRootRegistrationAcknowledged, false);
  assert.equal(disposition.rawIOComplete, false);
  for (const key of [
    "nativeQualification",
    "dtoFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(disposition[key], false);
});

const warning = (args: Args) => {
  const rows = args[3].filter((row) => row.op === "write" && row.fd === 2);
  assert.equal(rows.length, 1);
  return rows[0]!;
};
const mutations: Array<[string, (args: Args) => void]> = [
  [
    "after role",
    (a) => {
      a[2] = { ...a[2], role: "after" };
    },
  ],
  [
    "foreign source",
    (a) => {
      a[2] = { ...a[2], source: "0".repeat(40) };
    },
  ],
  [
    "beta SDK",
    (a) => {
      a[2] = { ...a[2], sdkVersion: "7.1.0-beta" };
    },
  ],
  [
    "foreign SDK image",
    (a) => {
      a[2] = { ...a[2], sdkSha256: "0".repeat(64) };
    },
  ],
  [
    "foreign project",
    (a) => {
      a[2] = { ...a[2], projectRoots: [] };
    },
  ],
  [
    "missing exit",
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
    "failed write",
    (a) => {
      a[5].failedWrites.push({} as Args[5]["failedWrites"][number]);
    },
  ],
  [
    "unknown write",
    (a) => {
      a[5].unknownWrites.push({} as Args[5]["unknownWrites"][number]);
    },
  ],
  [
    "zero-capacity read",
    (a) => {
      a[5].zeroCapacityReads.push({} as Args[5]["zeroCapacityReads"][number]);
    },
  ],
  [
    "foreign warning actor",
    (a) => {
      warning(a).tid = 999999;
    },
  ],
  [
    "warning payload",
    (a) => {
      warning(a).data = Buffer.from("another warning\n");
    },
  ],
  [
    "missing warning completion",
    (a) => {
      warning(a).completion = undefined;
    },
  ],
  [
    "unobserved warning completion",
    (a) => {
      warning(a).completion!.returnedAt = null;
    },
  ],
  [
    "warning completes before exit request",
    (a) => {
      warning(a).completion!.returnedAt = a[5].exitGroups[0]!.at;
      warning(a).completion!.returnedBy!.at = warning(a).completion!.returnedAt!;
    },
  ],
  [
    "false merged warning order",
    (a) => {
      Object.defineProperty(warning(a).completion!.merged!, "completionLine", {
        value: a[5].exitGroups[0]!.mergedEntry!.line,
      });
    },
  ],
  [
    "missing EOF",
    (a) => {
      a[4] = [];
    },
  ],
  [
    "unobserved EOF return",
    (a) => {
      a[4][0]!.completion!.returnedAt = null;
    },
  ],
  [
    "inconsistent EOF return",
    (a) => {
      a[4][0]!.completion!.returnedBy!.at = "1796286439.282000";
    },
  ],
  [
    "foreign API prefix",
    (a) => {
      a[6] = { ...a[6], precedingNonProtocolBytes: 0 };
    },
  ],
  [
    "missing API packet",
    (a) => {
      a[6] = { ...a[6], server: a[6].server.slice(1) };
    },
  ],
  [
    "missing native packet",
    (a) => {
      a[1] = a[1].slice(1);
    },
  ],
];
for (const [name, mutate] of mutations)
  void test(`the new historical refusal rejects ${name}`, () => {
    const args = fixture();
    mutate(args);
    assert.throws(() => observeCompletedRootWarning(...args));
  });

void test("the acknowledged stdout matcher cannot shadow the existing unacknowledged route", () => {
  const args = fixture();
  const reply = object(args[1].find((packet) => object(packet).id === 3));
  const config = object(reply.result).configFilePath;
  assert.equal(typeof config, "string");
  const root = String(config).slice(0, -"/tsconfig.json".length);
  const request = Buffer.from(JSON.stringify(args[1].at(-1)));
  const writes = args[3].filter(
    (row) => row.op === "write" && row.fd === 1 && Buffer.from(row.data).includes(request),
  );
  assert.equal(writes.length, 1);
  const logs = [
    `Added new watch: root files for ${String(config)} watcher 6.0`,
    `\t${root}/**/*`,
    "",
  ].map((message) => ({
    jsonrpc: "2.0",
    method: "window/logMessage",
    params: { type: 3, message },
  }));
  // Synthetic dispatch control: append complete framed logs to the copied
  // root request write. This is not stored or admitted as a real capture.
  args[1] = [...args[1], ...logs];
  writes[0]!.data = Buffer.concat([
    Buffer.from(writes[0]!.data),
    ...logs.map((packet) => {
      const body = Buffer.from(JSON.stringify(packet));
      return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]);
    }),
  ]);
  assert.equal(
    matchesCompletedStdoutSeparatorRootWarning(
      Buffer.from("1 paths ineligible for watching\n"),
      args[1],
    ),
    true,
  );
  const previous = observePreviousRootWatchWarning(...args);
  assert.equal(previous.kind, "completed-root-warning-without-received-ack");
  assert.deepEqual(observeRootWatchWarning(...args), previous);
});
