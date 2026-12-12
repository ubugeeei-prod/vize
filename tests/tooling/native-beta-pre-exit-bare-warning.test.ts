import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { test } from "node:test";
import { deserialize, serialize } from "node:v8";
import { gunzipSync } from "node:zlib";
import {
  matchesPreExitBareWarning,
  observePreExitBareWarning,
} from "./support/native-beta-dto/historical-pre-exit-bare-warning.ts";
import {
  observeHistoricalTerminalStderr,
  observePreviousHistoricalTerminalStderr,
} from "./support/native-beta-dto/terminal-stderr-unavailable.ts";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";
import {
  registerMergedPoint,
  registerMergedCompletion,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";

type Args = Parameters<typeof observePreExitBareWarning>;
const authorities = [
  {
    file: "48985186321-attempt2-owner-20199.json.gz",
    bytes: 10_751_130,
    sha: "85e472d2b5d3d420fd74d79f904db5006e444f363d9703f6b00022842cf2004f",
    outcome: "? <unavailable>",
  },
  {
    file: "48985186321-attempt3-owner-20226.json.gz",
    bytes: 10_749_826,
    sha: "7d6e1a2e763b7f5dca129c4647e96d8cdf269ee92ebecb0c4c9ac1e2e0212eda",
    outcome: "?",
  },
] as const;
const templates = authorities.map((authority) => {
  const raw = gunzipSync(
    fs.readFileSync(
      new URL(
        `../_fixtures/tooling/native-pre-exit-bare-warning/${authority.file}`,
        import.meta.url,
      ),
    ),
  );
  assert.equal(raw.length, authority.bytes);
  assert.equal(createHash("sha256").update(raw).digest("hex"), authority.sha);
  const value: unknown = JSON.parse(raw.toString("utf8"), (_key, field: unknown) => {
    if (
      field &&
      typeof field === "object" &&
      !Array.isArray(field) &&
      Reflect.get(field, "type") === "Buffer"
    ) {
      const bytes: unknown = Reflect.get(field, "data");
      assert(Array.isArray(bytes));
      assert(
        bytes.every(
          (byte: unknown) =>
            typeof byte === "number" && Number.isInteger(byte) && byte >= 0 && byte <= 255,
        ),
      );
      return Buffer.from(bytes);
    }
    return field;
  });
  assert(value && typeof value === "object" && !Array.isArray(value));
  const args: unknown = Reflect.get(value, "args");
  assert(Array.isArray(args) && args.length === 7);
  return serialize(args.slice(0, 6));
});
function fixture(index: number): Args {
  const value: unknown = deserialize(templates[index]!);
  function tuple(input: unknown): asserts input is Args {
    assert(Array.isArray(input) && input.length === 6);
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

void test("both authenticated pre-exit attempts retain unknown completion and no qualification", () => {
  for (const [index, authority] of authorities.entries()) {
    const args = fixture(index),
      before = serialize(args);
    assert.equal(matchesPreExitBareWarning(...args), true);
    const observed = observePreExitBareWarning(...args);
    assert.equal(observed.attemptedCancellation.rawResult, authority.outcome);
    assert.equal(observed.attemptedCancellation.returnedBytes, null);
    assert.deepEqual(serialize(args), before);
    assert.deepEqual(observeHistoricalTerminalStderr(...fixture(index)), observed);
    for (const key of [
      "nativeQualification",
      "candidateFunctionalPass",
      "lifecyclePass",
      "registrationPass",
      "stderrOutputComplete",
      "rawIOComplete",
    ] as const)
      assert.equal(observed[key], false);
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
      terminal: [{ observation: observed }],
      rootWarnings: [],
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
    assert.throws(
      () => observePreviousHistoricalTerminalStderr(...fixture(index)),
      "previous finite observers remain unchanged",
    );
  }
});

void test("pre-exit observations refuse foreign identities, rewritten output, completion and ownership", () => {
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
      args[5].unknownWrites[0]!.data = Buffer.from("changed attempt");
    },
    (args) => {
      args[5].unknownWrites[0]!.fd = 1;
    },
    (args) => {
      delete args[5].unknownWrites[0]!.mergedEntry;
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
    (args) => {
      args[5].unknownWrites.push(args[5].unknownWrites[0]!);
    },
    (args) => {
      args[4] = [];
    },
    (args) => {
      Reflect.set(args[5].unknownWrites[0]!, "completion", {
        merged: true,
        returnedAt: args[5].exitGroups[0]!.at,
        returnedBy: null,
      });
    },
  ];
  for (const index of authorities.keys())
    for (const [mutationIndex, mutate] of mutations.entries()) {
      const args = fixture(index);
      mutate(args);
      assert.throws(() => observePreExitBareWarning(...args));
      if (index === 0 && mutationIndex === 5) {
        // A leading newline restores the distinct, previously registered
        // unavailable-result shape. Preserve that old contract without
        // admitting the altered bytes as this new bare-warning observation.
        const previous = observePreviousHistoricalTerminalStderr(...args);
        assert.deepEqual(observeHistoricalTerminalStderr(...args), previous);
        assert.equal(previous.nativeQualification, false);
        assert.equal(previous.lifecyclePass, false);
      } else
        assert.throws(
          () => observeHistoricalTerminalStderr(...args),
          `fixture ${index}, mutation ${mutationIndex}`,
        );
    }
});

void test("both captured stdout globs must complete before the warning", () => {
  for (const index of authorities.keys()) {
    const args = fixture(index);
    const last = Buffer.from(JSON.stringify(args[1].at(-1)));
    const glob = args[3].filter(
      (row) => row.op === "write" && row.fd === 1 && Buffer.from(row.data).includes(last),
    );
    assert.equal(glob.length, 1);
    const warning = args[3].find((row) => row.op === "write" && row.fd === 2)!;
    assert.ok(warning.completion);
    // A synthetic delayed endpoint bound to the glob's own entry, never a captured receipt.
    const own = glob[0]!.mergedEntry,
      later = warning.completion.merged;
    assert.ok(own && later);
    const delayed = Object.freeze({
      captureSha256: own.captureSha256,
      entryLine: own.line,
      completionLine: later.completionLine,
    });
    registerMergedCompletion(delayed);
    glob[0]!.completion = { returnedAt: null, returnedBy: null, merged: delayed };
    assert.throws(
      () => observeHistoricalTerminalStderr(...args),
      /observed completion must precede later observed entry/,
    );
  }
});

void test("unknown cancellation attempts cannot borrow a genuine captured completion", () => {
  for (const index of authorities.keys()) {
    const args = fixture(index);
    const completion = args[3].find((row) => row.op === "write" && row.fd === 2)!.completion;
    assert.ok(completion);
    args[5].unknownWrites[0]!.completion = completion;
    assert.throws(() => observePreExitBareWarning(...args));
    assert.throws(() => observeHistoricalTerminalStderr(...args));
  }
});
