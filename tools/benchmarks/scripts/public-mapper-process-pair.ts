/** Published versions, independent packages and balanced warm process cohorts. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  assertCleanProcess,
  checkPublicRole,
  referenceControls,
  sourceInputDigest,
} from "./public-mapper-process-check.ts";
import { publicMapperProcessFixture } from "./public-mapper-process-fixture.ts";
import {
  inputDigest,
  preparePublicProcessRoots,
  installPublicProcessRole,
  publishedVersion,
  publicProcessRounds,
  PUBLIC_PROCESS_PINS,
  writeProcessInputs,
} from "./public-mapper-process-install.ts";
import { observeMapperProcess, observePublicCommand } from "./public-mapper-process-observe.ts";
import {
  summarizePublicProcesses,
  processRoleOrder,
  publicProcessReport,
  type ProcessCohort,
} from "./public-mapper-process-report.ts";

async function main() {
  assert.equal(
    process.platform,
    "linux",
    "published process pairs currently measure Linux GNU time",
  );
  const { values } = parseArgs({
    options: Object.fromEntries(
      ["base", "head", "runs", "root", "out"].map((name) => [name, { type: "string" as const }]),
    ),
  });
  for (const name of ["base", "head", "root", "out"]) assert(values[name], `missing --${name}`);
  const versions = { base: publishedVersion(values.base!), head: publishedVersion(values.head!) };
  const rounds = publicProcessRounds(values.runs ?? "3");
  const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
  const { root, out } = preparePublicProcessRoots(values.root!, values.out!, repository);
  const revision = spawnSync("git", ["rev-parse", "HEAD"], { cwd: repository, encoding: "utf8" });
  assert.equal(revision.status, 0);
  const dirty = spawnSync(
    "git",
    [
      "status",
      "--porcelain=v1",
      "--",
      "tools/benchmarks/scripts/public-mapper-process-*.ts",
      "tools/benchmarks/scripts/typecheck-corpus-pair-parse.ts",
      "tools/benchmarks/scripts/typecheck-cold-pair-packets.ts",
      "tools/benchmarks/scripts/typecheck-command.mjs",
    ],
    { cwd: repository, encoding: "utf8" },
  );
  assert.equal(dirty.status, 0);
  assert.equal(dirty.stdout, "", "commit the measured driver before recording results");
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), JSON.stringify(value, null, 2) + "\n");
  const fixture = publicMapperProcessFixture();
  const digest = inputDigest(fixture.files);
  const metadata = {
    versions,
    rounds,
    measuredPassesPerRole: rounds * 2,
    sourceSha256: digest,
    driverRevision: revision.stdout.trim(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpus: cpus().length,
    cpuModel: cpus()[0]?.model,
    pins: PUBLIC_PROCESS_PINS,
    workload: {
      sfcs: fixture.sfcs,
      projects: fixture.projects.length,
      setup: fixture.setupCount,
      options: fixture.optionsCount,
      programSfcOccurrences: fixture.projects.reduce(
        (sum, project) => sum + project.sfcs.length,
        0,
      ),
    },
    scope: "owned size/style proxy; private corpus not reproduced",
    rssMeaning: "largest process RSS reported by GNU time; not simultaneous whole-tree RSS",
    wallMeaning: "sum of sequential host invocation wall times; packet writes excluded",
    qualificationCreditAdded: false,
  };
  write("inputs.json", {
    ...metadata,
    files: [...fixture.files].map(([file, text]) => ({ file, bytes: Buffer.byteLength(text) })),
  });
  writeProcessInputs(join(out, "source"), fixture.files);
  const directories = { base: join(root, "base"), head: join(root, "head") };
  const authority = {} as Record<
    "base" | "head",
    Awaited<ReturnType<typeof installPublicProcessRole>>
  >;
  const prerequisites = {} as Record<"base" | "head", ReturnType<typeof checkPublicRole>>;
  try {
    for (const role of ["base", "head"] as const) {
      writeProcessInputs(directories[role], fixture.files);
      try {
        authority[role] = await installPublicProcessRole(
          directories[role],
          out,
          role,
          versions[role],
        );
      } finally {
        // Keep lock/SRI evidence even when post-install validation fails.
        for (const file of ["package.json", "package-lock.json"]) {
          const source = join(directories[role], file);
          if (existsSync(source)) writeFileSync(join(out, `${role}-${file}`), readFileSync(source));
        }
      }
      const version = observePublicCommand(
        [join(directories[role], "node_modules/.bin/vize"), "--version"],
        directories[role],
        out,
        role,
        "version",
        "seed",
      );
      assert.equal(version.status, 0);
      assert(version.stdout.toString("utf8").includes(versions[role]));
    }
    write("authority.json", authority);
    const reference = referenceControls(directories.base, fixture.projects, out);
    write("reference.json", reference);
    for (const role of ["base", "head"] as const) {
      prerequisites[role] = checkPublicRole(
        directories[role],
        role,
        fixture.projects,
        out,
        reference,
      );
      assert.equal(sourceInputDigest(directories[role], fixture.files), digest);
      write(`prerequisites-${role}.json`, prerequisites[role]);
    }
    const cohorts: ProcessCohort[] = [];
    for (let round = 0; round < rounds; round++) {
      for (const role of processRoleOrder(round)) {
        const samples = [];
        for (const project of fixture.projects) {
          const observed = observeMapperProcess(
            join(directories[role], "node_modules/.bin/tsrs"),
            directories[role],
            project,
            out,
            role,
            `${round}-${role}-${project.id}`,
            "warm",
          );
          assertCleanProcess(observed);
          assert(observed.time);
          samples.push({
            project: project.id,
            wallMs: observed.wallMs,
            time: observed.time,
            packet: observed.packet,
            stats: observed.stats,
          });
        }
        assert.equal(sourceInputDigest(directories[role], fixture.files), digest);
        cohorts.push({
          round,
          role,
          samples,
          wallMs: samples.reduce((sum, sample) => sum + sample.wallMs, 0),
          cpuMs: samples.reduce(
            (sum, sample) => sum + (sample.time.userS + sample.time.sysS) * 1000,
            0,
          ),
        });
        write("cohorts.json", cohorts);
      }
    }
    const summaries = summarizePublicProcesses(cohorts, versions, rounds, fixture.projects.length);
    write("result.json", {
      ...metadata,
      authority,
      summaries,
      allPrerequisitesPassed: true,
      sourceRestored: true,
    });
    writeFileSync(
      join(out, "report.md"),
      publicProcessReport(summaries, metadata, digest, fixture.sfcs, fixture.projects.length),
    );
    console.log(JSON.stringify(summaries));
  } catch (error) {
    write("failure.json", { metadata, error: String(error), stack: (error as Error).stack });
    throw error;
  }
}

if (import.meta.main) await main();

export { publicProcessRounds } from "./public-mapper-process-install.ts";

export { processRoleOrder } from "./public-mapper-process-report.ts";
