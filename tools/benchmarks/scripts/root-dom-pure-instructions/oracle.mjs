import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [mode, source, output] = process.argv.slice(2);
assert(["plan", "assemble"].includes(mode));
const root = fs.realpathSync(source);
const imported = (name) => import(pathToFileURL(path.join(root, "tools/benchmarks/scripts", name)));
const suitesModule = await imported("instruction-counts-suites.mjs");
const lib = await imported("instruction-counts-lib.mjs");
const transition = await imported("instruction-methodology-transition.mjs");
const registry = lib.loadRegistry(path.join(root, "docs/davinci/plan/budgets.toml"));
const budgets = lib.loadBudgets(path.join(root, "docs/davinci/plan/instruction-budgets.toml"), registry);
const suites = suitesModule.levelInstructionSuites(root).map(([pkg, bench]) => ({
  pkg, bench, source: suitesModule.instructionSuiteSource(root, [pkg, bench]),
}));
assert.equal(suites.length, 13);
assert.equal(registry.size, 104);
transition.verifyRepositoryInstructionBudgets({ methodology: { rustc: "rustc 1.100.0 (0ef1bc386 2026-11-09)" } }, root);

if (mode === "plan") {
  console.log(JSON.stringify({ suites, registry: [...registry], budgets,
    guestEnvironment: lib.GUEST_ENVIRONMENT, sourceDateEpoch: lib.BUILD_SOURCE_DATE_EPOCH }));
} else {
  const report = JSON.parse(fs.readFileSync(path.join(output, "report-before.json"), "utf8"));
  report.runs = [];
  for (let repetition = 1; repetition <= 3; repetition++) {
    const directory = path.join(output, `run-${repetition}`);
    const rows = {};
    let zero = 0;
    for (const suite of suites) {
      let suiteZero = 0;
      const prefix = `${suite.pkg}-${suite.bench}.callgrind`;
      const stderr = fs.readFileSync(path.join(directory, prefix + ".stderr"), "utf8");
      lib.validateAllocatorSetup(stderr);
      const identities = lib.parseIdentities(stderr);
      const dumps = new Map();
      for (const file of fs.readdirSync(directory).filter((name) =>
        name === prefix || (name.startsWith(prefix + ".") && /\.\d+$/u.test(name)))) {
        const text = fs.readFileSync(path.join(directory, file), "utf8");
        const dump = lib.parseCallgrind(text);
        if (!dump) {
          assert.match(text, /^desc: Trigger: Program termination$/mu);
          assert.match(text, /^totals: 0$/mu);
          zero++;
          suiteZero++;
          continue;
        }
        assert(!dumps.has(dump.bench_id));
        dumps.set(dump.bench_id, dump.instructions);
      }
      assert.equal(suiteZero, 1, `${prefix}: exactly one final zero dump per guest`);
      lib.reconcile(new Set(dumps.keys()), new Set(identities.keys()), prefix);
      const pid = /^==(\d+)== Callgrind,/mu.exec(stderr)?.[1];
      assert(pid);
      const collected = [...stderr.matchAll(/^==(\d+)== Collected :\s+(\d+)\s*$/gmu)];
      assert.deepEqual(collected.filter((row) => row[1] === pid).map((row) => Number(row[2])),
        [[...dumps.values()].reduce((sum, value) => sum + value, 0)]);
      assert(collected.filter((row) => row[1] !== pid).every((row) => Number(row[2]) === 0));
      for (const [id, identity] of identities) {
        assert(!Object.hasOwn(rows, id));
        rows[id] = { fixture: identity.fixture,
          fixture_sha256: lib.fixtureDigest(root, identity.fixture, suite.source),
          instructions: dumps.get(id), window: identity.window };
      }
    }
    assert.equal(zero, 13);
    lib.reconcile(new Set(Object.keys(rows)), registry, `run ${repetition}`);
    report.runs.push(rows);
    fs.writeFileSync(path.join(output, `run-${repetition}.json`), JSON.stringify(rows, null, 2) + "\n");
  }
  // Publish original full evidence before the original deterministic validator.
  fs.writeFileSync(path.join(output, "measurement.json"), JSON.stringify(report, null, 2) + "\n");
  lib.validateMeasurement(report, registry);
  fs.writeFileSync(path.join(output, "measured-budgets.toml"), lib.baselineToml(report));
  console.log(JSON.stringify({ rows: registry.size, repetitions: 3, positiveWindows: 312,
    zeroDumps: 39, processCollectedReceipts: 39, originalValidatorPassed: true }));
}
