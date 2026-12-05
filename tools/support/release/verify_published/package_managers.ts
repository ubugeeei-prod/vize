// Install one exact public release with npm, pnpm, Yarn and Bun, in a Vite and
// a Nuxt project each, then build and render what every install produced.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { collectOutput, runMain } from "../command_io.ts";
import { isReleaseVersion } from "../release/versions.ts";
import { expectedNativePackage } from "./fresh_project.ts";
import { sha256, writeJson } from "./fresh_project_fixture.ts";
import { projectKinds, type ProjectKind } from "./package_manager_projects.ts";
import { verifyRelativeCorsaPath } from "./relative_corsa_path_14459.ts";

/**
 * The manager packages this verifier installs from npm, so every host runs the
 * same bytes. The versions are the ones the v1 matrix qualifies.
 */
export const MANAGER_PACKAGES = {
  "@yarnpkg/cli-dist": "4.9.2",
  bun: "1.3.14",
  pnpm: "11.21.0",
} as const;

type Command = readonly [executable: string, ...args: string[]];

interface PackageManager {
  name: "npm" | "pnpm" | "yarn" | "bun";
  command: Command;
  lockfile: string;
  /** Settings a project needs to install a version published moments ago. */
  settings: Readonly<Record<string, string>>;
}

function npmCli(): string {
  const directory = dirname(process.execPath);
  const candidates = [
    join(directory, "node_modules", "npm", "bin", "npm-cli.js"),
    join(directory, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  assert.ok(found, `npm is absent beside ${process.execPath}`);
  return found;
}

export function packageManagers(tools: string): readonly PackageManager[] {
  const installed = (...segments: string[]) => join(tools, "node_modules", ...segments);
  return [
    {
      name: "npm",
      command: [process.execPath, npmCli()],
      lockfile: "package-lock.json",
      settings: {},
    },
    {
      name: "pnpm",
      command: [process.execPath, installed("pnpm", "bin", "pnpm.mjs")],
      lockfile: "pnpm-lock.yaml",
      settings: { "pnpm-workspace.yaml": "minimumReleaseAge: 0\nstrictDepBuilds: false\n" },
    },
    {
      name: "yarn",
      command: [process.execPath, installed("@yarnpkg", "cli-dist", "bin", "yarn.js")],
      lockfile: "yarn.lock",
      settings: {
        "yarn.lock": "",
        ".yarnrc.yml":
          "nodeLinker: node-modules\nenableImmutableInstalls: false\nenableTelemetry: false\n",
      },
    },
    {
      name: "bun",
      command: [installed("bun", "bin", "bun.exe")],
      lockfile: "bun.lock",
      settings: {},
    },
  ];
}

async function run(label: string, command: Command, args: readonly string[], cwd: string) {
  const started = performance.now();
  const [executable, ...prefix] = command;
  const outcome = await collectOutput(executable, [...prefix, ...args], { cwd });
  if (outcome.status !== 0)
    throw new Error(
      `${label} exited ${outcome.status}\nstdout:\n${outcome.stdout}\nstderr:\n${outcome.stderr}`,
    );
  return Math.round(performance.now() - started);
}

function manifest(directory: string): { name?: unknown; version?: unknown } {
  return JSON.parse(readFileSync(join(directory, "package.json"), "utf8")) as {
    name?: unknown;
    version?: unknown;
  };
}

/** The directory of `name` as `from` resolves it, through any manager's layout. */
function resolvedPackage(from: string, name: string): string {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    assert.notEqual(dirname(directory), directory, `${name} is not installed for ${from}`);
  }
}

/** Every Vize package the project reaches, each at the requested public version. */
function installedGraph(project: string, kind: ProjectKind, version: string) {
  const packages: Record<string, string> = {};
  const vue = new Set([resolvedPackage(project, "vue")]);
  for (const name of kind.packages) {
    const directory = resolvedPackage(project, name);
    const native = resolvedPackage(directory, "@vizejs/native");
    const binary = resolvedPackage(native, expectedNativePackage());
    for (const entry of [directory, native, binary]) {
      const installed = manifest(entry);
      assert.equal(installed.version, version, `${String(installed.name)} version differs`);
      packages[String(installed.name)] = version;
    }
    if (kind.name === "nuxt" && name === "@vizejs/nuxt")
      vue.add(resolvedPackage(resolvedPackage(project, "nuxt"), "vue"));
  }
  assert.equal(vue.size, 1, `the project resolves more than one Vue: ${[...vue].join(", ")}`);
  return packages;
}

async function freePort(): Promise<number> {
  const socket = createServer();
  await new Promise<void>((done, fail) => {
    socket.once("error", fail);
    socket.listen(0, "127.0.0.1", done);
  });
  const { port } = socket.address() as AddressInfo;
  await new Promise((done) => socket.close(done));
  return port;
}

async function serve(project: string, entry: string): Promise<string> {
  const port = await freePort();
  const server = spawn(process.execPath, [entry], {
    cwd: project,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NITRO_PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const stream of [server.stdout, server.stderr])
    stream.on("data", (chunk: Buffer) => (log += chunk.toString()));
  const exited = new Promise((done) => server.once("exit", done));
  try {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline && server.exitCode === null) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/`, {
          signal: AbortSignal.timeout(5_000),
        });
        const html = await response.text();
        assert.equal(response.status, 200, html);
        return html;
      } catch (error) {
        if (error instanceof assert.AssertionError) throw error;
        await new Promise((done) => setTimeout(done, 200));
      }
    }
    throw new Error(`the production server never answered\n${log}`);
  } finally {
    server.kill();
    await exited;
  }
}

/** The rendered root, without the scope id that depends on the project path. */
export function renderedRoot(html: string): string | undefined {
  return /<main\b.*?<\/main>/su.exec(html)?.[0].replaceAll(/ data-v-[0-9a-f]{8}(?:="")?/gu, "");
}

function emittedCss(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(directory, name), "utf8"));
}

async function verifyProject(
  temporary: string,
  manager: PackageManager,
  kind: ProjectKind,
  version: string,
) {
  const label = `${manager.name} ${kind.name}`;
  const project = join(temporary, `${manager.name}-${kind.name}`);
  mkdirSync(project);
  for (const [name, text] of Object.entries({ ...kind.files(version), ...manager.settings })) {
    mkdirSync(dirname(join(project, name)), { recursive: true });
    writeFileSync(join(project, name), text);
  }
  const installMs = await run(`${label} install`, manager.command, ["install"], project);
  const packages = installedGraph(project, kind, version);
  const lock = readFileSync(join(project, manager.lockfile), "utf8");
  // Yarn locks the project itself as `workspace:.`; nothing else may be local.
  assert.deepEqual(
    [...lock.matchAll(/(?:workspace|file|link|portal):[^"'\s]+/gu)]
      .map(([edge]) => edge)
      .filter((edge) => edge !== "workspace:."),
    [],
    `${label} lock contains a local edge`,
  );
  const buildMs = await run(`${label} build`, manager.command, ["run", "build"], project);
  const html = kind.serverEntry
    ? await serve(project, kind.serverEntry)
    : (await collectOutput(process.execPath, [kind.renderEntry ?? ""], { cwd: project })).stdout;
  assert.equal(renderedRoot(html), kind.rendered, `${label} rendered output differs`);
  assert.equal(
    emittedCss(join(project, kind.assets)).filter((css) => kind.css.test(css)).length,
    1,
    `${label} must emit its scoped style once`,
  );
  return { packages, installMs, buildMs, lockSha256: sha256(lock) };
}

export async function verifyPackageManagers(
  version: string,
  evidence: string,
  selected: readonly string[],
): Promise<void> {
  assert.ok(isReleaseVersion(version), `invalid public version: ${version}`);
  // Windows reports its temporary directory as a short name that tools do not match.
  const temporary = realpathSync.native(mkdtempSync(join(tmpdir(), "vize-package-managers-")));
  const results: Record<string, unknown> = {};
  try {
    const tools = join(temporary, "tools");
    mkdirSync(tools);
    writeJson(join(tools, "package.json"), {
      private: true,
      dependencies: MANAGER_PACKAGES,
      // pnpm and Bun place their own executables during installation.
      allowScripts: { bun: true, pnpm: true },
    });
    await run(
      "package manager install",
      [process.execPath, npmCli()],
      ["install", "--no-audit", "--no-fund"],
      tools,
    );
    for (const manager of packageManagers(tools)) {
      if (selected.length > 0 && !selected.includes(manager.name)) continue;
      for (const kind of projectKinds) {
        const key = `${manager.name}-${kind.name}`;
        try {
          results[key] = await verifyProject(temporary, manager, kind, version);
        } catch (error) {
          results[key] = { failure: error instanceof Error ? error.message : String(error) };
        }
        // Four managers keep four dependency graphs; a runner disk does not need them all.
        rmSync(join(temporary, key), { recursive: true, force: true, maxRetries: 5 });
      }
    }
    if (process.platform === "win32" && (selected.length === 0 || selected.includes("bun"))) {
      try {
        const bun = packageManagers(tools).find((manager) => manager.name === "bun")!;
        await verifyRelativeCorsaPath(
          version,
          join(dirname(resolve(evidence)), "relative-corsa-14459.json"),
          bun.command,
        );
        results["relative-corsa-14459"] = { status: "passed" };
      } catch (error) {
        results["relative-corsa-14459"] = {
          failure: error instanceof Error ? error.message : String(error),
        };
      }
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true, maxRetries: 5 });
    mkdirSync(dirname(resolve(evidence)), { recursive: true });
    writeJson(resolve(evidence), {
      schema: "vize.publishedPackageManagers",
      schemaVersion: 1,
      version,
      host: { platform: process.platform, arch: process.arch, node: process.version },
      managers: { npm: "bundled with Node.js", ...MANAGER_PACKAGES },
      results,
    });
  }
  const failures = Object.entries(results).filter(
    ([, result]) => typeof result === "object" && result !== null && "failure" in result,
  );
  assert.deepEqual(failures, [], "every package manager must build every project");
  assert.notEqual(Object.keys(results).length, 0, "no package manager was selected");
}

if (import.meta.main) {
  runMain(async () => {
    const [version, ...selected] = process.argv.slice(2);
    const evidence = process.env.VIZE_PUBLISHED_FRESH_EVIDENCE;
    assert.ok(version, "Usage: package_managers.ts <version> [npm|pnpm|yarn|bun...]");
    assert.ok(evidence, "VIZE_PUBLISHED_FRESH_EVIDENCE is required");
    await verifyPackageManagers(version, evidence, selected);
    return 0;
  });
}
