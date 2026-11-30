import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, renameSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readAndValidateDependencyPreparation } from "../../tools/support/compat/fixtures/typecheck-divergence-provenance.mjs";
import { typecheckWorkingDirectory } from "../../tools/support/compat/fixtures/typecheck-working-directory.ts";
import { materializeBaselineProject } from "../../tools/support/compat/fixtures/typecheck-baseline-project.ts";
import * as divergence from "./_helpers/typecheck-divergence-report-fixture.ts";
import {
  artifactPath,
  cleanup,
  commit,
  commitSha,
  git,
  packageManagers,
  run,
  setup,
  writeJson,
} from "./support/typecheck-dependency-prepare-fixture.ts";

test("nested performance projects install and authenticate their own immutable package root", () => {
  for (const manager of packageManagers) {
    const fixture = setup(manager);
    try {
      const directory = join(fixture.fixtureRoot, "frontend");
      mkdirSync(directory);
      for (const name of ["package.json", "tsconfig.json", "src", manager.lockfile])
        renameSync(join(fixture.fixtureRoot, name), join(directory, name));
      const project = {
        ...fixture.project,
        tsconfig: "frontend/tsconfig.json",
        vueGlobs: ["frontend/src/**/*.vue"],
        typecheckPerformance: {
          ...fixture.project.typecheckPerformance,
          workingDirectory: "frontend",
        },
      };
      // An unrelated root lockfile cannot supply dependency custody for this app.
      writeFileSync(join(fixture.fixtureRoot, manager.lockfile), "unrelated root lockfile\n");
      writeJson(fixture.registryPath, { projects: [project] });
      git(fixture.fixtureRoot, ["add", "-A"]);
      commit(fixture.fixtureRoot, "configure nested performance target");
      const result = run(fixture);
      assert.equal(result.status, 0, result.stderr);
      const artifact = JSON.parse(readFileSync(artifactPath(fixture), "utf8"));
      const lockfile = readFileSync(join(directory, manager.lockfile));
      assert.equal(artifact.version, 4);
      assert.equal(artifact.workingDirectory, "frontend");
      assert.deepEqual(artifact.lockfile, {
        path: manager.lockfile,
        sizeBytes: lockfile.byteLength,
        sha256: createHash("sha256").update(lockfile).digest("hex"),
      });
      assert.equal(JSON.parse(readFileSync(fixture.invocationPath, "utf8")).cwd, directory);
      const read = () =>
        readAndValidateDependencyPreparation({
          reportDir: fixture.outputDir,
          project,
          fixtureRoot: fixture.fixtureRoot,
          commitSha,
        });
      const admitted = read();
      assert.equal(admitted.version, 2);
      assert.equal(admitted.workingDirectory, "frontend");
      assert.deepEqual(admitted.lockfile, artifact.lockfile);
      writeJson(artifactPath(fixture), { ...artifact, workingDirectory: "." });
      assert.throws(read, /working directory evidence is invalid/u);
      const { workingDirectory: _directory, ...old } = artifact;
      writeJson(artifactPath(fixture), { ...old, version: 3 });
      assert.throws(read, /preparation evidence/u);
      const bytes = readFileSync(join(fixture.fixtureRoot, manager.lockfile));
      writeJson(artifactPath(fixture), {
        ...artifact,
        lockfile: {
          path: manager.lockfile,
          sizeBytes: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        },
      });
      assert.throws(read, /lockfile evidence is invalid/u);
    } finally {
      cleanup(fixture);
    }
  }
});

test("a package working directory cannot escape its fixture or change path syntax by host", () => {
  const fixture = setup();
  try {
    mkdirSync(join(fixture.fixtureRoot, "frontend"));
    const project = (workingDirectory: unknown) => ({
      ...fixture.project,
      typecheckPerformance: { ...fixture.project.typecheckPerformance, workingDirectory },
    });
    assert.equal(
      typecheckWorkingDirectory(fixture.project, fixture.fixtureRoot),
      fixture.fixtureRoot,
    );
    assert.equal(typecheckWorkingDirectory(project("."), fixture.fixtureRoot), fixture.fixtureRoot);
    assert.equal(
      typecheckWorkingDirectory(project("frontend"), fixture.fixtureRoot),
      join(fixture.fixtureRoot, "frontend"),
    );
    for (const directory of [
      "",
      "/tmp",
      "../outside",
      "frontend/..",
      "./frontend",
      "frontend/",
      "frontend//src",
      "C:/frontend",
      "frontend\\src",
      "front\0end",
      false,
    ])
      assert.throws(
        () => typecheckWorkingDirectory(project(directory), fixture.fixtureRoot),
        /workingDirectory/u,
      );
    if (process.platform !== "win32") {
      symlinkSync(fixture.fakeDir, join(fixture.fixtureRoot, "outside"));
      assert.throws(
        () => typecheckWorkingDirectory(project("outside"), fixture.fixtureRoot),
        /workingDirectory/u,
      );
    }
  } finally {
    cleanup(fixture);
  }
});

