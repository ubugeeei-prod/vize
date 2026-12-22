import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import type { NuxtPage } from "../nuxt-five-case/page.ts";
import {
  assertSourcesUnchanged,
  nativeImage,
  runProjectCommand,
} from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import { applyViteEdit, type ViteCombination } from "../vite-five-case/plan.ts";
import { link, type ViteProject, type ViteToolchain } from "../vite-five-case/project.ts";
import { capture, installPackage, PLAIN, portable } from "../vite-five-case/run.ts";
import type { Nuxt2Session } from "./dev.ts";
import {
  nuxt2Expectation,
  type Nuxt2Build,
  type Nuxt2Finding,
  type Nuxt2Observation,
} from "./expected.ts";
import { NUXT2_VUE_FIXTURES, nuxt2Combinations } from "./plan.ts";
import { isInside, lintConfig, writeNuxt2Project, type Nuxt2Compiled } from "./project.ts";

const module = (name: string) => path.join(import.meta.dirname, name);
const read = <Value>(file: string) => JSON.parse(readFileSync(file, "utf8")) as Value;
const lines = <Value>(file: string) =>
  readFileSync(file, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Value);

/** One project's runs, which must load the native image under test and no other. */
function runner(project: ViteProject, binary: string) {
  const report = path.join(project.workspace, "report.jsonl");
  const record = path.join(project.workspace, "native.jsonl");
  // webpack 4 hashes need the older provider on every supported Node.
  const options = `--openssl-legacy-provider --require ${JSON.stringify(module("native-record.cjs"))}`;
  const run = (args: string[]) =>
    runProjectCommand(args, project.root, {
      ...PLAIN,
      NUXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: options,
      V1_NUXT_REPORT: report,
      V1_NATIVE_RECORD: record,
    });
  const verifyImage = () => {
    const loaded = new Set(lines<string>(record).map((file) => realpathSync(file)));
    assert.deepEqual([...loaded], [binary], "Vize's lint ran on the image under test");
  };
  return { report, run, verifyImage };
}

/** A host error without its loaders' place in this checkout, and without its stack. */
const message = (text: string) =>
  text
    .replace(/\(from [^)]*?\/node_modules\//gu, "(from ")
    .split("\n")
    .filter((line) => !/^ {4}at /u.test(line))
    .join("\n");

interface Oxlint {
  diagnostics: {
    filename: string;
    code?: string;
    severity: string;
    message: string;
    labels: { span: { line: number; column: number; length: number } }[];
  }[];
}

/** One `nuxt build`, Vize's lint with the config it wrote, then the hydrated page. */
async function build(project: ViteProject, runtime: string, binary: string): Promise<Nuxt2Build> {
  const { report, run, verifyImage } = runner(project, binary);
  const { status, signal, stdout, stderr } = await run([
    path.join(project.root, "node_modules/nuxt/bin/nuxt.js"),
    "build",
  ]);
  assert.equal(signal, null);
  assert.ok(existsSync(report), stdout + stderr);
  const own = `${project.workspace.replaceAll("\\", "/")}/`;
  const bundles = lines<Nuxt2Compiled>(report)
    .map(({ name, errors, modules }) => ({
      name,
      errors: errors.map(message),
      modules: modules
        .map((file) => file.replaceAll("\\", "/"))
        .filter((file) => file.startsWith(own) && !/\?|\/(?:\.nuxt|node_modules)\//u.test(file))
        .toSorted(),
    }))
    .toSorted((left, right) => (left.name < right.name ? -1 : 1));

  // Oxlint reaches a linked folder of `src` by itself.
  const linked = existsSync(path.join(project.root, "src/components"));
  const inside = linked || isInside(path.join(project.root, "src"), project.probe);
  const lint = await run([
    path.join(project.root, "node_modules/oxlint-plugin-vize/bin/oxlint-vize"),
    "--config",
    lintConfig(project),
    "--format",
    "json",
    "src",
    ...(inside ? [] : [project.probe]),
  ]);
  assert.equal(lint.stderr, "");
  verifyImage();
  const findings = (JSON.parse(lint.stdout) as Oxlint).diagnostics.map(
    ({ filename, code, severity, message: text, labels }): Nuxt2Finding => ({
      file: filename.replaceAll("\\", "/"),
      code: code ?? null,
      severity,
      message: text,
      range: `${labels[0]!.span.line}:${labels[0]!.span.column}`,
      length: labels[0]!.span.length,
    }),
  );
  let page: NuxtPage | null = null;
  if (status === 0) {
    const file = path.join(project.workspace, "page.json");
    const shown = await run([module("page.ts"), runtime, project.root, file]);
    assert.deepEqual(shown, { status: 0, signal: null, stdout: "", stderr: "" }, stdout + stderr);
    page = read<NuxtPage>(file);
  }
  return portable(project, {
    status: status!,
    bundles,
    page,
    lint: { status: lint.status!, findings },
  });
}

async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  binary: string,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<Nuxt2Observation> {
  const expected = nuxt2Expectation(combination);
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const row = (name: string) =>
        expected.cases
          .find((item) => item.case === name)!
          .rows.find((item) => item.topology === topology)!;
      const project = (name: string) =>
        writeNuxt2Project(
          path.join(directory, combination.id, topology, name),
          toolchain,
          combination,
          topology,
          name === "boundary",
        );
      const builds = (["positive", "negative", "boundary"] as const).map((name) =>
        slot(async () => {
          const target = project(name);
          const { source } = row(name);
          if (name === "negative") writeFileSync(target.probe, source);
          const observed = await build(target, toolchain.runtime, binary);
          assertSourcesUnchanged(target.workspace, [
            { file: path.relative(target.workspace, target.probe), text: source },
          ]);
          row(name).observed = observed;
        }),
      );
      const live = slot(async () => {
        const target = project("live");
        const authored = readFileSync(target.probe, "utf8");
        const malformed = applyViteEdit(authored, row("malformed-edit").edit!);
        const broken = path.join(target.workspace, "malformed.vue");
        const output = path.join(target.workspace, "session.json");
        writeFileSync(broken, malformed);
        const { run, verifyImage } = runner(target, binary);
        const ran = await run([module("dev.ts"), target.root, target.probe, broken, output]);
        assert.equal(ran.status, 0, ran.stdout + ran.stderr);
        verifyImage();
        // The repair is the inverse edit, so the author's file is back.
        assert.equal(applyViteEdit(malformed, row("repair").edit!), authored);
        assert.equal(readFileSync(target.probe, "utf8"), authored);
        const { positive, malformed: refused, repaired } = read<Nuxt2Session>(output);
        assert.deepEqual(repaired, positive);
        row("malformed-edit").observed = portable(target, {
          ...refused,
          compiled: refused.compiled.map(({ name, errors }) => ({
            name,
            errors: errors.map(message),
          })),
        });
        row("repair").observed = portable(target, repaired);
      });
      await Promise.all([...builds, live]);
    }),
  );
  return expected;
}

