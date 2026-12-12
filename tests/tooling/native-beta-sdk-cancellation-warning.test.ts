import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { deserialize, serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import { requireSingleTerminalStderrRole } from "./support/native-beta-dto/native-io.ts";
import {
  matchesSdkCancellationWarning,
  observeSdkCancellationWarning,
} from "./support/native-beta-dto/historical-sdk-cancellation-warning.ts";
import {
  observeRootWatchWarning,
  observePreviousRootWatchWarning,
} from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observeSdkCancellationWarning>;
const raw = gunzipSync(
  fs.readFileSync(
    new URL(
      "../_fixtures/tooling/native-sdk-cancellation-warning/48992221636-before-7.0.2-owner-20134.json.gz",
      import.meta.url,
    ),
  ),
);
assert.equal(raw.length, 10_752_578);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "fe8961f6689a46581c4884e17cc3f2cec6c19a8023dce5f06825e197298b75a8",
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

void test("the whole SDK refusal and post-exit unknown write remain separate observed facts", () => {
  const args = fixture(),
    before = serialize(args);
  assert.equal(matchesSdkCancellationWarning(...args), true);
  const result = observeSdkCancellationWarning(...args);
  assert.equal(result.kind, "unanswered-sdk-cancellation-attempt");
  assert.equal(result.observedRootRegistrationAcknowledged, true);
  assert.equal(result.observedSdkRegistrationAcknowledged, false);
  assert.equal(result.attemptedCancellation.rawResult, "?");
  assert.equal(result.attemptedCancellation.returnedBytes, null);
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
  assert.deepEqual(observeRootWatchWarning(...fixture()), result);
  assert.throws(() => observePreviousRootWatchWarning(...fixture()));
});

void test("the combined baseline refusal remains incomplete in the actual role disposition", () => {
  const args = fixture(),
    observation = observeSdkCancellationWarning(...args);
  requireSingleTerminalStderrRole([observation.nativeOwner], [args[5]]);
  const disposition = buildRoleDisposition({
    source: args[2].source,
    role: "before",
    sdk: "7.0.2",
    baseline: false,
    stableRegistrationBaseline: true,
    registrationRefusals: 1,
    nativeOwners: 7,
    watcher: [observation.unansweredSdkRegistration],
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

void test("SDK cancellation refuses changed source, transcript, completion, order and owner closure", () => {
  const mutations: Array<(args: Args) => void> = [
    (args) => {
      args[2].role = "after";
    },
    (args) => {
      args[2].source = "0".repeat(40);
    },
    (args) => {
      args[2].sdkSha256 = "0".repeat(64);
    },
    (args) => {
      args[2].sdkVersion = "7.1.0-beta";
    },
    (args) => {
      args[2].projectRoots = [];
    },
    (args) => {
      args[1] = args[1].slice(0, -1);
    },
    (args) => {
      const body = JSON.stringify(args[1].at(-2));
      args[1] = [...args[1].slice(0, -2), args[1].at(-1)];
      const frame = Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
      const blank = args[3]
        .filter((row) => row.op === "write" && row.fd === 1 && Buffer.from(row.data).equals(frame))
        .at(-1);
      args[3] = args[3].filter((row) => row !== blank);
    },
    (args) => {
      args[6].precedingNonProtocolBytes = 0;
    },
    (args) => {
      args[6].client = [];
    },
    (args) => {
      args[3].find((row) => row.op === "write" && row.fd === 2)!.data = Buffer.from(
        "\n1 paths ineligible for watching\n",
      );
    },
    (args) => {
      args[5].unknownWrites[0]!.rawResult = "127";
    },
    (args) => {
      Reflect.set(args[5].unknownWrites[0]!, "returnedBytes", 127);
    },
    (args) => {
      args[5].unknownWrites[0]!.data = Buffer.from("changed");
    },
    (args) => {
      args[5].unknownWrites[0]!.fd = 1;
    },
    (args) => {
      delete args[5].unknownWrites[0]!.mergedEntry;
    },
    (args) => {
      args[5].unknownWrites[0]!.at = "1.000000";
    },
    (args) => {
      args[4] = [];
    },
    (args) => {
      args[4][0]!.completion!.returnedAt = "1.000000";
    },
    (args) => {
      args[5].threadExits.pop();
    },
    (args) => {
      args[5].exitGroups[0]!.code = 1;
    },
    (args) => {
      args[5].unfinishedOperations[0]!.raw = "changed";
    },
    (args) => {
      args[5].unknownWrites.push(args[5].unknownWrites[0]!);
    },
  ];
  for (const [index, mutate] of mutations.entries()) {
    const args = fixture();
    mutate(args);
    assert.throws(() => observeSdkCancellationWarning(...args), `mutation ${index}`);
    assert.throws(() => observeRootWatchWarning(...args), `dispatch mutation ${index}`);
  }
});
