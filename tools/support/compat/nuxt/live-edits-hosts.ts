// Stage the private Nuxt 3, 4 and 5, Vapor and Vite+ consumers of the live-edit
// campaign and start their own development servers.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { at, readJson } from "../../json-value.ts";
import { closeConsumer, freePort } from "./host-types.ts";
import type { SourceBindingCustody } from "./source-binding.ts";

export interface Cohort {
  id: "nuxt3" | "nuxt4" | "nuxt5" | "nuxt-vapor" | "vite-plus";
  /** The installed fixture whose exact dependency graph the cohort copies. */
  install: string;
  versions: Readonly<Record<string, string>>;
  /** Fixture directories copied over each other, in order. */
  layers: readonly (readonly [from: string, to: string])[];
  command: readonly string[];
  /** Where the copied project keeps its SFCs. */
  source: string;
  config: string;
  vapor: boolean;
  /** The host's server keeps its compiled modules across a configuration reload. */
  staleServer?: true;
}

const published = { "@vizejs/nuxt": "0.815.0", "@vizejs/vite-plugin": "0.815.0" };
const nuxtDev = ["node_modules/nuxt/bin/nuxt.mjs", "dev"];
const project = ["nuxt", "."] as const;
const vapor = ["vapor", "."] as const;
export const cohorts: readonly Cohort[] = [
  {
    id: "nuxt3",
    install: "nuxt3-module-build",
    versions: { nuxt: "3.19.3", vue: "3.5.43", "@vizejs/nuxt": "0.429.1" },
    layers: [project],
    command: nuxtDev,
    source: "app",
    config: "nuxt.config.ts",
    vapor: false,
    // Nuxt 3 renders the previous modules on the server after it restarts itself,
    // with @vitejs/plugin-vue as well.
    staleServer: true,
  },
  {
    id: "nuxt4",
    install: "nuxt-component-modes",
    versions: { nuxt: "4.6.4", vue: "3.5.44", "@vizejs/nuxt": "0.691.0" },
    layers: [project],
    command: nuxtDev,
    source: "app",
    config: "nuxt.config.ts",
    vapor: false,
  },
  {
    id: "nuxt5",
    install: "nuxt5-dev-runtime",
    versions: {
      nuxt: "5.0.0-2611031025-9496b7e",
      vue: "3.5.44",
      "@vizejs/nuxt": "0.676.0",
    },
    layers: [project],
    command: nuxtDev,
    source: "app",
    config: "nuxt.config.ts",
    vapor: false,
  },
  {
    id: "nuxt-vapor",
    install: "live-edits",
    versions: { nuxt: "4.6.4", vue: "3.6.0-rc.11", ...published },
    layers: [project, vapor],
    command: nuxtDev,
    source: "app",
    config: "nuxt.config.ts",
    vapor: true,
  },
  {
    id: "vite-plus",
    install: "live-edits",
    versions: { "vite-plus": "1.5.0", vue: "3.6.0-rc.11", ...published },
    layers: [
      ["nuxt/app/components", "src/components"],
      ["nuxt/app/shared.ts", "src/shared.ts"],
      ["vapor/app/components", "src/components"],
      ["vapor/app/pages", "src/pages"],
      ["vapor/app/store.ts", "src/store.ts"],
      ["vite-plus", "."],
    ],
    command: ["node_modules/vite-plus/bin/vp", "dev"],
    source: "src",
    config: "vite.config.ts",
    vapor: true,
  },
];

/** Copy an installed dependency graph without sharing a writable directory. */
function copyModules(from: string, to: string): void {
  // Hard links need one file system; a plain copy works everywhere.
  const attempts = process.platform === "darwin" ? ["-cR", "-R"] : ["-al", "-a"];
  const failures: string[] = [];
  for (const flags of attempts) {
    const copied = spawnSync("cp", [flags, from, to], { encoding: "utf8" });
    if (copied.status === 0) break;
    failures.push(copied.error?.message ?? copied.stderr);
    fs.rmSync(to, { recursive: true, force: true });
  }
  assert.ok(failures.length < attempts.length, failures.join("\n"));
  fs.rmSync(path.join(to, ".cache"), { recursive: true, force: true });
}

