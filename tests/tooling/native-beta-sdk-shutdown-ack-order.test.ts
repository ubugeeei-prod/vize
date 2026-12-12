import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { deserialize, serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import { requireSingleTerminalStderrRole } from "./support/native-beta-dto/native-io.ts";
import {
  observeMeasuredSdkRootWarning,
  observeRegisteredUnavailableRootWarning,
  observeRegisteredUnavailableSdkRootWarning,
} from "./support/native-beta-dto/historical-registered-unavailable-root-warning.ts";
import { observeRootWatchWarning } from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observeMeasuredSdkRootWarning>;
const raw = gunzipSync(
  fs.readFileSync(
    new URL(
      "../_fixtures/tooling/native-sdk-shutdown-ack-order/48996545407-before-7.0.2-owner-20261.json.gz",
      import.meta.url,
    ),
  ),
);
assert.equal(raw.length, 10_752_855);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "c6ba16e759b19cb3bccd81f3c64276bc153ec6015e81bc6011c71c01e9ae9e49",
);
const parsed: unknown = JSON.parse(raw.toString("utf8"), (_key, value: unknown) => {
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Reflect.get(value, "type") === "Buffer"
  ) {
    const bytes: unknown = Reflect.get(value, "data");
    assert(Array.isArray(bytes));
    assert(
      bytes.every(
        (byte: unknown) =>
          typeof byte === "number" && Number.isInteger(byte) && byte >= 0 && byte <= 255,
      ),
    );
    return Buffer.from(bytes);
  }
  return value;
});
assert(parsed && typeof parsed === "object" && !Array.isArray(parsed));
const template = serialize(Reflect.get(parsed, "args"));
function fixture(): Args {
  const value: unknown = deserialize(template);
  function tuple(input: unknown): asserts input is Args {
    assert(Array.isArray(input) && input.length === 7);
  }
  tuple(value);
  function bind(row: unknown): void {
    if (!row || typeof row !== "object" || Buffer.isBuffer(row)) return;
    if (Array.isArray(row)) {
      row.forEach(bind);
      return;
    }
    if (typeof Reflect.get(row, "captureSha256") === "string") {
      Object.freeze(row);
      if (typeof Reflect.get(row, "line") === "number") registerMergedPoint(row);
      if (typeof Reflect.get(row, "completionLine") === "number") registerMergedCompletion(row);
    }
    Object.values(row).forEach(bind);
  }
  bind(value);
  for (const row of [...value[3], ...value[4]])
    if (row.completion?.returnedBy?.basis === "explicit-resume") registerExplicitIoSpan(row);
  return value;
}

void test("the actual implicit ACK completion remains measured within the explicit EOF read", () => {
  const args = fixture(),
    before = serialize(args);
  const result = observeMeasuredSdkRootWarning(...args);
  assert.equal(result.kind, "registered-unavailable-sdk-measured-ack");
  assert.ok(result.shutdownAckOrder);
  assert.equal(result.shutdownAckOrder.ackCompletionPosition, "during-eof-read");
  assert.deepEqual(result.shutdownAckOrder.exactAckReturnTimes, [null]);
  assert.equal(result.completedStderr.bytes, 0);
  assert.equal(result.completedStderr.hex, "");
  assert.equal(result.unknownAttempts[0]!.sourceRow.requestedBytes, 32);
  assert.equal(result.unknownAttempts[0]!.returnedBytes, null);
  assert.equal(result.unknownAttempts[0]!.deliveredBytes, null);
  for (const key of [
    "nativeQualification",
    "candidateFunctionalPass",
    "lifecyclePass",
    "registrationPass",
    "stderrOutputComplete",
    "rawIOComplete",
  ] as const)
    assert.equal(result[key], false);
  assert.deepEqual(serialize(args), before);
  assert.deepEqual(observeRegisteredUnavailableRootWarning(...fixture()), result);
  assert.deepEqual(observeRootWatchWarning(...fixture()), result);
  assert.throws(
    () => observeRegisteredUnavailableSdkRootWarning(...fixture()),
    /original parser endpoint identity required/,
  );
});

void test("the measured ACK remains a baseline refusal in the real role disposition", () => {
  const args = fixture(),
    observation = observeMeasuredSdkRootWarning(...args);
  assert.ok(observation.postShutdownSdkObservation);
  requireSingleTerminalStderrRole([observation.nativeOwner], [args[5]]);
  const disposition = buildRoleDisposition({
    source: args[2].source,
    role: "before",
    sdk: "7.0.2",
    baseline: false,
    stableRegistrationBaseline: true,
    registrationRefusals: 1,
    nativeOwners: 7,
    watcher: [observation.postShutdownSdkObservation],
    split: [],
    terminal: [],
    rootWarnings: [{ observation }],
  });
  for (const key of [
    "nativeQualification",
    "dtoFunctionalPass",
    "lifecyclePass",
    "registrationPass",
    "stderrOutputComplete",
    "rawIOComplete",
  ] as const)
    assert.equal(disposition[key], false);
});

void test("measured SDK order rejects changed identity, frames, endpoints, unknown result and owner", () => {
  const ack = (args: Args) =>
    args[3].find(
      (row) =>
        row.op === "write" &&
        row.fd === 1 &&
        Buffer.from(row.data).includes(Buffer.from('"id":4,"result":null')),
    )!;
  const eofCompletion = (args: Args) => {
    const completion = args[4][0]!.completion;
    assert.ok(completion);
    return completion;
  };
  const mutations: Array<(args: Args) => void> = [
    (args) => {
      args[2].role = "after";
    },
    (args) => {
      args[2].source = "0".repeat(40);
    },
    (args) => {
      args[2].sdkVersion = "7.1.0-beta";
    },
    (args) => {
      args[2].sdkSha256 = "0".repeat(64);
    },
    (args) => {
      args[2].projectRoots = [];
    },
    (args) => {
      args[1] = args[1].slice(0, -1);
    },
    (args) => {
      args[1] = [...args[1].slice(0, -2), args[1].at(-1)];
    },
    (args) => {
      args[6].precedingNonProtocolBytes = 0;
    },
    (args) => {
      args[6].client = [];
    },
    (args) => {
      ack(args).completion = eofCompletion(args);
    },
    (args) => {
      ack(args).data = Buffer.from("changed frame");
    },
    (args) => {
      args[4] = [];
    },
    (args) => {
      args[4][0]!.completion!.returnedAt = "0.000001";
    },
    (args) => {
      args[5].unknownWrites[0]!.rawResult = "32";
    },
    (args) => {
      Reflect.set(args[5].unknownWrites[0]!, "returnedBytes", 32);
    },
    (args) => {
      args[5].unknownWrites[0]!.data = Buffer.from("changed warning");
    },
    (args) => {
      args[5].unknownWrites[0]!.fd = 1;
    },
    (args) => {
      args[5].unknownWrites[0]!.completion = eofCompletion(args);
    },
    (args) => {
      const entry = ack(args).mergedEntry;
      assert.ok(entry);
      args[5].unknownWrites[0]!.mergedEntry = entry;
    },
    (args) => {
      args[5].unknownWrites[0]!.at = "9999999999.000000";
    },
    (args) => {
      args[5].threadExits.pop();
    },
    (args) => {
      args[5].exitGroups[0]!.code = 1;
    },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const args = fixture();
    mutate(args);
    assert.throws(() => observeMeasuredSdkRootWarning(...args), `mutation ${index}`);
    assert.throws(() => observeRootWatchWarning(...args), `dispatch mutation ${index}`);
  }
});