/** The packages of the checkout that a Nuxt 2 project gets, module first. */
const PACKAGES = {
  "@vizejs/nuxt": "npm/framework/nuxt",
  "@vizejs/vite-plugin": "npm/builder/vite",
  "oxlint-plugin-vize": "npm/linter/oxlint",
};

/** The lint plugin runs from its `bin` and takes the native package beside it. */
function installLint(checkout: string, runtime: string): void {
  const installed = path.join(runtime, "node_modules/oxlint-plugin-vize");
  cpSync(path.join(checkout, PACKAGES["oxlint-plugin-vize"], "bin"), path.join(installed, "bin"), {
    recursive: true,
  });
  const native = path.join(runtime, "node_modules/@vizejs/native");
  if (!existsSync(native))
    link(
      realpathSync(path.join(checkout, "npm/framework/nuxt/node_modules/@vizejs/native")),
      native,
    );
}

/** argv: <checkout> <installed workspace> <output> [platform package] [combination] */
async function main(): Promise<void> {
  const [checkout, workspace, output, platformPackage, only] = process.argv.slice(2);
  assert.ok(checkout && workspace && output);
  const toolchains = new Map(
    Object.entries(NUXT2_VUE_FIXTURES).map(([vue, fixture]) => {
      const runtime = path.join(workspace, fixture);
      for (const [name, directory] of Object.entries(PACKAGES).toReversed())
        installPackage(path.join(checkout, directory), name, runtime);
      installLint(checkout, runtime);
      return [vue, { runtime, plugin: path.join(runtime, "node_modules/@vizejs/nuxt") }];
    }),
  );
  await capture("nuxt2", output, toolchains.values(), platformPackage, (_token, directory, slot) =>
    Promise.all(
      nuxt2Combinations(buildV1SupportMatrix())
        .filter(({ id }) => !only || id === only)
        .map((combination) => {
          const toolchain = toolchains.get(combination.vue)!;
          const { binary } = nativeImage(
            path.join(toolchain.plugin, "package.json"),
            platformPackage,
          );
          return observe(combination, toolchain, binary, directory, slot);
        }),
    ),
  );
}

if (isEntrypoint(import.meta.url)) await main();