/** Stage one private consumer, with the candidate adapters in its own install. */
export function stageCohort(root: string, parent: string, cohort: Cohort): string {
  const fixtures = path.join(root, "tools/support/compat/nuxt/fixtures");
  const inputs = path.join(fixtures, "live-edits");
  const workspace = path.join(parent, cohort.id);
  fs.mkdirSync(workspace);
  for (const [from, to] of cohort.layers)
    fs.cpSync(path.join(inputs, from), path.join(workspace, to), { recursive: true });
  for (const plugin of ["note-block.mjs", "host-plugins.mjs"])
    fs.copyFileSync(path.join(inputs, plugin), path.join(workspace, plugin));
  const dependencies = Object.fromEntries(
    Object.entries(cohort.versions).filter(([name]) => !name.startsWith("@vizejs/")),
  );
  fs.writeFileSync(
    path.join(workspace, "package.json"),
    JSON.stringify({ private: true, type: "module", dependencies }) + "\n",
  );
  // `vp dev` selects its own runtime unless the project pins one.
  fs.writeFileSync(path.join(workspace, ".node-version"), process.version.slice(1) + "\n");
  const modules = path.join(workspace, "node_modules");
  copyModules(path.join(fixtures, cohort.install, "node_modules"), modules);
  for (const [name, version] of Object.entries(cohort.versions))
    assert.equal(at(readJson(path.join(modules, name, "package.json")), "version"), version);
  for (const [name, candidate] of [
    ["nuxt", "npm/framework/nuxt/dist"],
    ["vite-plugin", "npm/builder/vite/dist"],
  ] as const) {
    const dist = path.join(modules, "@vizejs", name, "dist");
    // The copy shares inodes with the fixture: replace the directory, never its files.
    fs.rmSync(dist, { recursive: true });
    fs.cpSync(path.join(root, candidate), dist, { recursive: true });
  }
  return workspace;
}

/** Stop a host and every process it started. */
export function stopHost({ server }: DevelopmentHost): Promise<void> {
  return closeConsumer(undefined, server, () => {
    if (!server.pid) return;
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  });
}

export interface DevelopmentHost {
  origin: string;
  server: ChildProcess;
  log: string;
  running(): boolean;
}

/** Start one server of a staged consumer in its own process group. */
export function startServer(
  command: readonly string[],
  workspace: string,
  log: string,
  port: number,
  environment: NodeJS.ProcessEnv,
): DevelopmentHost {
  const fd = fs.openSync(log, "w");
  const server = spawn(process.execPath, command, {
    cwd: workspace,
    env: {
      ...process.env,
      ...environment,
      PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`,
      NO_COLOR: "1",
      NUXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", fd, fd],
    // `vp` runs Vite as its child, so the group is what stops the server.
    detached: true,
  });
  fs.closeSync(fd);
  return {
    origin: `http://127.0.0.1:${port}`,
    server,
    log,
    running: () => server.exitCode === null && server.signalCode === null,
  };
}

export async function startHost(
  cohort: Cohort,
  workspace: string,
  artifacts: string,
  environment: NodeJS.ProcessEnv,
): Promise<DevelopmentHost> {
  const port = await freePort();
  const command = [...cohort.command, "--host", "127.0.0.1", "--port", String(port)];
  return startServer(command, workspace, path.join(artifacts, "dev.log"), port, environment);
}

/** The same source addon for every cohort, with a private call log per cohort. */
export function bindCohort(custody: SourceBindingCustody, artifacts: string) {
  const calls = path.join(artifacts, "native-calls.jsonl");
  const configuration = path.join(artifacts, "custody.json");
  fs.writeFileSync(configuration, JSON.stringify({ ...custody, calls }) + "\n", { flag: "wx" });
  return { calls, configuration };
}

/** Every edited SFC must have been compiled, as edited, by the source addon. */
export function verifySourceCompiles(
  calls: string,
  custody: SourceBindingCustody,
  edited: readonly { file: string; source: string }[],
): number {
  const events = fs
    .readFileSync(calls, "utf8")
    .trim()
    .split("\n")
    .map((line): unknown => JSON.parse(line));
  const compiled = new Set<string>();
  for (const event of events) {
    assert.equal(at(event, "sha256"), custody.binary.sha256);
    if (at(event, "kind") !== "call") continue;
    assert.equal(at(event, "outcome"), "return", "the source compiler threw");
    const args = at(event, "args");
    const inputs = at(event, "entrypoint") === "compileSfc" ? [args] : at(args, 0);
    assert.ok(Array.isArray(inputs));
    for (const input of inputs as unknown[]) {
      const single = Array.isArray(input);
      const file = single ? at(input, 1, "filename") : at(input, "path");
      compiled.add(JSON.stringify([file, single ? at(input, 0) : at(input, "source")]));
    }
  }
  for (const { file, source } of edited)
    assert.ok(
      compiled.has(JSON.stringify([file, source])),
      `the source compiler never compiled the edited ${path.basename(file)}`,
    );
  return events.length;
}
