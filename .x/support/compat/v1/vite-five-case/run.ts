import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { nativeLibc } from "../native-libc.ts";
import type { ProjectCapture } from "../project-five-case-receipts.ts";
import { nativeImage } from "../project-five-case-worker.ts";
import { VITE_SCOPE, VITE_WORKSPACE } from "./expected.ts";
import type { ViteProject, ViteToolchain } from "./project.ts";

/** Babel colours the frame in its message on a CI host, and in no other pipe. */
export const PLAIN = { NO_COLOR: "1", FORCE_COLOR: "0" };

const SCOPE = /data-v-[0-9a-f]{8}/gu;

/**
 * Drops what differs between two correct runs: the project's directory and the
 * scope ids hashed from it. `scopes` names the ids a run may use, in the order
 * in which they first appear; a run must use no other.
 */
export function portable<Value>(
  project: ViteProject,
  value: Value,
  scopes: readonly string[] = [VITE_SCOPE],
): Value {
  const text = JSON.stringify(value)
    .replaceAll(JSON.stringify(project.workspace).slice(1, -1), VITE_WORKSPACE)
    .replaceAll("/@fs/<workspace>", "/@fs<workspace>");
  const used = [...new Set(text.match(SCOPE))];
  assert.ok(used.length <= scopes.length, `one scope a component: ${used.join(", ")}`);
  return JSON.parse(text.replaceAll(SCOPE, (id) => scopes[used.indexOf(id)]!)) as Value;
}

export const withoutStack = (message: string) =>
  message
    .split("\n")
    .filter((line) => !/^ {4}at /u.test(line))
    .join("\n");

/**
 * Installs a packed package where a project would have it, so its host peers are
 * the pinned ones and not the checkout's. Its own dependencies, the native image
 * among them, stay the checkout's, unless a host or Vize package is there already.
 */
export function installPackage(packed: string, name: string, runtime: string): string {
  const installed = path.join(runtime, "node_modules", name);
  if (existsSync(installed)) return realpathSync(installed);
  const manifest = JSON.parse(readFileSync(path.join(packed, "package.json"), "utf8")) as {
    dependencies: Record<string, string>;
  };
  mkdirSync(installed, { recursive: true });
  for (const entry of ["package.json", "dist"])
    cpSync(path.join(packed, entry), path.join(installed, entry), { recursive: true });
  for (const dependency of Object.keys(manifest.dependencies)) {
    const shared = /^@(?:nuxt|vizejs)\//u.test(dependency);
    if (shared && existsSync(path.join(runtime, "node_modules", dependency))) continue;
    const link = path.join(installed, "node_modules", dependency);
    mkdirSync(path.dirname(link), { recursive: true });
    const target = realpathSync(path.join(packed, "node_modules", dependency));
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

/** One capture of a worker process: its host, its one native image, and every project. */
export async function capture<Project>(
  product: string,
  output: string,
  toolchains: Iterable<ViteToolchain>,
  platformPackage: string | undefined,
  observe: (token: string, directory: string, slot: ReturnType<typeof slots>) => Promise<Project[]>,
): Promise<void> {
  const images = [...toolchains].map((toolchain) =>
    nativeImage(path.join(toolchain.plugin, "package.json"), platformPackage),
  );
  const { binary, token } = images[0]!;
  assert.ok(token);
  for (const image of images) assert.equal(image.token, token, "one image for every Vue mode");
  const directory = realpathSync(mkdtempSync(path.join(tmpdir(), `vize-${product}-`)));
  const slot = slots(Math.max(2, Math.min(8, availableParallelism())));
  try {
    const capture: ProjectCapture<Project> = {
      node: process.version,
      ...(process.versions.bun ? { bun: process.versions.bun } : {}),
      os: process.platform,
      architecture: process.arch,
      ...nativeLibc(),
      binary,
      sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
      token,
      projects: await observe(token, directory, slot),
    };
    writeFileSync(output, JSON.stringify(capture, null, 2), { flag: "wx" });
  } finally {
    // The bundler service of a closed server may still be writing its last file.
    rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
