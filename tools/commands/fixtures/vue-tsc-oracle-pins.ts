// Maintains the pinned vue-tsc verdicts the canon contract tests replay
// (tests/tooling/support/vue-tsc-oracle-pins.ts).
//
//   check    rerun vue-tsc live on every pin's exact inputs; fail on any drift
//            (the scheduled drift workflow runs this)
//   refresh  rerun every pin and rewrite verdicts that changed (after a vue-tsc,
//            TypeScript or Vue upgrade)
//   record   run the oracle tests with VIZE_VUE_TSC_ORACLE=record so new cases get
//            pins; with no test files it records every oracle test and removes
//            pins no test reaches any more. Needs the vize binary and tsgo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { root } from "../../../tests/tooling/support/lsp/paths.ts";
import { workspace } from "../../../tests/tooling/support/upstream/vue-language-tools.ts";
import {
  denormalize,
  liveRunAsync,
  listPins,
  normalize,
  oracleInputs,
  pinDirectory,
  pinnedResolutions,
  programResolution,
  readPin,
  resolutionKey,
  removePin,
  writePin,
  writeResolution,
  type OraclePin,
} from "../../../tests/tooling/support/vue-tsc-oracle-pins.ts";

type Outcome = { key: string; next?: { key: string; pin: OraclePin }; drift: string[] };

function materialize(pin: OraclePin): string {
  const directory = workspace("vue-tsc-oracle-pin-");
  fs.rmSync(path.join(directory, "node_modules"));
  for (const [name, target] of Object.entries(pin.modules)) {
    const link = path.join(directory, "node_modules", name);
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.symlinkSync(
      path.join(root, target),
      link,
      process.platform === "win32" ? "junction" : "dir",
    );
  }
  for (const [file, text] of Object.entries(pin.files)) {
    fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
    fs.writeFileSync(path.join(directory, file), denormalize(text, directory));
  }
  return directory;
}

async function rerun(key: string, write: boolean): Promise<Outcome> {
  const pin = readPin(key);
  assert.ok(pin, key);
  const directory = materialize(pin);
  try {
    const inputs = oracleInputs(directory);
    const run = await liveRunAsync(directory);
    const program = await liveRunAsync(directory, ["--listFilesOnly"]);
    assert.equal(run.error, undefined, `${key}: ${run.error?.message}`);
    assert.ok(run.status === 0 || run.status === 2, `${key}: vue-tsc ${run.status}\n${run.stderr}`);
    assert.notEqual(program.status, null, `${key}: --listFilesOnly\n${program.stderr}`);
    // The materialized workspace omits vize-only files, so an equal verdict also
    // proves those files never influenced vue-tsc.
    const resolution = programResolution(directory, program.stdout);
    const next: OraclePin = {
      ...pin,
      vueTsc: inputs.vueTsc,
      modules: inputs.modules,
      resolution: write ? writeResolution(resolution) : resolutionKey(resolution),
      result: {
        status: run.status,
        stdout: normalize(run.stdout, directory),
        stderr: normalize(run.stderr, directory),
      },
    };
    const drift = [
      inputs.key !== key &&
        `key ${key} -> ${inputs.key} (vue-tsc ${pin.vueTsc} -> ${inputs.vueTsc})`,
      next.resolution !== pin.resolution && `resolution ${pin.resolution} -> ${next.resolution}`,
      JSON.stringify(next.result) !== JSON.stringify(pin.result) &&
        `verdict\n--- pinned\n${pin.result.stdout}${pin.result.stderr}\n+++ live\n${next.result.stdout}${next.result.stderr}`,
    ].filter((line): line is string => typeof line === "string");
    return { key, next: { key: inputs.key, pin: next }, drift };
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

async function rerunAll(write: boolean): Promise<Outcome[]> {
  const keys = listPins();
  assert.ok(keys.length > 0, `no vue-tsc oracle pins under ${pinDirectory}`);
  const outcomes: Outcome[] = [];
  let next = 0;
  const worker = async () => {
    while (next < keys.length) outcomes.push(await rerun(keys[next++], write));
  };
  const width = Math.max(1, Math.min(keys.length, Math.floor(os.availableParallelism() / 2)));
  await Promise.all(Array.from({ length: width }, worker));
  return outcomes.sort((a, b) => (a.key < b.key ? -1 : 1));
}

function pruneResolutions(): void {
  const used = new Set(listPins().map((key) => readPin(key)?.resolution));
  for (const key of pinnedResolutions())
    if (!used.has(key)) fs.rmSync(path.join(pinDirectory, "resolutions", `${key}.json`));
}

function oracleTests(): string[] {
  const directory = path.join(root, "tests/tooling");
  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".test.ts"))
    .filter((name) =>
      fs.readFileSync(path.join(directory, name), "utf8").includes("./support/vue-tsc-oracle.ts"),
    )
    .sort()
    .map((name) => `tests/tooling/${name}`);
}

const [command, ...rest] = process.argv.slice(2);
if (command === "check" || command === "refresh") {
  const outcomes = await rerunAll(command === "refresh");
  const drifted = outcomes.filter((outcome) => outcome.drift.length > 0);
  for (const outcome of drifted)
    process.stdout.write(`drift ${outcome.key}:\n  ${outcome.drift.join("\n  ")}\n`);
  if (command === "refresh") {
    for (const outcome of drifted) {
      assert.ok(outcome.next);
      if (outcome.next.key !== outcome.key) removePin(outcome.key);
      writePin(outcome.next.key, outcome.next.pin);
    }
    pruneResolutions();
  }
  process.stdout.write(`${outcomes.length} vue-tsc oracle pins, ${drifted.length} drifted\n`);
  if (command === "check" && drifted.length > 0) process.exitCode = 1;
} else if (command === "record") {
  const all = rest.length === 0;
  const files = all ? oracleTests() : rest;
  const ledger = path.join(os.tmpdir(), `vue-tsc-oracle-ledger-${process.pid}.txt`);
  fs.writeFileSync(ledger, "");
  const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      VIZE_TEST_REQUIRE_TSGO: "1",
      VIZE_VUE_TSC_ORACLE: "record",
      VIZE_VUE_TSC_ORACLE_LEDGER: ledger,
    },
  });
  const recorded = new Set(fs.readFileSync(ledger, "utf8").split("\n").filter(Boolean));
  fs.rmSync(ledger);
  if (all && result.status === 0)
    for (const key of listPins()) if (!recorded.has(key)) removePin(key);
  pruneResolutions();
  process.stdout.write(`${recorded.size} vue-tsc oracle pins recorded\n`);
  process.exitCode = result.status ?? 1;
} else {
  process.stderr.write("usage: vue-tsc-oracle-pins.ts check | refresh | record [test files...]\n");
  process.exitCode = 2;
}
