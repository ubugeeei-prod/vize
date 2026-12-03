import assert from "node:assert/strict";
import { test } from "node:test";
import { siblingWarningArgs } from "./support/native-beta-sibling-exit-warning-fixture.ts";
import { observeRegisteredUnavailableRootWarning } from "./support/native-beta-dto/historical-registered-unavailable-root-warning.ts";
import { observeRootWatchWarning } from "./support/native-beta-dto/historical-acknowledged-root-warning.ts";
import { observeOwnedSiblingWarningWindow } from "./support/native-beta-dto/native-exit-warning-window.ts";
import * as parser from "./support/native-beta-dto/native-io.ts";
import { buildRoleDisposition } from "./support/native-beta-dto/role-disposition.ts";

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
test("parsed sibling entry during teardown remains an explicit unknown historical refusal", async () => {
  const args = await siblingWarningArgs();
  const result = observeRegisteredUnavailableRootWarning(...args);
  assert.deepEqual(result, observeRootWatchWarning(...args));
  assert.equal(result.kind, "registered-unavailable-root-warning-sibling-exit-window");
  assert.equal(result.siblingExitWindow?.kind, "owned-sibling-warning-during-exit-teardown");
  assert.equal(result.completedStderr.hex, "0a");
  assert.equal(result.completedStderr.bytes, 1);
  assert.equal(result.unknownAttempts[0]?.sourceRow, rows(args).warning);
  for (const field of ["returnedBytes", "deliveredBytes", "actualUnknownReturnTime"] as const) {
    assert.equal(result.unknownAttempts[0]?.[field], null);
    assert.equal(result.siblingExitWindow?.[field], null);
  }
  for (const field of [
    "nativeQualification",
    "candidateFunctionalPass",
    "lifecyclePass",
    "registrationPass",
    "stderrOutputComplete",
    "rawIOComplete",
  ] as const)
    assert.equal(result[field], false);
  const disposition = buildRoleDisposition({
    source: args[2].source,
    role: args[2].role,
    sdk: args[2].sdkVersion,
    baseline: false,
    stableRegistrationBaseline: true,
    registrationRefusals: 0,
    nativeOwners: 1,
    watcher: [],
    split: [],
    terminal: [],
    rootWarnings: [{ observation: result }],
  });
  for (const field of [
    "nativeQualification",
    "dtoFunctionalPass",
    "lifecyclePass",
    "registrationPass",
  ] as const)
    assert.equal(disposition[field], false);
});
test("parsed warning before the exit request retains its existing historical branch", async () => {
  const args = await siblingWarningArgs("before-request");
  const result = observeRegisteredUnavailableRootWarning(...args);
  assert.equal(result.kind, "registered-unavailable-root-warning");
  assert.equal(result.siblingExitWindow, undefined);
  assert.equal(result.nativeQualification, false);
});
test("actual parsed post-thread, post-process and post-initiator terminal entries refuse", async () => {
  for (const relation of ["post-own-exit", "post-process-exit", "post-initiator-exit"] as const) {
    const args = await siblingWarningArgs(relation);
    assert.throws(() => observeWindow(args), assert.AssertionError, relation);
    assert.throws(
      () => observeRegisteredUnavailableRootWarning(...args),
      assert.AssertionError,
      relation,
    );
  }
});
test("foreign, missing and duplicate owner or terminal rows cannot open the teardown window", async () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "foreign warning thread",
      (args) => {
        rows(args).warning.tid = 999;
      },
    ],
    [
      "same thread as exit request",
      (args) => {
        rows(args).warning.tid = rows(args).group.tid;
      },
    ],
    [
      "foreign owner",
      (args) => {
        args[5].nativeOwner = 999;
      },
    ],
    [
      "changed parent forest",
      (args) => {
        const member = args[5].members.find((row) => row.tid === 44);
        assert.ok(member);
        member.parent = 43;
      },
    ],
    [
      "missing member",
      (args) => {
        args[5].members.pop();
      },
    ],
    [
      "duplicate member",
      (args) => {
        const member = args[5].members[0];
        assert.ok(member);
        args[5].members.push({ ...member });
      },
    ],
    [
      "missing own exit",
      (args) => {
        args[5].threadExits = args[5].threadExits.filter((row) => row.tid !== 44);
      },
    ],
    [
      "missing initiator exit",
      (args) => {
        args[5].threadExits = args[5].threadExits.filter((row) => row.tid !== 42);
      },
    ],
    [
      "duplicate exit",
      (args) => {
        const exit = args[5].threadExits[0];
        assert.ok(exit);
        args[5].threadExits.push({ ...exit });
      },
    ],
    [
      "nonzero own exit",
      (args) => {
        const exit = args[5].threadExits.find((row) => row.tid === 44);
        assert.ok(exit);
        exit.code = 1;
      },
    ],
    [
      "missing group",
      (args) => {
        args[5].exitGroups = [];
      },
    ],
    [
      "duplicate group",
      (args) => {
        args[5].exitGroups.push({ ...rows(args).group });
      },
    ],
    [
      "duplicate warning",
      (args) => {
        args[5].unknownWrites.push({ ...rows(args).warning });
      },
    ],
    [
      "foreign terminal row",
      (args) => {
        const exit = args[5].threadExits.find((row) => row.tid === 44);
        assert.ok(exit);
        exit.tid = 999;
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
});
test("serialized, borrowed and coherently mutated original endpoints cannot self-authenticate", async () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "cloned warning",
      (args) => {
        args[5].unknownWrites[0] = { ...rows(args).warning };
      },
    ],
    [
      "cloned group",
      (args) => {
        args[5].exitGroups[0] = { ...rows(args).group };
      },
    ],
    [
      "cloned own exit",
      (args) => {
        const index = args[5].threadExits.findIndex((row) => row.tid === 44);
        const exit = args[5].threadExits[index];
        assert.ok(exit);
        args[5].threadExits[index] = { ...exit };
      },
    ],
    [
      "cloned point",
      (args) => {
        const { warning } = rows(args);
        assert.ok(warning.mergedEntry);
        warning.mergedEntry = { ...warning.mergedEntry };
      },
    ],
    [
      "borrowed point",
      (args) => {
        const point = rows(args).group.mergedEntry;
        assert.ok(point);
        rows(args).warning.mergedEntry = point;
      },
    ],
    [
      "changed original warning line",
      (args) => {
        rows(args).warning.line += 1;
      },
    ],
    [
      "changed original warning start",
      (args) => {
        const { warning } = rows(args);
        assert.ok(warning.startedLine !== undefined);
        warning.startedLine += 1;
      },
    ],
    [
      "changed original warning time",
      (args) => {
        rows(args).warning.at = "1793460256.000020";
      },
    ],
    [
      "changed original group line",
      (args) => {
        const { group } = rows(args);
        assert.ok(group.line !== undefined);
        group.line += 1;
      },
    ],
    [
      "changed original exit line",
      (args) => {
        const exit = args[5].threadExits.find((row) => row.tid === 44);
        assert.ok(exit?.line !== undefined);
        exit.line += 1;
      },
    ],
    [
      "mutated payload buffer",
      (args) => {
        rows(args).warning.data[0] = 50;
      },
    ],
    [
      "changed original raw arguments",
      (args) => {
        rows(args).warning.rawArguments = "borrowed raw arguments";
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = await siblingWarningArgs();
    mutate(args);
    assert.throws(() => observeWindow(args), assert.AssertionError, name);
    assert.throws(
      () => observeRegisteredUnavailableRootWarning(...args),
      assert.AssertionError,
      name,
    );
  }
  const own = await siblingWarningArgs(),
    foreign = await siblingWarningArgs("sibling-teardown", 100);
  const foreignPoint = rows(foreign).warning.mergedEntry;
  assert.ok(foreignPoint);
  rows(own).warning.mergedEntry = foreignPoint;
  assert.throws(() => observeWindow(own), assert.AssertionError);
  assert.equal(
    "registerNativeExitWindowRow" in parser,
    false,
    "the parser exposes no registration capability",
  );
  const cloned = await siblingWarningArgs();
  cloned[5] = { ...cloned[5] };
  assert.throws(() => observeWindow(cloned), assert.AssertionError);
  for (const mode of [
    "copied trace",
    "mutated original thread map",
    "mutated original row before owner",
  ] as const) {
    const args = await siblingWarningArgs("sibling-teardown", 0, (trace) => {
      if (mode === "copied trace") {
        const copied = { ...trace, threads: new Map(trace.threads) };
        copied.threads.set(44, 42);
        return copied;
      }
      if (mode === "mutated original thread map") trace.threads.set(44, 42);
      else {
        const warning = trace.unknownWrites[0];
        assert.ok(warning);
        warning.rawArguments = "changed before owner registration";
      }
      return trace;
    });
    assert.throws(() => observeWindow(args), /original parsed terminal owner/, mode);
    assert.throws(
      () => observeRegisteredUnavailableRootWarning(...args),
      /original parsed terminal owner/,
      mode,
    );
    // The old public owner factory still returns row-only observations for synthetic inputs.
    assert.equal(args[5].nativeOwner, 41);
  }
});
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
});