test("nested baselines pin the application's Vue instead of a root package", () => {
  const fixture = setup();
  try {
    const directory = join(fixture.fixtureRoot, "frontend");
    mkdirSync(directory);
    writeJson(join(directory, "tsconfig.json"), {});
    for (const root of [fixture.fixtureRoot, directory]) {
      for (const name of ["vue", "@vue/runtime-core", "@vue/runtime-dom"]) {
        const packageRoot = join(root, "node_modules", name);
        mkdirSync(packageRoot, { recursive: true });
        writeJson(join(packageRoot, "package.json"), { name });
      }
    }
    const project = {
      ...fixture.project,
      typecheckPerformance: {
        ...fixture.project.typecheckPerformance,
        workingDirectory: "frontend",
        baseline: { tsconfig: "frontend/tsconfig.json" },
      },
    };
    const result = materializeBaselineProject(fixture.fixtureRoot, fixture.outputDir, project, {
      fileCount: 1,
      files: [{ file: "src/App.vue" }],
    });
    const config = JSON.parse(result.source);
    assert.deepEqual(config.compilerOptions.paths, {
      vue: ["../node_modules/vue"],
      "vue/*": ["../node_modules/vue/*"],
      "@vue/runtime-core": ["../node_modules/@vue/runtime-core"],
      "@vue/runtime-core/*": ["../node_modules/@vue/runtime-core/*"],
      "@vue/runtime-dom": ["../node_modules/@vue/runtime-dom"],
      "@vue/runtime-dom/*": ["../node_modules/@vue/runtime-dom/*"],
    });
  } finally {
    cleanup(fixture);
  }
});

test(
  "the CI Rust reporter authenticates nested receipts and rejects root custody replay",
  { skip: process.platform !== "linux" },
  () => {
    const fixture = divergence.setup();
    try {
      const directory = join(fixture.fixtureRoot, "frontend");
      mkdirSync(directory);
      renameSync(join(fixture.fixtureRoot, "pnpm-lock.yaml"), join(directory, "pnpm-lock.yaml"));
      writeFileSync(join(fixture.fixtureRoot, "pnpm-lock.yaml"), "unrelated root lockfile\n");
      divergence.updateJson(fixture.registryPath, (registry) => {
        registry.projects[0].typecheckPerformance.workingDirectory = "frontend";
      });
      const receiptPath = join(fixture.reportDir, "fixture-typecheck-dependencies.json");
      const receipt = {
        ...divergence.readJson(receiptPath),
        version: 4,
        workingDirectory: "frontend",
      };
      writeJson(receiptPath, receipt);
      const result = divergence.run(fixture);
      assert.equal(result.status, 0, result.stderr);
      const admitted = divergence.readJson(
        join(fixture.reportDir, "fixture-typecheck-divergence.json"),
      );
      assert.equal(admitted.preparation.version, 2);
      assert.equal(admitted.preparation.workingDirectory, "frontend");
      assert.equal(admitted.mutationOracle.passed, true);
      for (const [changed, message] of [
        [{ ...receipt, workingDirectory: "." }, /working directory evidence is invalid/u],
        [{ ...receipt, version: 3 }, /preparation identity is invalid/u],
        [
          { ...receipt, lockfile: { ...receipt.lockfile, sha256: "0".repeat(64) } },
          /lockfile evidence is invalid/u,
        ],
      ] as const) {
        writeJson(receiptPath, changed);
        const rejected = divergence.run(fixture);
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, message);
      }
      for (const workingDirectory of [
        "../outside",
        "frontend/../frontend",
        "C:/frontend",
        "frontend\\src",
        false,
      ]) {
        divergence.updateJson(fixture.registryPath, (registry) => {
          registry.projects[0].typecheckPerformance.workingDirectory = workingDirectory;
        });
        const rejected = divergence.run(fixture);
        assert.notEqual(rejected.status, 0);
        assert.match(rejected.stderr, /workingDirectory/u);
      }
    } finally {
      divergence.cleanup(fixture);
    }
  },
);
