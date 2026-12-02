import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cargoMessages, selectArtifacts, type retainRlibs } from "./artifacts.ts";
import { plain, run, validateList, validateRuntime, type Custody } from "./custody.ts";
import { validateCompiler } from "./diagnostics.ts";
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
      const args = [
        "--crate-name",
        crate,
        "--crate-type",
        "lib",
        "--edition",
        "2024",
        "--emit=metadata",
        "--error-format=json",
        "--out-dir",
        directory,
        ...retained.dependencies,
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
      const emitted = join(directory, `lib${crate}.rmeta`),
        diagnostics = validateCompiler(result, item, fixture, emitted, positive);
      invariant(sha(plain(fixture)) === sha(bytes), "Actual consumer source unchanged");
      const receipt = {
        id: item.id,
        kind,
        diagnostics,
        documentationLine: item.documentationLine,
        fixtureSha256: sha(bytes),
        emittedSha256: positive ? sha(plain(emitted)) : null,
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
  writeJson(join(artifacts, "completed-witnesses.json"), {
    runtimeCount,
    positive: 7,
    negative: 7,
    compilerResults,
  });
}
