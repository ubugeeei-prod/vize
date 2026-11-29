import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { readToolingProgram } from "./support/program-path.ts";

import {
  requireHostIdentity,
  runColdHost,
} from "../../tools/benchmarks/scripts/content-mapper-replay-host-run.ts";

function scratch(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "mapper-host-cold-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function namedHostProgram(
  dir: string,
  name: string,
  values: Readonly<Record<string, unknown>> = {},
): string {
  const file = join(mkdtempSync(join(dir, "child-program-")), name);
  writeFileSync(
    file,
    readToolingProgram("process/content-mapper-replay-host-run/" + name + ".in", values),
  );
  return file;
}

const statistics = "Files: 1\nTotal time: 0.010s\n";

test("each real child starts with empty cache roots and cannot reuse the previous sample", (t) => {
  const dir = scratch(t);
  const project = join(dir, "project");
  mkdirSync(project);
  const inherited = process.env.NODE_COMPILE_CACHE;
  process.env.NODE_COMPILE_CACHE = join(dir, "inherited-cache");
  t.after(() => {
    if (inherited === undefined) delete process.env.NODE_COMPILE_CACHE;
    else process.env.NODE_COMPILE_CACHE = inherited;
  });
  const script = namedHostProgram(dir, "empty-caches.cjs", {
    STATISTICS: JSON.stringify(statistics),
  });
  const first = runColdHost(process.execPath, [script], project, join(dir, "evidence"), project);
  const second = runColdHost(process.execPath, [script], project, join(dir, "evidence"), project);
  assert.notEqual(first.receipt, second.receipt);
  requireHostIdentity(second.identity, first.identity);
  for (const sample of [first, second]) {
    const receipt = JSON.parse(readFileSync(sample.receipt, "utf8"));
    assert.equal(receipt.cache.initialFiles, 0);
    assert.deepEqual(receipt.cache.finalFiles, { canon: 1, cache: 1, tmp: 1 });
    assert.equal(receipt.cache.osPageCacheEvicted, false);
    assert.equal(receipt.cache.physicalCorpus, realpathSync(project));
    assert.equal(receipt.cache.receiverCacheUseObserved, false);
    assert.ok(Number.isFinite(sample.wallMs) && sample.wallMs > 0);
    assert.equal("wallMs" in receipt, false, "raw receipts do not admit a failed cohort's timing");
    assert.equal(readFileSync(join(sample.receipt, "..", "stdout.txt"), "utf8"), statistics);
  }
});

test("exact diagnostics, locations and status must stay stable under the same host", (t) => {
  const dir = scratch(t);
  const project = join(dir, "project");
  mkdirSync(project);
  const sample = (diagnostic: string, status = 1) =>
    runColdHost(
      process.execPath,
      [
        namedHostProgram(dir, "diagnostic.cjs", {
          OUTPUT: JSON.stringify(diagnostic + statistics),
          STATUS: status,
        }),
      ],
      project,
      join(dir, "evidence"),
      project,
    );
  const diagnostic =
    "App.vue(1,2): error TS2322: Type 'string' is not assignable to type 'number'.\n";
  const original = sample(diagnostic);
  requireHostIdentity(sample(diagnostic).identity, original.identity);
  for (const changed of [
    sample(diagnostic.replace("(1,2)", "(1,3)")),
    sample(diagnostic.replace("'number'", "'boolean'")),
    sample(diagnostic, 2),
  ]) {
    assert.throws(
      () => requireHostIdentity(changed.identity, original.identity),
      /timing withheld/,
    );
  }
  assert.throws(
    () => requireHostIdentity(sample("", 0).identity, original.identity),
    /timing withheld/,
  );
});

test("a crashed or malformed host retains its output and cannot produce an admitted sample", (t) => {
  const dir = scratch(t);
  const project = join(dir, "project");
  mkdirSync(project);
  const evidence = join(dir, "evidence");
  for (const script of [
    namedHostProgram(dir, "status-seventy.cjs", { STATISTICS: JSON.stringify(statistics) }),
    namedHostProgram(dir, "unrecognized-output.cjs"),
    namedHostProgram(dir, "fatal-warning.cjs", { STATISTICS: JSON.stringify(statistics) }),
  ]) {
    assert.throws(
      () => runColdHost(process.execPath, [script], project, evidence, project),
      /timing withheld/,
    );
  }
  for (const name of readdirSync(evidence)) {
    const root = join(evidence, name);
    const receipt = JSON.parse(readFileSync(join(root, "receipt.json"), "utf8"));
    assert.equal("identity" in receipt, false);
    assert.equal("wallMs" in receipt, false);
    assert.ok(readFileSync(join(root, "stdout.txt"), "utf8").length > 0);
  }
});

