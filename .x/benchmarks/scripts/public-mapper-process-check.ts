/** Establish reference errors, real program coverage and repaired input before timing. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  assertProcessCoverage,
  negativeProcessSource,
  PROCESS_CONTROL_KINDS,
} from "./public-mapper-process-controls.ts";
import type { MapperProcessProject } from "./public-mapper-process-fixture.ts";
import { inputDigest } from "./public-mapper-process-install.ts";
import {
  observeMapperProcess,
  mapperProcessEnvironment,
  observePublicCommand,
  projectDiagnostics,
} from "./public-mapper-process-observe.ts";
import { parseHostRun } from "./typecheck-corpus-pair-parse.ts";

export const sourceInputDigest = (root: string, files: Map<string, string>) =>
  inputDigest(
    new Map([...files.keys()].map((file) => [file, readFileSync(join(root, file), "utf8")])),
  );

export function assertCleanProcess(result: {
  status: number;
  stderr: Buffer;
  diagnostics: unknown[];
}) {
  assert.equal(result.status, 0, "clean workload failed; timing is inadmissible");
  assert.equal(result.stderr.length, 0, "unexpected host stderr");
  assert.deepEqual(result.diagnostics, [], "clean workload acquired diagnostics");
}

export function referenceControls(root: string, projects: MapperProcessProject[], out: string) {
  const executable = join(root, "node_modules/vue-tsc/bin/vue-tsc.js");
  const run = (project: MapperProcessProject | undefined, tag: string) => {
    const directory = project ? join(root, dirname(project.config)) : root;
    const config = project ? join(root, project.primaryConfig) : join(root, "tsconfig.json");
    const observed = observePublicCommand(
      [
        process.execPath,
        executable,
        "--noEmit",
        "--pretty",
        "false",
        "--extendedDiagnostics",
        "-p",
        config,
      ],
      directory,
      out,
      "reference",
      tag,
      "seed",
      false,
      { ...process.env, NODE_OPTIONS: "--max-old-space-size=16384" },
    );
    const parsed = parseHostRun(
      {
        status: observed.status,
        stdout: observed.stdout.toString("utf8"),
        stderr: observed.stderr.toString("utf8"),
      },
      directory,
    );
    return { ...observed, diagnostics: projectDiagnostics(parsed.diagnostics, directory, root) };
  };
  const positive = run(undefined, "positive-all-sfcs");
  assertCleanProcess(positive);
  const records = [];
  for (const index of [0, 2, 11]) {
    const project = projects[index]!;
    const file = project.local.at(-1)!;
    const path = join(root, file);
    const original = readFileSync(path, "utf8");
    try {
      for (const kind of PROCESS_CONTROL_KINDS) {
        writeFileSync(path, negativeProcessSource(original, kind));
        const observed = run(project, `${project.id}-${kind}`);
        assert.equal(observed.status, 2);
        assert.equal(observed.stderr.length, 0);
        assert.equal(observed.diagnostics.length, 1);
        assert.equal(observed.diagnostics[0]![0], file);
        assert.equal(observed.diagnostics[0]![4], kind === "template" ? "TS2339" : "TS2322");
        records.push({
          project: project.id,
          file,
          kind,
          diagnostics: observed.diagnostics,
          packet: observed.packet,
        });
      }
    } finally {
      writeFileSync(path, original);
    }
    assertCleanProcess(run(project, `${project.id}-repair`));
  }
  return { positive: positive.packet, records };
}

export function checkPublicRole(
  root: string,
  build: string,
  projects: MapperProcessProject[],
  out: string,
  reference: ReturnType<typeof referenceControls>,
) {
  const executable = join(root, "node_modules/.bin/tsrs");
  const controls = [];
  for (const control of reference.records) {
    const project = projects.find((value) => value.id === control.project)!;
    const file = join(root, control.file);
    const original = readFileSync(file, "utf8");
    try {
      writeFileSync(file, negativeProcessSource(original, control.kind));
      const observed = observeMapperProcess(
        executable,
        root,
        project,
        out,
        build,
        `${project.id}-${control.kind}`,
        "seed",
      );
      assert.equal(observed.status, 2);
      assert.equal(observed.stderr.length, 0);
      assert.deepEqual(
        observed.diagnostics,
        control.diagnostics,
        "reference diagnostic packet changed",
      );
      controls.push({
        project: project.id,
        kind: control.kind,
        diagnostics: observed.diagnostics,
        packet: observed.packet,
      });
    } finally {
      writeFileSync(file, original);
    }
    assertCleanProcess(
      observeMapperProcess(executable, root, project, out, build, `${project.id}-repair`, "seed"),
    );
  }
  const coverage = [];
  for (const project of projects) {
    const directory = join(root, dirname(project.config));
    const command = [
      executable,
      "--runExternalCode",
      "--noEmit",
      "--listFilesOnly",
      "--pretty",
      "false",
      "-p",
      join(root, project.config),
    ];
    const observed = observePublicCommand(
      command,
      directory,
      out,
      build,
      `${project.id}-coverage`,
      "seed",
      false,
      mapperProcessEnvironment(root),
    );
    assert.equal(observed.status, 0);
    assert.equal(observed.stderr.length, 0);
    coverage.push({
      project: project.id,
      ...assertProcessCoverage(observed.stdout.toString("utf8"), directory, root, project.sfcs),
      packet: observed.packet,
    });
    assertCleanProcess(
      observeMapperProcess(
        executable,
        root,
        project,
        out,
        build,
        `${project.id}-warm-seed`,
        "seed",
      ),
    );
  }
  return { controls, coverage };
}
