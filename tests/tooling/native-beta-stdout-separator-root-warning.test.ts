import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { deserialize, serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import { timedPackets } from "./support/native-beta-dto/stable-watcher-timing.ts";
import {
  matchesCompletedStdoutSeparatorRootWarning,
  observeCompletedStdoutSeparatorRootWarning,
} from "./support/native-beta-dto/historical-stdout-separator-root-warning.ts";
import {
  observeRootWatchWarning,
  observePreviousRootWatchWarning,
} from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observeCompletedStdoutSeparatorRootWarning>;
const raw = gunzipSync(
  fs.readFileSync(
    new URL(
      "../_fixtures/tooling/native-stdout-separator-root-warning/48985186321-before-7.0.2-owner-20134.json.gz",
      import.meta.url,
    ),
  ),
);
assert.equal(raw.length, 10_748_557);
assert.equal(
  createHash("sha256").update(raw).digest("hex"),
  "b957a7369138a9ad818e7acace12eab71389ba33e793442d6e8c04455bc1fafb",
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

void test("the exact stdout-separator observation preserves whole input and grants no qualification", () => {
  const args = fixture(),
    before = serialize(args);
  const result = observeCompletedStdoutSeparatorRootWarning(...args);
  assert.equal(result.kind, "completed-stdout-separator-root-warning");
  for (const key of [
    "nativeQualification",
    "candidateFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(result[key], false);
  assert.equal(result.stderrOutputComplete, true);
  assert.equal(result.rawIOComplete, true);
  assert.equal(
    result.completedStderr.hex,
    Buffer.from("1 paths ineligible for watching\n").toString("hex"),
  );
  assert.deepEqual(serialize(args), before);
  assert.deepEqual(observeRootWatchWarning(...fixture()), result);
  assert.throws(
    () => observePreviousRootWatchWarning(...fixture()),
    "the previous observer's finite contract is unchanged",
  );
});

void test("the matcher requires the exact three stdout packets and bare stderr bytes", () => {
  const args = fixture();
  const bytes = Buffer.from("1 paths ineligible for watching\n");
  assert.equal(matchesCompletedStdoutSeparatorRootWarning(bytes, args[1]), true);
  for (const changed of [
    Buffer.concat([Buffer.from("\n"), bytes]),
    Buffer.concat([bytes, Buffer.from("other\n")]),
  ])
    assert.equal(matchesCompletedStdoutSeparatorRootWarning(changed, args[1]), false);
  for (const packets of [args[1].slice(0, -1), [...args[1], args[1].at(-1)], [args[1].at(-1)]])
    assert.equal(matchesCompletedStdoutSeparatorRootWarning(bytes, packets), false);
});

void test("foreign identities, changed bytes, incomplete channels and lost raw order remain refused", () => {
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
      args[1] = args[1].slice(0, -1);
    },
    (args) => {
      args[1] = [...args[1], args[1].at(-1)];
    },
    (args) => {
      args[3].find((row) => row.op === "write" && row.fd === 2)!.data = Buffer.from(
        "\n1 paths ineligible for watching\n",
      );
    },
    (args) => {
      args[3].find((row) => row.op === "write" && row.fd === 2)!.completion!.returnedAt = "0";
    },
    (args) => {
      args[4] = [];
    },
    (args) => {
      args[5].threadExits.pop();
    },
    (args) => {
      args[5].exitGroups[0]!.code = 1;
    },
    (args) => {
      args[6].precedingNonProtocolBytes = 0;
    },
  ];
  for (const mutate of mutations) {
    const args = fixture();
    mutate(args);
    assert.throws(() => observeCompletedStdoutSeparatorRootWarning(...args));
    assert.throws(() => observeRootWatchWarning(...args));
  }
});

void test("the captured stdout separator must complete before the warning", () => {
  const args = fixture();
  const packet = timedPackets(args[3], "write", 1).at(-1)!;
  assert.deepEqual(packet.packet, args[1].at(-1));
  const part = packet.parts.at(-1)!;
  const separator = args[3].filter(
    (row) => row.op === "write" && row.fd === 1 && row.tid === part.tid && row.line === part.line,
  );
  assert.equal(separator.length, 1);
  const warning = args[3].find((row) => row.op === "write" && row.fd === 2)!;
  assert.ok(warning.completion);
  // Delay the separator's own completion to the warning's captured endpoint as a negative
  // control; this altered tuple is never emitted as an executable receipt.
  const own = separator[0]!.mergedEntry,
    later = warning.completion.merged;
  assert.ok(own && later);
  const delayed = Object.freeze({
    captureSha256: own.captureSha256,
    entryLine: own.line,
    completionLine: later.completionLine,
  });
  registerMergedCompletion(delayed);
  separator[0]!.completion = { returnedAt: null, returnedBy: null, merged: delayed };
  assert.throws(
    () => observeRootWatchWarning(...args),
    /observed completion must precede later observed entry/,
  );
});
