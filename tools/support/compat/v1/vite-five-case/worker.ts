import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { isEntrypoint } from "../../../command-runtime.ts";
import { nativeLibc } from "../native-libc.ts";
import type { ProjectCapture } from "../project-five-case-receipts.ts";
import {
  assertSourcesUnchanged,
  nativeImage,
  runProjectCommand,
} from "../project-five-case-worker.ts";
import { buildV1SupportMatrix, V1_TOPOLOGIES } from "../support-matrix.ts";
import {
  VITE_SCOPE,
  VITE_WORKSPACE,
  viteExpectation,
  type ViteBuild,
  type ViteMalformed,
  type ViteObservation,
  type ViteRepaired,
} from "./expected.ts";
import type { ViteHost } from "./hosts.ts";
import type { VitePage } from "./page.ts";
import {
  applyViteEdit,
  VITE_VUE_FIXTURES,
  viteCombinations,
  type ViteCombination,
  type ViteTopology,
} from "./plan.ts";
import { writeViteProject, type ViteProject, type ViteToolchain } from "./project.ts";
import type { ViteSession } from "./session.ts";

/** Babel colours the frame in its message on a CI host, and in no other pipe. */
const PLAIN = { NO_COLOR: "1", FORCE_COLOR: "0" };

const module = (name: string) => path.join(import.meta.dirname, name);
const read = <Value>(file: string) => JSON.parse(readFileSync(file, "utf8")) as Value;

/**
 * Drops what differs between two correct runs: the project's directory and the
 * scope id hashed from it. A run must use one scope id throughout.
 */
function portable<Value>(project: ViteProject, value: Value): Value {
  const text = JSON.stringify(value)
    .replaceAll(JSON.stringify(project.workspace).slice(1, -1), VITE_WORKSPACE)
    .replaceAll("/@fs/<workspace>", "/@fs<workspace>");
  const scopes = new Set(text.match(/data-v-[0-9a-f]{8}/gu));
  assert.ok(scopes.size <= 1, `one component, one scope: ${[...scopes].join(", ")}`);
  return JSON.parse(text.replaceAll(/data-v-[0-9a-f]{8}/gu, VITE_SCOPE)) as Value;
}

const withoutStack = (message: string) =>
  message
    .split("\n")
    .filter((line) => !/^ {4}at /u.test(line))
    .join("\n");

/** One `vite build`, then the built page itself in a DOM. */
async function build(project: ViteProject, runtime: string, token: string): Promise<ViteBuild> {
  const report = path.join(project.workspace, "report.json");
  const { status, signal } = await runProjectCommand(
    [path.join(project.root, "node_modules/vite/bin/vite.js"), "build"],
    project.root,
    { ...PLAIN, V1_VITE_REPORT: report },
  );
  assert.equal(signal, null);
  const seen = read<{ token: string; error?: string; files: string[]; modules: string[] }>(report);
  assert.equal(seen.token, token, "the build compiled with the image under test");
  if (seen.error !== undefined)
    return portable(project, {
      status: status!,
      output: null,
      error: withoutStack(seen.error),
    });
  const dist = path.join(project.root, "dist");
  const page = path.join(project.workspace, "page.json");
  const run = await runProjectCommand(
    [module("page.ts"), runtime, path.join(dist, "app.js"), page],
    project.root,
  );
  assert.deepEqual(run, { status: 0, signal: null, stdout: "", stderr: "" });
  const owned = seen.modules
    .filter((id) => id.startsWith(project.workspace) && !id.includes("?"))
    .map((id) => id.replaceAll("\\", "/"));
  return portable(project, {
    status: status!,
    output: {
      files: seen.files,
      modules: owned,
      css: seen.files.includes("index.css")
        ? readFileSync(path.join(dist, "index.css"), "utf8").trimEnd()
        : null,
      page: read<VitePage>(page),
    },
    error: null,
  });
}

/**
 * Everything but the HMR kind, which the repair rightly changes. Vue 2.7 says it
 * with one more export, which also renames a local and moves the source map.
 */