test("physical cache bounds reject equality, nested and symlinked corpus paths before spawning", (t) => {
  const dir = scratch(t);
  const work = join(dir, "work");
  const project = join(work, "demo");
  mkdirSync(project, { recursive: true });
  const marker = join(dir, "child-ran");
  const script = namedHostProgram(dir, "mark-child-ran.cjs", {
    MARKER: JSON.stringify(marker),
    STATISTICS: JSON.stringify(statistics),
  });
  const rejected = [work, project, join(work, "shared", "uncreated", "cache")];
  if (process.platform !== "win32") {
    const alias = join(dir, "evidence-alias");
    symlinkSync(work, alias, "dir");
    rejected.push(join(alias, "uncreated", "cache"));
    const dangling = join(dir, "dangling-evidence");
    symlinkSync(join(work, "not-created"), dangling, "dir");
    assert.throws(
      () => runColdHost(process.execPath, [script], project, join(dangling, "deeper"), work),
      /unresolved symbolic link in cache evidence; timing withheld/,
    );
    assert.equal(existsSync(join(work, "not-created")), false);
    assert.equal(existsSync(marker), false);
  }
  for (const evidence of rejected) {
    assert.throws(
      () => runColdHost(process.execPath, [script], project, evidence, work),
      /outside the physical corpus root; timing withheld/,
    );
    assert.equal(
      existsSync(marker),
      false,
      "invalid storage must be rejected before the child runs",
    );
  }
  assert.equal(existsSync(join(work, "shared")), false, "reject before creating nested evidence");
  const external = join(dir, "work-sibling", "new", "evidence");
  const accepted = runColdHost(process.execPath, [script], project, external, work);
  const receipt = JSON.parse(readFileSync(accepted.receipt, "utf8"));
  assert.equal(receipt.cache.physicalCorpus, realpathSync(work));
  assert.equal(receipt.cache.physicalProject, realpathSync(project));
  for (const path of Object.values(receipt.cache.directories) as string[]) {
    assert.ok(relative(realpathSync(work), realpathSync(path)).startsWith(`..${sep}`));
  }
  assert.equal(readFileSync(marker, "utf8"), "ran");
  assert.throws(
    () => runColdHost(process.execPath, [script], dir, external, work),
    /host project must be inside the bound physical corpus root/,
  );
});

test(
  "the host program withholds stale summaries when a later mapper changes diagnostics",
  { skip: process.platform === "win32" },
  (t) => {
    const dir = scratch(t);
    const work = join(dir, "work");
    const project = join(work, "demo");
    const packageRoot = join(project, "node_modules", "vize");
    mkdirSync(packageRoot, { recursive: true });
    const manifest = join(packageRoot, "package.json");
    const original = JSON.stringify({
      typescript: { contentMapper: { exec: ["original-mapper"] } },
    });
    writeFileSync(manifest, original);
    const mode = join(dir, "mode");
    writeFileSync(mode, "same");
    const host = join(dir, "fake-host.cjs");
    writeFileSync(
      host,
      readToolingProgram("process/content-mapper-replay-host-run/fake-host.cjs.in", {
        NODE: process.execPath,
        MANIFEST: JSON.stringify(manifest),
        MODE: JSON.stringify(mode),
        END: "",
      }),
    );
    chmodSync(host, 0o755);
    const out = join(dir, "out");
    const program = fileURLToPath(
      new URL("../../tools/benchmarks/scripts/content-mapper-replay-hosts.ts", import.meta.url),
    );
    const run = (output = out, runs = "2") =>
      spawnSync(
        process.execPath,
        [
          program,
          "--work",
          work,
          "--corpora",
          "demo",
          "--hosts",
          "tsc",
          "--tsc",
          host,
          "--mapper",
          "base=/mapper/base",
          "--mapper",
          "head=/mapper/head",
          "--runs",
          runs,
          "--out",
          output,
        ],
        { encoding: "utf8" },
      );
    const passing = run();
    assert.equal(passing.status, 0, passing.stderr);
    assert.equal(JSON.parse(readFileSync(join(out, "hosts.json"), "utf8")).length, 2);
    assert.equal(readFileSync(manifest, "utf8"), original);
    const inside = join(work, "results");
    const rejected = run(inside);
    assert.equal(rejected.status, 1);
    assert.match(rejected.stderr, /outside the physical corpus root; timing withheld/);
    assert.equal(existsSync(join(inside, "host-samples")), false);
    assert.equal(existsSync(join(inside, "hosts.json")), false);
    assert.equal(readFileSync(manifest, "utf8"), original);
    const invalidRuns = run(out, "0");
    assert.equal(invalidRuns.status, 1);
    assert.match(invalidRuns.stderr, /--runs must be a positive integer/);
    assert.equal(existsSync(join(out, "hosts.json")), false);
    assert.equal(existsSync(join(out, "hosts.md")), false);
    assert.equal(readFileSync(manifest, "utf8"), original);
    const replayed = run();
    assert.equal(replayed.status, 0, replayed.stderr);
    assert.equal(existsSync(join(out, "hosts.json")), true);
    writeFileSync(mode, "changed");
    const failing = run();
    assert.equal(failing.status, 1);
    assert.match(failing.stderr, /diagnostic fingerprint changed; timing withheld/);
    assert.equal(existsSync(join(out, "hosts.json")), false);
    assert.equal(existsSync(join(out, "hosts.md")), false);
    assert.equal(readFileSync(manifest, "utf8"), original);
  },
);
