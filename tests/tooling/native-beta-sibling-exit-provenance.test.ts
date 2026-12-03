import assert from "node:assert/strict";
import { test } from "node:test";
import { siblingWarningArgs } from "./support/native-beta-sibling-exit-warning-fixture.ts";
import { observeRegisteredUnavailableRootWarning } from "./support/native-beta-dto/historical-registered-unavailable-root-warning.ts";
import { observeOwnedSiblingWarningWindow } from "./support/native-beta-dto/native-exit-warning-window.ts";
type Args = Awaited<ReturnType<typeof siblingWarningArgs>>;
function rows(args: Args) {
  const warning = args[5].unknownWrites[0],
    group = args[5].exitGroups[0];
  assert.ok(warning && group);
  return { warning, group };
}
function observeWindow(args: Args) {
  const { warning, group } = rows(args);
  return observeOwnedSiblingWarningWindow(args[5], warning, group);
}

test("result, payload, source and transcript mutations retain all existing refusal gates", async () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "completed result",
      (args) => {
        rows(args).warning.rawResult = "32";
      },
    ],
    [
      "delivered bytes",
      (args) => {
        Object.defineProperty(rows(args).warning, "returnedBytes", { value: 32 });
      },
    ],
    [
      "invented completion",
      (args) => {
        rows(args).warning.completion = { returnedAt: null, returnedBy: null };
      },
    ],
    [
      "wrong payload",
      (args) => {
        rows(args).warning.data = Buffer.alloc(32);
      },
    ],
    [
      "wrong requested size",
      (args) => {
        rows(args).warning.requestedBytes = 31;
      },
    ],
    [
      "duplicate completed newline",
      (args) => {
        const newline = args[3].find((row) => row.fd === 2);
        assert.ok(newline);
        args[3] = [...args[3], { ...newline }];
      },
    ],
    [
      "missing completed newline",
      (args) => {
        args[3] = args[3].filter((row) => row.fd !== 2);
      },
    ],
    [
      "candidate role",
      (args) => {
        args[2].role = "after";
      },
    ],
    [
      "foreign source",
      (args) => {
        args[2].source = "0".repeat(40);
      },
    ],
    [
      "wrong image",
      (args) => {
        args[2].sdkSha256 = "0".repeat(64);
      },
    ],
    [
      "wrong SDK",
      (args) => {
        args[2].sdkVersion = "7.1.0-beta";
      },
    ],
    [
      "foreign project root",
      (args) => {
        args[2].projectRoots = [];
      },
    ],
    [
      "missing watch log",
      (args) => {
        args[1] = args[1].filter(
          (value) =>
            !(
              value &&
              typeof value === "object" &&
              "method" in value &&
              value.method === "window/logMessage"
            ),
        );
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = await siblingWarningArgs();
    mutate(args);
    assert.throws(
      () => observeRegisteredUnavailableRootWarning(...args),
      assert.AssertionError,
      name,
    );
  }
  type Rejections = Pick<Args[5], "failedWrites" | "zeroCapacityReads" | "unfinishedOperations">;
  type Input = "failed-write" | "zero-capacity-read" | "teardown";
  type Mutation = "replace-array" | "clear-array" | "clone-row" | "mutate-row" | "mutate-payload";
  const field = (input: Input) =>
    input === "failed-write"
      ? "failedWrites"
      : input === "zero-capacity-read"
        ? "zeroCapacityReads"
        : "unfinishedOperations";
  function mutateRejection(rows: Rejections, input: Input, mutation: Mutation) {
    assert.equal(
      rows[field(input)].length,
      1,
      "the error/teardown row must come from actual parsing",
    );
    if (mutation === "replace-array") {
      if (input === "failed-write") rows.failedWrites = [];
      else if (input === "zero-capacity-read") rows.zeroCapacityReads = [];
      else rows.unfinishedOperations = [];
    } else if (mutation === "clear-array") rows[field(input)].length = 0;
    else if (input === "failed-write") {
      const row = rows.failedWrites[0];
      assert.ok(row);
      if (mutation === "clone-row") rows.failedWrites[0] = { ...row };
      else if (mutation === "mutate-payload") {
        assert.ok(row.data);
        row.data[0] = 0x63;
      } else row.rawResult = "-1 EIO (Input/output error)";
    } else if (input === "zero-capacity-read") {
      const row = rows.zeroCapacityReads[0];
      assert.ok(row);
      if (mutation === "clone-row") rows.zeroCapacityReads[0] = { ...row };
      else if (mutation === "mutate-payload") row.data = Buffer.from("x");
      else row.requestedBytes = 1;
    } else {
      const row = rows.unfinishedOperations[0];
      assert.ok(row);
      if (mutation === "clone-row") rows.unfinishedOperations[0] = { ...row };
      else row.raw += "foreign";
    }
  }
  for (const input of ["failed-write", "zero-capacity-read", "teardown"] as const) {
    const original = await siblingWarningArgs("sibling-teardown", 0, undefined, input);
    assert.equal(original[5][field(input)].length, 1);
    if (input === "teardown")
      assert.equal(
        observeRegisteredUnavailableRootWarning(...original).kind,
        "registered-unavailable-root-warning-sibling-exit-window",
      );
    else
      assert.throws(
        () => observeRegisteredUnavailableRootWarning(...original),
        assert.AssertionError,
        "the unmodified actual parsed rejection must refuse",
      );
    if (input === "failed-write") {
      const row = original[5].failedWrites[0];
      assert.ok(row);
      assert.match(row.rawResult, /^-1 EPIPE/u);
      assert.equal(row.returnedBytes, -1);
      assert.deepEqual(row.data, Buffer.from("blocked\n"));
    }
    if (input === "zero-capacity-read") {
      const row = original[5].zeroCapacityReads[0];
      assert.ok(row);
      assert.equal(row.requestedBytes, 0);
      assert.equal(row.returnedBytes, 0);
    }
    for (const mutation of [
      "replace-array",
      "clear-array",
      "clone-row",
      "mutate-row",
      ...(input === "teardown" ? [] : ["mutate-payload"]),
    ] as const) {
      // An explicitly typed list avoids widening the mutation string through conditional spread.
      assert.ok(
        mutation === "replace-array" ||
          mutation === "clear-array" ||
          mutation === "clone-row" ||
          mutation === "mutate-row" ||
          mutation === "mutate-payload",
      );
      for (const stage of ["before-owner", "after-owner"] as const) {
        const args =
          stage === "before-owner"
            ? await siblingWarningArgs(
                "sibling-teardown",
                0,
                (trace) => {
                  mutateRejection(trace, input, mutation);
                  return trace;
                },
                input,
              )
            : await siblingWarningArgs("sibling-teardown", 0, undefined, input);
        if (stage === "after-owner") mutateRejection(args[5], input, mutation);
        assert.throws(
          () => observeWindow(args),
          /original parsed terminal owner|original terminal-state|original terminal rejection/,
          `${input}/${mutation}/${stage}`,
        );
        assert.throws(
          () => observeRegisteredUnavailableRootWarning(...args),
          assert.AssertionError,
          `${input}/${mutation}/${stage}`,
        );
      }
    }
  }
});
