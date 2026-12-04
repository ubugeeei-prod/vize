import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { callablePropsOwners } from "../../tools/support/compat/github/capture-callable-props-owners.ts";
import { callablePropsOutputs } from "../../tools/support/compat/github/capture-callable-props-outputs.ts";
import {
  callablePropsPins,
  callableRuntimeSource,
  originalComputedCollectorSha256,
} from "../../tools/support/compat/github/capture-callable-props-pins.ts";
import { closedOwners } from "../../tools/support/compat/github/capture-callable-props-snapshots.ts";
import {
  binarySpecs,
  fileIdentity,
  initializeOutput,
  selectBinary,
} from "../../tools/support/compat/github/capture-callable-props-source.ts";
import {
  captureDeadline,
  captureOwnedCommand,
  decodeSavedStdout,
  supervisedCommand,
} from "../../tools/support/compat/github/capture-callable-props-process.ts";
import {
  executedOne,
  observeSnapshot,
  retainFile,
  snapshotBody,
  stagePending,
  validateEcosystemPacket,
  validateListenerPacket,
} from "../../tools/support/compat/github/capture-callable-props-packets.ts";
import type { BinaryId } from "../../tools/support/compat/github/capture-callable-props-source.ts";
const repository = fileURLToPath(new URL("../../", import.meta.url));
const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const write = (file: string, value: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, value);
};
function temporary(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "callable-capture-unit-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test("the immutable plan covers exactly43 outputs/35 owners and preserves the old eight collector", () => {
  assert.equal(callablePropsOwners.length, 35);
  assert.equal(callablePropsOutputs.length, 43);
  assert.equal(closedOwners("typechecker").length, 33);
  assert.equal(closedOwners("language-server").length, 1);
  assert.equal(closedOwners("ecosystem-products").length, 1);
  assert.throws(() => closedOwners("all"));
  assert.equal(callablePropsOutputs.filter((row) => row.kind === "maestro").length, 3);
  assert.equal(callablePropsOutputs.filter((row) => row.kind === "listener-json").length, 1);
  assert.equal(callablePropsOutputs.filter((row) => row.kind === "rust-debug").length, 3);
  assert.equal(callablePropsOutputs.filter((row) => row.kind === "ecosystem").length, 1);
  assert.equal(callableRuntimeSource, "e53b28006c54abd5698275ab8a0e2dd94a1e0a0a");
  assert.equal(callablePropsPins.length, 24);
  assert.ok(callablePropsPins.every((pin) => /^[0-9a-f]{64}$/u.test(pin.sha256)));
  const old = fs.readFileSync(
    path.join(repository, "tools/support/compat/github/capture-computed-event-snapshots.ts"),
  );
  assert.equal(digest(old), originalComputedCollectorSha256);
  assert.ok(old.includes('"button"'));
  assert.ok(old.includes('"Transition"'));
});
function cargoFixture(root: string, id: BinaryId) {
  const spec = binarySpecs[id],
    packageRoot = path.join(root, "crates", spec.package);
  write(path.join(packageRoot, "Cargo.toml"), "unit manifest\n");
  write(path.join(packageRoot, spec.source), "unit source\n");
  const binary = spec.test
    ? path.join(root, "target/ci/deps", spec.target + "-abc123")
    : path.join(root, "target/ci/vize");
  write(binary, "a fixture file; never an executable or product binary\n");
  const artifact = {
    reason: "compiler-artifact",
    package_id: pathToFileURL(packageRoot).href.replace(/^file:/u, "path+file:") + "#0.0.0",
    manifest_path: path.join(packageRoot, "Cargo.toml"),
    target: { name: spec.target, kind: [spec.kind], src_path: path.join(packageRoot, spec.source) },
    profile: { test: spec.test },
    executable: binary,
  };
  return { artifact, binary };
}
test("Cargo selection accepts only the exact local package/source/kind/test/profile executable", (t) => {
  const root = temporary(t);
  for (const id of Object.keys(binarySpecs) as BinaryId[]) {
    const { artifact, binary } = cargoFixture(root, id);
    assert.equal(selectBinary(JSON.stringify(artifact), root, id).binary, fs.realpathSync(binary));
  }
  const { artifact } = cargoFixture(root, "canon");
  const foreign = path.join(root, "foreign");
  write(foreign, "foreign\n");
  for (const change of [
    (a: typeof artifact) => {
      a.manifest_path = foreign;
    },
    (a: typeof artifact) => {
      a.target.src_path = foreign;
    },
    (a: typeof artifact) => {
      a.package_id = "registry+https://invalid.example#vize_canon@0";
    },
    (a: typeof artifact) => {
      a.target.kind = ["bin"];
    },
    (a: typeof artifact) => {
      a.profile.test = false;
    },
    (a: typeof artifact) => {
      a.executable = foreign;
    },
  ]) {
    const changed = structuredClone(artifact);
    change(changed);
    assert.throws(() => selectBinary(JSON.stringify(changed), root, "canon"));
  }
  assert.throws(() => selectBinary(JSON.stringify(artifact), root, "cli"));
  assert.throws(() => selectBinary(JSON.stringify(artifact), root, "canon", "release"));
  for (const invalid of ["cargo human text", "null", "[]", "42"])
    assert.throws(() => selectBinary(JSON.stringify(artifact) + "\n" + invalid, root, "canon"));
  assert.equal(
    selectBinary(JSON.stringify(artifact) + "\n" + JSON.stringify(artifact), root, "canon").binary,
    fs.realpathSync(artifact.executable),
  );
  assert.throws(
    () =>
      selectBinary(
        JSON.stringify(artifact) + "\n" + JSON.stringify({ ...artifact, fresh: true }),
        root,
        "canon",
      ),
    /contradictory-cargo-executable-artifact/u,
  );
  const other = path.join(root, "target/ci/deps/vize_canon-def456");
  write(other, "other fixture\n");
  assert.throws(() =>
    selectBinary(
      JSON.stringify(artifact) + "\n" + JSON.stringify({ ...artifact, executable: other }),
      root,
      "canon",
    ),
  );
});
test("evidence roots refuse checkout containment, symlink escape and repeat invocation", (t) => {
  const root = temporary(t),
    checkout = path.join(root, "checkout"),
    evidence = path.join(root, "evidence");
  fs.mkdirSync(checkout);
  fs.mkdirSync(evidence);
  const output = initializeOutput(checkout, evidence, root, "typechecker");
  assert.ok(output.startsWith(fs.realpathSync(evidence)));
  assert.throws(() => initializeOutput(checkout, evidence, root, "typechecker"));
  fs.mkdirSync(path.join(checkout, "evidence"));
  assert.throws(() =>
    initializeOutput(checkout, path.join(checkout, "evidence"), root, "typechecker"),
  );
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "callable-outside-unit-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(root, "escape"));
  assert.throws(() => initializeOutput(checkout, path.join(root, "escape"), root, "typechecker"));
});
test("only fresh whole snapshots or the authenticated pre-golden unit can be observed", (t) => {
  const root = temporary(t),
    output = path.join(root, "evidence");
  const relative = "snapshots/unit__loose_is_listener_untyped_targets.snap",
    file = path.join(root, relative);
  const original = "---\nsource: unit.rs\nexpression: code\n---\nold complete code\n";
  write(file, original);
  const target = { path: relative, bytes: Buffer.byteLength(original), sha256: digest(original) };
  const absent = observeSnapshot(root, output, target, false);
  assert.equal(absent.observed, false);
  assert.equal(absent.identity, null);
  const matched = observeSnapshot(root, output, target, true);
  assert.equal(matched.observed, true);
  assert.equal(matched.drift, false);
  write(file + ".new", original.replace("old complete", "actual complete"));
  const before = fileIdentity(file),
    staged = stagePending(root, output, [relative]);
  assert.equal(staged.length, 1);
  assert.ok(!fs.existsSync(file + ".new"));
  assert.deepEqual(fileIdentity(file), before);
  const unit = observeSnapshot(root, output, target, false, "actual producer code\n");
  assert.equal(unit.origin, "actual-unit-before-golden-assertion");
  assert.equal(unit.drift, true);
  write(file + ".new", original.replace("old complete", "actual complete"));
  const pending = observeSnapshot(root, output, target, false);
  assert.equal(pending.origin, "generated-pending-snapshot");
  assert.equal(pending.drift, true);
  assert.deepEqual(fileIdentity(file), before);
  assert.throws(() => retainFile(file, path.join(output, "observations", relative + ".new")));
  assert.throws(() => snapshotBody(Buffer.from("incomplete")));
  assert.throws(() => snapshotBody(Buffer.from([0xff])));
});
function listenerFixture() {
  const packets: Record<string, unknown>[] = [];
  for (const shared of [false, true])
    for (const file of [
      "LooseTargets.vue",
      "HandlerValues.vue",
      "RefAndNames.vue",
      "TypedChild.vue",
      "ZeroChild.vue",
      "GenericChild.vue",
      "TypedParent.vue",
    ])
      for (const unused of [false, true])
        packets.push({
          file,
          preserveUnused: unused,
          ...(shared ? { sharedModule: true } : {}),
          source: "authored fixture",
          contract: {},
          transform: {
            text: "whole generated fixture",
            extension: ".tsx",
            mappings: [[0, 1, 0, 1, 0, 0]],
            diagnostics: [],
            diagnosticDirectives: {
              directives: [[0, 1, 0, 1, 0, 0]],
              unusedExpectDirectiveDiagnostics: [],
            },
          },
        });
  return packets;
}
test("28 listener packets retain modes, source, mapping/directive geometry and full content", (t) => {
  const root = temporary(t),
    file = path.join(root, "packets.json"),
    complete = listenerFixture();
  write(file, JSON.stringify(complete));
  validateListenerPacket(file);
  for (const edit of [
    (v: Record<string, unknown>[]) => {
      v.pop();
    },
    (v: Record<string, unknown>[]) => {
      v[0]!.file = "foreign.vue";
    },
    (v: Record<string, unknown>[]) => {
      v[0]!.preserveUnused = true;
    },
    (v: Record<string, unknown>[]) => {
      v[0]!.sharedModule = true;
    },
    (v: Record<string, unknown>[]) => {
      (v[0]!.transform as Record<string, unknown>).mappings = [[0, 1, 0, 1, 0]];
    },
    (v: Record<string, unknown>[]) => {
      delete (v[0]!.transform as Record<string, unknown>).diagnosticDirectives;
    },
  ]) {
    const changed = structuredClone(complete);
    edit(changed);
    write(file, JSON.stringify(changed));
    assert.throws(() => validateListenerPacket(file));
  }
});
test("Node actual output must remain a complete nine-file packet", (t) => {
  const root = temporary(t),
    file = path.join(root, "actual.json");
  const names = [
    "src/ComposablesAndRouting.vue",
    "src/GraphAnd3D.vue",
    "src/MediaAndDataViz.vue",
    "src/NaiveUiOptionsApi.vue",
    "src/PrimeVueOptionsApi.vue",
    "src/UiLibraries.vue",
    "src/types.ts",
    "src/vendors/nuxt-ui-component.ts",
    "src/vendors/vue-select.ts",
  ];
  const packet = {
    files: names.map((file) => ({ file, virtualTs: "whole code", diagnostics: [] as string[] })),
    fileCount: 9,
    errorCount: 0,
    warningCount: 0,
  };
  write(file, JSON.stringify(packet));
  validateEcosystemPacket(file);
  packet.files[0]!.diagnostics = [
    "error:1:2 [TS2322] wrong value\nwarning:8:9 this is message text",
  ];
  packet.files[1]!.diagnostics = [
    "warning:3:4 [TS6133] unused value",
    "info:4:5 information",
    "hint:5:6 hint",
  ];
  packet.errorCount = 1;
  packet.warningCount = 1;
  write(file, JSON.stringify(packet));
  validateEcosystemPacket(file);
  for (const edit of [
    (v: typeof packet) => {
      v.errorCount = -1;
    },
    (v: typeof packet) => {
      v.warningCount = -1;
    },
    (v: typeof packet) => {
      v.errorCount = 0;
    },
    (v: typeof packet) => {
      v.warningCount = 2;
    },
    (v: typeof packet) => {
      v.warningCount = 0.5;
    },
    (v: typeof packet) => {
      v.files[0]!.diagnostics = ["arbitrary diagnostic text"];
    },
    (v: typeof packet) => {
      v.files[0]!.diagnostics = ["notice:1:2 unsupported severity"];
    },
    (v: typeof packet) => {
      v.files[0]!.diagnostics = ["error:0:2 invalid authored coordinate"];
    },
    (v: typeof packet) => {
      v.files[1]!.diagnostics.push("error:9:9 extra error");
    },
    (v: typeof packet) => {
      v.files[1]!.diagnostics = [];
    },
  ]) {
    const invalid = structuredClone(packet);
    edit(invalid);
    write(file, JSON.stringify(invalid));
    assert.throws(() => validateEcosystemPacket(file));
  }
  packet.files.pop();
  write(file, JSON.stringify(packet));
  assert.throws(() => validateEcosystemPacket(file));
});
test("owner execution refuses zero tests, ignored tests and filtered Node leaves", () => {
  const rust = callablePropsOwners[0]!,
    node = callablePropsOwners.find((row) => row.cohort === "ecosystem-products")!;
  assert.equal(executedOne(rust, "test result: ok. 1 passed; 0 failed; 0 ignored;"), true);
  assert.equal(executedOne(rust, "test result: FAILED. 0 passed; 1 failed; 0 ignored;"), true);
  assert.equal(executedOne(rust, "test result: ok. 0 passed; 0 failed; 0 ignored;"), false);
  assert.equal(executedOne(rust, "test result: ok. 0 passed; 0 failed; 1 ignored;"), false);
  assert.equal(
    executedOne(node, "    ok 1 - vize check does not crash and snapshot matches"),
    true,
  );
  assert.equal(
    executedOne(
      node,
      "    ok 1 - vize check does not crash and snapshot matches # SKIP test name does not match pattern",
    ),
    false,
  );
});
test("supervision is argument-only GNU timeout with owned file-size/deadline bounds", () => {
  const argv = supervisedCommand("/real/program", ["literal $HOME", "a; b"], 180);
  assert.deepEqual(argv, [
    "/usr/bin/prlimit",
    "--fsize=33554432:33554432",
    "--",
    "/usr/bin/timeout",
    "--signal=TERM",
    "--kill-after=3s",
    "180s",
    "/real/program",
    "literal $HOME",
    "a; b",
  ]);
  assert.throws(() => supervisedCommand("/program", [], 0));
  assert.throws(() => supervisedCommand("/program", [], 331));
});
test(
  "raw descriptors and durable failure status precede decoding",
  { skip: process.platform !== "linux" },
  async (t) => {
    const root = temporary(t),
      directory = path.join(root, "process");
    const observation = await captureOwnedCommand({
      command: process.execPath,
      args: [
        "-e",
        "process.stdout.write('actual stdout');process.stderr.write('actual stderr');process.exit(7)",
      ],
      seconds: 5,
      cwd: root,
      directory,
      env: process.env,
      deadline: captureDeadline(Date.now() + 30_000),
    });
    assert.equal(observation.receipt.status, 7);
    assert.equal(fs.readFileSync(observation.stdoutPath, "utf8"), "actual stdout");
    assert.equal(fs.readFileSync(observation.stderrPath, "utf8"), "actual stderr");
    assert.equal(decodeSavedStdout(observation), "actual stdout");
    fs.unlinkSync(path.join(directory, "status.json"));
    assert.throws(() => decodeSavedStdout(observation));
  },
);

test("the adjacent hook preserves failed-cohort status and the original closed collector", () => {
  const pkl = fs.readFileSync(
    path.join(repository, "tools/config/pkl/workflows/checks/pr-rust-products.pkl"),
    "utf8",
  );
  const yaml = fs.readFileSync(
    path.join(repository, ".github/workflows/pr-rust-products.yml"),
    "utf8",
  );
  for (const source of [pkl, yaml]) {
    assert.equal(source.split("Observe the closed callable-props snapshot owners").length - 1, 1);
    assert.ok(
      source.indexOf("Observe every computed-event snapshot") <
        source.indexOf("Observe the closed callable-props snapshot owners"),
    );
    assert.ok(
      source.includes(
        "(matrix.cohort == 'typechecker' || matrix.cohort == 'language-server') && env.NEXTEST_PROFILE == 'full' && steps.cohort.outcome == 'failure'",
      ),
    );
    assert.ok(
      source.includes(
        'capture-callable-props-snapshots.ts "$RUNNER_TEMP/rust-build-evidence" "$COHORT"',
      ),
    );
    assert.ok(!source.includes("continue-on-error"));
  }
});
