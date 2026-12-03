import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cargoMessages, selectArtifacts, type retainRlibs } from "./artifacts.ts";
import { plain, run, validateList, validateRuntime, type Custody } from "./custody.ts";
import { validateCompiler } from "./diagnostics.ts";
import {
  copyLinkedElf,
  linkedElf,
  positiveLinkRecipe,
  requireNativeLinkInputs,
  validatePositiveExecution,
  type NativeLinkInputs,
} from "./linked.ts";
import { here, type plan } from "./protocol.ts";
import { array, invariant, record, sha, text, writeJson } from "./values.ts";
export function runWitnesses(
  context: Custody,
  source: string,
  artifacts: string,
  target: string,
  ownerMap: Record<string, unknown>,
  profile: readonly string[],
  retained: ReturnType<typeof retainRlibs>,
  nativeInputs: NativeLinkInputs,
  selected: ReturnType<typeof plan>,
): void {
  const rawTests = run(
    context,
    "cargo",
    ["test", ...profile, "--lib", "--no-run", "--message-format=json"],
    source,
    join(artifacts, "runtime-build"),
  );
  const testOwners = Object.fromEntries(
    ["vize_l1", "vize_l1_to_l2", "vize_l2"].map((name) => [name, ownerMap[name]]),
  );
  const binaries = selectArtifacts(
    cargoMessages(rawTests.stdout),
    source,
    target,
    testOwners,
    true,
  );
  const prepared: { binary: string; digest: string; names: string[] }[] = [];
  for (const groupValue of array(selected.raw.runtimeGroups, "runtime groups")) {
    const group = record(groupValue, "group"),
      name = text(group.crate, "crate"),
      filter = text(group.filter, "filter"),
      actual = binaries.get(name);
    invariant(
      actual !== undefined && actual.executable !== null,
      "Actual source-built unit binary",
    );
    const binary = join(artifacts, `${name}-tests`);
    copyFileSync(actual.executable, binary);
    chmodSync(binary, 0o755);
    const digest = sha(plain(binary));
    writeJson(join(artifacts, `${name}-binary.json`), {
      ...actual,
      copy: binary,
      sha256: digest,
    });
    const names = selected.runtimeNames
      .filter((entry) => entry.crate === name)
      .map((entry) => entry.name);
    validateList(
      run(
        context,
        binary,
        [filter, "--list", "--format", "terse"],
        source,
        join(artifacts, `${name}-list`),
      ).stdout,
      names,
    );
    prepared.push({ binary, digest, names });
  }
  invariant(
    prepared.length === 3 && prepared.flatMap((group) => group.names).length === 27,
    "All three exact named lists admitted before any runtime execution",
  );
  let runtimeCount = 0;
  for (const { binary, digest, names } of prepared) {
    for (const testName of names) {
      invariant(sha(plain(binary)) === digest, "Actual test executable unchanged");
      const raw = run(
        context,
        binary,
        ["--exact", testName, "--nocapture", "--test-threads=1"],
        source,
        join(artifacts, `runtime-${runtimeCount}`),
      );
      validateRuntime(raw.stdout, testName);
      runtimeCount++;
    }
    invariant(sha(plain(binary)) === digest, "Copied binary unchanged after all calls");
  }
  invariant(runtimeCount === 27, "Exact27 runtime witnesses");
  const compilerResults: unknown[] = [];
  const linkArgs = positiveLinkRecipe(selected.raw.positiveLinkRecipeSha256);
  let executedPositives = 0;
  for (const item of selected.cases) {
    for (const positive of [true, false]) {
      const kind = positive ? "positive" : "negative",
        directory = join(artifacts, `${item.id}-${kind}`);
      mkdirSync(directory);
      const fixture = join(directory, "consumer.rs"),
        crate = `js_context_${item.id}_${kind}`;
      const bytes = plain(join(here, item[kind]));
      writeFileSync(fixture, bytes, { flag: "wx" });
      for (const raw of retained.records) {
        const row = record(raw, "rlib identity");
        invariant(
          sha(plain(text(row.retainedRlib, "rlib"))) === row.sha256,
          "Genuine source-built rlib identity before consumer",
        );
      }
      requireNativeLinkInputs(nativeInputs);
      const args = [
        "--crate-name",
        crate,
        "--crate-type",
        positive ? "bin" : "lib",
        "--edition",
        "2024",
        positive ? "--emit=link" : "--emit=metadata",
        "--error-format=json",
        "--out-dir",
        directory,
        ...(positive ? linkArgs : []),
        ...retained.dependencies,
        ...nativeInputs.searchArgs,
        ...retained.externs,
        fixture,
      ];
      const result = run(
        context,
        "rustc",
        args,
        source,
        join(directory, "compiler"),
        positive ? 0 : 1,
      );
      const emitted = join(directory, positive ? crate : `lib${crate}.rmeta`),
        diagnostics = validateCompiler(result, item, fixture, emitted, positive);
      invariant(sha(plain(fixture)) === sha(bytes), "Actual consumer source unchanged");
      let execution: unknown = null;
      if (positive) {
        const copied = join(directory, "linked-owner-positive");
        const identity = copyLinkedElf(emitted, copied);
        writeJson(join(directory, "linked-binary.json"), {
          sourceBuiltGraph: retained.records,
          nativeSearch: nativeInputs.searchArgs,
          ...identity,
          original: emitted,
        });
        const outcome = run(context, copied, [], source, join(directory, "execution"));
        validatePositiveExecution(outcome, item.positiveStdout);
        invariant(
          linkedElf(emitted).sha256 === identity.sha256 &&
            linkedElf(copied).sha256 === identity.sha256,
          "Actual compiled/copied ELF unchanged after executing the closed owner",
        );
        requireNativeLinkInputs(nativeInputs);
        execution = {
          command: copied,
          exitCode: outcome.status.exitCode,
          stdoutSha256: sha(outcome.stdout),
          stderrSha256: sha(outcome.stderr),
          binarySha256: identity.sha256,
        };
        executedPositives++;
      }
      const receipt = {
        id: item.id,
        kind,
        diagnostics,
        documentationLine: item.documentationLine,
        fixtureSha256: sha(bytes),
        emittedSha256: positive ? sha(plain(emitted)) : null,
        execution,
      };
      writeJson(join(directory, "validated.json"), receipt);
      compilerResults.push(receipt);
    }
  }
  for (const raw of retained.records) {
    const row = record(raw, "rlib identity");
    invariant(
      sha(plain(text(row.retainedRlib, "rlib"))) === row.sha256,
      "Source-built libraries unchanged after all consumers",
    );
  }
  invariant(
    executedPositives === 7,
    "All seven same-graph positive binaries were linked and executed before their negatives",
  );
  requireNativeLinkInputs(nativeInputs);
  writeJson(join(artifacts, "completed-witnesses.json"), {
    runtimeCount,
    positive: 7,
    positiveExecutions: executedPositives,
    negative: 7,
    compilerResults,
  });
}
