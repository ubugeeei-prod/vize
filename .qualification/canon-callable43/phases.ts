import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { driver, identity, json, save, text, type Binary, type Owner } from "./plan.ts";
import { assertionWitness, nodeOutcome, rustOutcome, selectSdk } from "./inventory.ts";
import {
  call,
  cancel,
  cohortRoot,
  completed,
  corsa,
  deadline,
  env,
  evidence,
  lane,
  metadata,
  p,
  root,
  sealBuild,
  selected,
} from "./controller.ts";
import { pending, retainPending } from "./retention.ts";

interface ProductSource {
  sourceBoundary(root: string, sha: string): unknown;
  selectBinary(raw: string, root: string, id: string, profile: string): Binary;
  unitCaptureDirectory(root: string, eventSha: string): string;
}
interface ProductPackets {
  executedOne(owner: Owner, stdout: string): boolean;
  unitCaptureFiles(directory: string): string[];
  retainUnitRaw(directory: string, before: string[], destination: string): string[];
}
export async function runPayloads() {
  const source = (await import(
    pathToFileURL(path.join(root, "tools/support/compat/github/capture-callable-props-source.ts"))
      .href
  )) as ProductSource;
  const packets = (await import(
    pathToFileURL(path.join(root, "tools/support/compat/github/capture-callable-props-packets.ts"))
      .href
  )) as ProductPackets;
  const before = source.sourceBoundary(root, p.productSource.sha),
    provider = identity(corsa);
  const boundary = (id: string) => {
    assert.deepEqual(source.sourceBoundary(root, p.productSource.sha), before);
    assert.deepEqual(identity(corsa), provider);
    const rows = Object.fromEntries(
      Object.entries(selected).filter(([key]) => key.startsWith(id + "/")),
    );
    for (const row of Object.values(rows)) assert.deepEqual(identity(row.binary), row.identity);
    return { source: p.productSource, provider, binaries: rows };
  };
  if (lane === "main43") {
    for (const cohort of p.cohorts) {
      const out = cohortRoot(cohort.id);
      fs.mkdirSync(out, { recursive: true });
      const build = await call(cohort.build.label, cohort.build.argv);
      assert(build.passed);
      const cargo = path.join(out, "cargo.jsonl");
      fs.copyFileSync(
        path.join(evidence, `${cohort.build.label}.stdout`),
        cargo,
        fs.constants.COPYFILE_EXCL,
      );
      sealBuild(cohort.build.label, cargo);
      for (const spec of cohort.binaries) {
        const binary = source.selectBinary(text(cargo), root, spec.id, "ci");
        selected[`${cohort.id}/${spec.id}`] = binary;
        if (spec.test) {
          const label = `list-${spec.id}`,
            listed = await call(label, [binary.binary, "--list", "--format", "terse"]);
          assert(listed.passed);
          const lines = text(path.join(evidence, `${label}.stdout`)).split("\n");
          for (const owner of cohort.owners.filter((o) => o.binary === spec.id))
            assert.equal(lines.filter((line) => line === `${owner.filter}: test`).length, 1);
        }
      }
    }
    save(path.join(evidence, "selected.json"), selected);
    save(path.join(evidence, "metadata-before.json"), metadata);
    const sealed: {
      cohort: string;
      outcome: string;
      genuineFailure: boolean;
      completedOwners: number;
      atMs: number;
    }[] = [];
    for (const cohort of p.cohorts) {
      const out = cohortRoot(cohort.id);
      save(path.join(out, "normal-before.json"), boundary(cohort.id));
      const results: { owner: string; outcome: string; status: number | null }[] = [];
      for (const owner of cohort.owners) {
        const binary = selected[`${cohort.id}/${owner.binary}`]!;
        const ownerRoot = path.join(out, "normal", owner.id),
          hooks = path.join(ownerRoot, "hooks");
        fs.mkdirSync(ownerRoot, { recursive: true });
        const normalEnv = {
          ...env,
          COHORT: cohort.id,
          VIZE_GOLDEN_CAPTURE: path.join(hooks, "golden"),
          VIZE_LOOSE_LISTENER_PACKET_DIR: path.join(hooks, "listener"),
          VIZE_TEMPLATE_EMIT_TS40_CAPTURE: path.join(hooks, "maestro"),
        };
        if (owner.binary === "cli")
          Object.assign(normalEnv, {
            VIZE_BIN: binary.binary,
            CORSA_BIN: corsa,
            UPDATE_SNAPSHOTS: "0",
          });
        else
          Object.assign(normalEnv, {
            CARGO_MANIFEST_DIR: path.join(root, "crates", cohort.binaries[0]!.package),
          });
        const unitDir = source.unitCaptureDirectory(root, process.env.GITHUB_SHA!),
          unitsBefore = packets.unitCaptureFiles(unitDir);
        const label = `normal-${owner.id}`;
        const argv =
          owner.binary === "cli"
            ? [process.execPath, ...cohort.normal.nodeArgv!.slice(1)]
            : [binary.binary, owner.filter, "--exact", "--nocapture", "--test-threads=1"];
        const result = await call(label, argv, normalEnv);
        completed(label, result, [0, cohort.normal.allowedCompletedFailureStatus]);
        retainPending(
          path.join(ownerRoot, "raw-pending"),
          cohort.outputs
            .filter((x) => x.owner === owner.id)
            .flatMap((x) => [x.path + ".new", x.path + ".actual"])
            .filter((file) => fs.existsSync(path.join(root, file))),
        );
        if (owner.filter.includes("loose_is_listener_"))
          packets.retainUnitRaw(unitDir, unitsBefore, path.join(ownerRoot, "raw-unit-projections"));
        const stdout = text(path.join(evidence, `${label}.stdout`));
        assert(packets.executedOne(owner, stdout));
        const outcome =
          owner.binary === "cli"
            ? nodeOutcome(stdout, result.code)
            : rustOutcome(stdout, owner.filter, result.code);
        if (outcome === "FAIL")
          assert(
            assertionWitness(
              stdout,
              text(path.join(evidence, `${label}.stderr`)),
              owner.binary === "cli",
            ),
            "completed assertion witness required; infrastructure failure cannot admit an observer",
          );
        results.push({ owner: owner.id, outcome, status: result.code });
        save(path.join(ownerRoot, "normal.json"), {
          owner,
          binary,
          commandCwd: root,
          outcome,
          status: result.code,
          capturePassed: result.passed,
          continuationOnly: outcome === "FAIL",
          qualified: false,
        });
      }
      const genuineFailure =
        results.length === cohort.expectedOwners && results.some((r) => r.outcome === "FAIL");
      const receipt = {
        cohort: cohort.id,
        outcome: genuineFailure ? "FAIL" : "PASS",
        genuineFailure,
        completedOwners: results.length,
        atMs: Date.now(),
      };
      save(path.join(out, "normal-after.json"), boundary(cohort.id));
      save(path.join(out, "original-cohort.json"), { ...receipt, results, qualified: false });
      sealed.push(receipt);
    }
    save(path.join(evidence, "all-original-cohorts.json"), sealed);
    const expectedPending = new Set(
      p.sourceCustody.formalOutputs.flatMap((x) => [x.path + ".new", x.path + ".actual"]),
    );
    const foreignPending = pending().filter((file) => !expectedPending.has(file));
    retainPending(path.join(evidence, "unplanned-normal-pending"), foreignPending);
    save(path.join(evidence, "original-pending-closure.json"), {
      foreignPending,
      admitted: foreignPending.length === 0,
    });
    assert.equal(
      foreignPending.length,
      0,
      "unplanned normal outputs retain FAIL and hold every observer",
    );
    assert.equal(sealed.length, 3);
    assert(
      sealed.every((r) => r.genuineFailure && r.outcome === "FAIL"),
      "all-three genuine FAIL gate holds every observer",
    );
    assert(!cancel.signal.aborted);
    for (const cohort of p.cohorts) {
      const out = cohortRoot(cohort.id),
        observerEnv: NodeJS.ProcessEnv = {
          ...env,
          COHORT: cohort.id,
          VIZE_ORIGINAL_COHORT_OUTCOME: "failure",
          VIZE_CALLABLE_PROPS_DEADLINE_MS: String(deadline),
        };
      if (cohort.id === "ecosystem-products")
        Object.assign(observerEnv, {
          VIZE_BIN: selected[`${cohort.id}/cli`]!.binary,
          CORSA_BIN: corsa,
          VIZE_CALLABLE_PROPS_CLI_PROFILE: "ci",
          VIZE_CALLABLE_PROPS_CORSA_SHA256: provider.sha256,
        });
      else observerEnv.CARGO_MANIFEST_DIR = path.join(root, "crates", cohort.binaries[0]!.package);
      save(path.join(out, "observer-before.json"), {
        ...boundary(cohort.id),
        sealedOriginals: sealed,
        outerForcePass: "0",
        innerForcePassAuthority: "source-owned commandEnvironment only",
      });
      const label = `observe-${cohort.id}`,
        result = await call(
          label,
          [process.execPath, path.join(driver, "observe.ts"), out, cohort.id],
          observerEnv,
        );
      completed(label, result, [0, 1]);
      save(path.join(out, "observer-after.json"), boundary(cohort.id));
      save(path.join(out, "observer-phase.json"), {
        rawStatus: result.code,
        capturePassed: result.passed,
        originalOutcome: "FAIL",
        continuationOnly: result.code === 1,
        qualified: false,
      });
    }
  } else {
    const sdk = p.sdkSeparatePlan,
      out = cohortRoot("sdk7");
    fs.mkdirSync(out, { recursive: true });
    const build = await call(sdk.build.label, sdk.build.argv);
    assert(build.passed);
    const cargo = path.join(out, "cargo.jsonl");
    fs.copyFileSync(
      path.join(evidence, `${sdk.build.label}.stdout`),
      cargo,
      fs.constants.COPYFILE_EXCL,
    );
    sealBuild(sdk.build.label, cargo);
    const binary = selectSdk(text(cargo), root, {
      ...sdk.target,
      id: "sdk7",
      target: sdk.target.name,
    });
    selected["sdk7/sdk7"] = binary;
    save(path.join(evidence, "selected.json"), selected);
    save(path.join(evidence, "metadata-before.json"), metadata);
    const listed = await call("list-sdk7", [binary.binary, "--list", "--format", "terse"]);
    assert(listed.passed);
    const lines = text(path.join(evidence, "list-sdk7.stdout")).split("\n");
    for (const owner of sdk.owners)
      assert.equal(lines.filter((line) => line === `${owner.filter}: test`).length, 1);
    const results: { filter: string; outcome: string; golden: string }[] = [];
    for (const [i, owner] of sdk.owners.entries()) {
      const golden = path.join(out, `owner-${i}`, "golden");
      assert(!fs.existsSync(golden));
      const sdkEnv = {
        ...env,
        CARGO_MANIFEST_DIR: path.join(root, "crates/vize_canon"),
        VIZE_GOLDEN_CAPTURE: golden,
      };
      const label = `sdk-${i}`,
        result = await call(
          label,
          [binary.binary, owner.filter, "--exact", "--nocapture", "--test-threads=1"],
          sdkEnv,
        );
      completed(label, result, [0, 101]);
      const outcome = rustOutcome(
        text(path.join(evidence, `${label}.stdout`)),
        owner.filter,
        result.code,
      );
      results.push({ filter: owner.filter, outcome, golden });
      save(path.join(out, `owner-${i}`, "normal.json"), {
        owner,
        binary,
        outcome,
        status: result.code,
        capturePassed: result.passed,
        forcePass: "0",
        qualified: false,
      });
    }
    const constants: Record<string, unknown> = {};
    for (const name of sdk.compiledConstants) {
      const copies = sdk.constantProducers.map((filter) => {
        const row = results.find((r) => r.filter === filter)!;
        assert(row);
        const file = path.join(row.golden, name);
        return { file, identity: identity(file) };
      });
      assert.equal(copies.length, 2);
      assert.deepEqual(fs.readFileSync(copies[0]!.file), fs.readFileSync(copies[1]!.file));
      constants[name] = copies;
    }
    save(path.join(out, "sdk-seven.json"), {
      results,
      constants,
      logicalConstants: 2,
      retainedCopies: 4,
      allPassed: results.every((r) => r.outcome === "PASS"),
      qualified: false,
    });
    assert(
      results.every((r) => r.outcome === "PASS"),
      "all seven exact SDK owners must pass",
    );
  }
}
