import assert from "node:assert/strict";
import { test } from "node:test";
import { unavailableSdkArgs } from "./support/native-beta-unavailable-sdk-warning-fixture.ts";
import {
  observeRegisteredUnavailableRootWarning,
  observeRegisteredUnavailableSdkRootWarning,
} from "./support/native-beta-dto/historical-registered-unavailable-root-warning.ts";
import {
  historicalSdkWarningTranscript,
  historicalWarningTranscript,
} from "./support/native-beta-dto/historical-inflight-transcript.ts";
import { observeRootWatchWarning } from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import { at, type Packet } from "./support/native-beta-root-warning-fixture.ts";

type Args = ReturnType<typeof unavailableSdkArgs>;
const object = (value: unknown) => value as Packet;
const sdk = (args: Args) => object(args[1][26]);
const registration = (args: Args) =>
  object((object(sdk(args).params).registrations as unknown[])[0]);
const watcher = (args: Args) =>
  object((object(registration(args).registerOptions).watchers as unknown[])[0]);

test("complete actual SDK RPC packets remain a separate zero-stderr historical negative", () => {
  const args = unavailableSdkArgs();
  assert.throws(() => historicalWarningTranscript(args[0], args[1], args[2], args[6], "required"));
  assert.throws(() =>
    Reflect.apply(historicalWarningTranscript, null, [
      args[0],
      args[1],
      args[2],
      args[6],
      "required",
      true,
    ]),
  );
  const transcript = historicalSdkWarningTranscript(args[0], args[1], args[2], args[6], "required");
  assert.equal(transcript.serverValue, args[1]);
  assert.equal(transcript.clientValue, args[0]);
  assert.equal(transcript.serverValue.length, 27);
  assert.equal(
    transcript.serverValue.filter((row) => "id" in object(row) && "method" in object(row)).length,
    3,
  );
  assert.equal(transcript.postShutdownSdkObservation!.requestIndex, 26);
  assert.equal(transcript.postShutdownSdkObservation!.shutdownAckIndex, 21);
  const result = observeRegisteredUnavailableSdkRootWarning(...args);
  assert.deepEqual(result, observeRootWatchWarning(...args));
  assert.deepEqual(result, observeRegisteredUnavailableRootWarning(...args));
  assert.deepEqual(result, observeRegisteredUnavailableSdkRootWarning(...args));
  assert.equal(result.kind, "registered-unavailable-sdk-root-warning");
  assert.equal(result.completedStderr.bytes, 0);
  assert.equal(result.completedStderr.hex, "");
  assert.deepEqual(result.completedStderrWrites, []);
  assert.equal(result.clientPackets, args[0]);
  assert.equal(result.serverPackets, args[1]);
  assert.equal(result.unknownAttempts[0]!.sourceRow, args[5].unknownWrites[0]);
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
  const disposition = buildRoleDisposition({
    source: args[2].source,
    role: args[2].role,
    sdk: args[2].sdkVersion,
    baseline: false,
    stableRegistrationBaseline: true,
    registrationRefusals: 1,
    nativeOwners: 1,
    watcher: [transcript.postShutdownSdkObservation!],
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

test("SDK-only opt-in rejects role, source, image, project, payload, order and pair mutants", () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "after",
      (a) => {
        a[2].role = "after";
      },
    ],
    [
      "beta",
      (a) => {
        a[2].sdkVersion = "7.1.0-beta";
      },
    ],
    [
      "source",
      (a) => {
        a[2].source = "0".repeat(40);
      },
    ],
    [
      "image",
      (a) => {
        a[2].sdkSha256 = "0".repeat(64);
      },
    ],
    [
      "SDK path",
      (a) => {
        a[2].sdkExecutable = "/foreign/node_modules/@typescript/typescript-linux-x64/lib/tsc";
      },
    ],
    [
      "project",
      (a) => {
        a[2].projectRoots = ["/tmp/foreign"];
      },
    ],
    [
      "kind",
      (a) => {
        watcher(a).kind = 1;
      },
    ],
    [
      "glob",
      (a) => {
        watcher(a).globPattern = "/tmp/**/*";
      },
    ],
    [
      "registration",
      (a) => {
        registration(a).id = "unknown watcher";
      },
    ],
    [
      "payload field",
      (a) => {
        registration(a).unknown = true;
      },
    ],
    [
      "before shutdown",
      (a) => {
        a[1] = [a[1].at(-1)!, ...a[1].slice(0, -1)];
      },
    ],
    [
      "duplicate request",
      (a) => {
        a[1] = [...a[1], sdk(a)];
      },
    ],
    [
      "other unmatched request",
      (a) => {
        a[1] = [...a[1], { jsonrpc: "2.0", id: "ts99", method: "unknown" }];
      },
    ],
    [
      "unanswered root",
      (a) => {
        a[0] = a[0].filter((row) => object(row).id !== "ts2");
      },
    ],
    [
      "missing SDK",
      (a) => {
        a[1] = a[1].slice(0, -1);
      },
    ],
    [
      "answered SDK",
      (a) => {
        a[0] = [...a[0], { jsonrpc: "2.0", id: "ts3", result: null }];
      },
    ],
    [
      "unanswered API",
      (a) => {
        a[6].server = [];
      },
    ],
    [
      "unknown API bytes",
      (a) => {
        a[6].precedingNonProtocolBytes = 6;
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = unavailableSdkArgs();
    mutate(args);
    assert.throws(
      () => observeRegisteredUnavailableSdkRootWarning(...args),
      assert.AssertionError,
      name,
    );
    assert.throws(() => observeRootWatchWarning(...args), assert.AssertionError, name);
  }
});

test("no completed stderr or unknown-write mutation can become this zero-credit observation", () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "missing warning",
      (a) => {
        a[5].unknownWrites = [];
      },
    ],
    [
      "multiple warnings",
      (a) => {
        a[5].unknownWrites.push({ ...a[5].unknownWrites[0]! });
      },
    ],
    [
      "warning body",
      (a) => {
        a[5].unknownWrites[0]!.data = Buffer.from("other");
      },
    ],
    [
      "warning size",
      (a) => {
        a[5].unknownWrites[0]!.requestedBytes = 31;
      },
    ],
    [
      "completed warning",
      (a) => {
        a[5].unknownWrites[0]!.rawResult = "32";
      },
    ],
    [
      "wrong fd",
      (a) => {
        a[5].unknownWrites[0]!.fd = 1;
      },
    ],
    [
      "foreign owner",
      (a) => {
        a[5].unknownWrites[0]!.tid = 999;
      },
    ],
    [
      "late warning",
      (a) => {
        a[5].unknownWrites[0]!.at = at(61);
      },
    ],
    [
      "warning before EOF entry",
      (a) => {
        a[5].unknownWrites[0]!.at = at(1);
      },
    ],
    [
      "warning at EOF entry",
      (a) => {
        a[5].unknownWrites[0]!.at = at(40);
      },
    ],
    [
      "invented newline",
      (a) => {
        a[3] = [...a[3], { ...a[3][0]!, op: "write", fd: 2, data: Buffer.from("\n") }];
      },
    ],
    [
      "empty completed write",
      (a) => {
        a[3] = [...a[3], { ...a[3][0]!, op: "write", fd: 2, data: Buffer.alloc(0) }];
      },
    ],
    [
      "missing owner exit",
      (a) => {
        a[5].threadExits.pop();
      },
    ],
    [
      "failed write",
      (a) => {
        a[5].failedWrites.push({} as never);
      },
    ],
    [
      "invented EOF return",
      (a) => {
        a[4][0]!.completion!.returnedAt = at(41);
      },
    ],
    [
      "missing explicit EOF return",
      (a) => {
        a[4][0]!.completion!.returnedAt = null;
      },
    ],
    [
      "inferred EOF return",
      (a) => {
        a[4][0]!.completion!.returnedBy!.basis = "next-same-thread-event";
      },
    ],
    [
      "foreign EOF return line",
      (a) => {
        a[4][0]!.completion!.returnedBy!.line += 1;
      },
    ],
    [
      "warning before explicit EOF return",
      (a) => {
        a[5].unknownWrites[0]!.at = at(43);
      },
    ],
    [
      "missing raw packet",
      (a) => {
        a[1] = a[1].filter((_, index) => index !== 24);
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = unavailableSdkArgs();
    mutate(args);
    assert.throws(
      () => observeRegisteredUnavailableSdkRootWarning(...args),
      assert.AssertionError,
      name,
    );
  }
});