const served = (code: string | null, host: ViteHost | null) =>
  host === "vue2"
    ? code
        ?.replace(/^export const _rerender_only = true;?\n/mu, "")
        .replace("_rerender_only: _rerender_only2", "_rerender_only")
        .replace("(_rerender_only2)", "(_rerender_only)")
        .replace(/\n\/\/# sourceMappingURL=data:\S+\s*$/u, "")
        .trimEnd()
    : code?.replace(/__hmrUpdateType = "[a-z-]+"/u, '__hmrUpdateType = "<kind>"');

async function session(
  project: ViteProject,
  malformed: string,
  host: ViteHost | null,
): Promise<{ malformed: ViteMalformed; repaired: ViteRepaired }> {
  const broken = path.join(project.workspace, "malformed.vue");
  const output = path.join(project.workspace, "session.json");
  writeFileSync(broken, malformed);
  const run = await runProjectCommand(
    [module("session.ts"), project.root, project.probe, broken, output],
    project.root,
    PLAIN,
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const observed = read<ViteSession>(output);
  assert.equal(observed.positive.status, 200);
  return portable(project, {
    malformed: observed.malformed,
    repaired: {
      message: observed.repaired.message,
      status: observed.repaired.served.status,
      restored:
        served(observed.repaired.served.code, host) === served(observed.positive.code, host),
    },
  });
}

async function observe(
  combination: ViteCombination,
  toolchain: ViteToolchain,
  token: string,
  directory: string,
  slot: <Value>(work: () => Promise<Value>) => Promise<Value>,
): Promise<ViteObservation> {
  const expected = viteExpectation(combination);
  const rows = (name: string) => expected.cases.find((row) => row.case === name)!.rows;
  const project = (name: string, topology: ViteTopology, boundary = false) =>
    writeViteProject(
      path.join(directory, combination.id, topology, name),
      toolchain,
      combination,
      topology,
      boundary,
    );
  await Promise.all(
    V1_TOPOLOGIES.map(async (topology) => {
      const row = (name: string) => rows(name).find((item) => item.topology === topology)!;
      const builds = (["positive", "negative", "boundary"] as const).map((name) =>
        slot(async () => {
          const target = project(name, topology, name === "boundary");
          const { source } = row(name);
          if (name === "negative") writeFileSync(target.probe, source);
          const observed = await build(target, toolchain.runtime, token);
          assertSourcesUnchanged(target.workspace, [
            { file: path.relative(target.workspace, target.probe), text: source },
          ]);
          row(name).observed = observed;
        }),
      );
      const live = slot(async () => {
        const target = project("live", topology);
        const authored = readFileSync(target.probe, "utf8");
        const malformed = applyViteEdit(authored, row("malformed-edit").edit!);
        const observed = await session(target, malformed, combination.host);
        // The repair is the inverse edit, so the author's file is back.
        assert.equal(applyViteEdit(malformed, row("repair").edit!), authored);
        assert.equal(readFileSync(target.probe, "utf8"), authored);
        row("malformed-edit").observed = observed.malformed;
        row("repair").observed = observed.repaired;
      });
      await Promise.all([...builds, live]);
    }),
  );
  return expected;
}

/**
 * Installs the packed plugin where a project would have it, so its `vite` peer
 * is the pinned one and not the checkout's. Its own dependencies, the native
 * image among them, stay the checkout's.
 */
function installPlugin(plugin: string, runtime: string): string {
  const installed = path.join(runtime, "node_modules/@vizejs/vite-plugin");
  if (existsSync(installed)) return realpathSync(installed);
  const manifest = read<{ dependencies: Record<string, string> }>(
    path.join(plugin, "package.json"),
  );
  mkdirSync(installed, { recursive: true });
  for (const entry of ["package.json", "dist"])
    cpSync(path.join(plugin, entry), path.join(installed, entry), { recursive: true });
  for (const name of Object.keys(manifest.dependencies)) {
    const link = path.join(installed, "node_modules", name);
    mkdirSync(path.dirname(link), { recursive: true });
    const target = realpathSync(path.join(plugin, "node_modules", name));
    symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
  }
  return installed;
}

/** Runs at most `limit` child processes at once, in the order they were asked. */
function slots(limit: number) {
  const waiting: (() => void)[] = [];
  let running = 0;
  return async <Value>(work: () => Promise<Value>): Promise<Value> => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running += 1;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

/** argv: <plugin package> <installed workspace> <output> [platform package] [combination] */
async function main(): Promise<void> {
  const [plugin, workspace, output, platformPackage, only] = process.argv.slice(2);
  assert.ok(plugin && workspace && output);
  const toolchains = new Map(
    Object.entries(VITE_VUE_FIXTURES).map(([vue, fixture]) => {
      const runtime = path.join(workspace, fixture);
      return [vue, { runtime, plugin: installPlugin(plugin, runtime) }];
    }),
  );
  const images = [...toolchains.values()].map((toolchain) =>
    nativeImage(path.join(toolchain.plugin, "package.json"), platformPackage),
  );
  const { binary, token } = images[0]!;
  assert.ok(token);
  for (const image of images) assert.equal(image.token, token, "one image for every Vue mode");
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), "vize-vite-")));
  const slot = slots(Math.max(2, Math.min(8, availableParallelism())));
  try {
    const projects = await Promise.all(
      viteCombinations(buildV1SupportMatrix())
        .filter(({ id }) => !only || id === only)
        .map((combination) =>
          observe(combination, toolchains.get(combination.vue)!, token, directory, slot),
        ),
    );
    const capture: ProjectCapture<ViteObservation> = {
      node: process.version,
      ...(process.versions.bun ? { bun: process.versions.bun } : {}),
      os: process.platform,
      architecture: process.arch,
      ...nativeLibc(),
      binary,
      sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
      token,
      projects,
    };
    writeFileSync(output, JSON.stringify(capture, null, 2), { flag: "wx" });
  } finally {
    // The bundler service of a closed server may still be writing its last file.
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (isEntrypoint(import.meta.url)) await main();
