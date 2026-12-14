/** Fresh, independent registry graphs; installed packages are never patched. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

import { observePublicCommand } from "./public-mapper-process-observe.ts";

export const PUBLIC_PROCESS_PINS = {
  vue: "3.4.23",
  tsrs: "0.20.1-ts7.1.0-beta",
  typescript: "6.0.3",
  "vue-tsc": "3.0.8",
} as const;

export function publishedVersion(value: string): string {
  assert.match(value, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/u);
  return value;
}

export const inputDigest = (files: Map<string, string>) => {
  const hash = createHash("sha256");
  for (const [file, text] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    hash.update(file).update("\0").update(text).update("\0");
  }
  return hash.digest("hex");
};

export function writeProcessInputs(directory: string, files: Map<string, string>) {
  mkdirSync(directory, { recursive: true });
  assert.deepEqual(readdirSync(directory), [], "each public role needs an empty directory");
  for (const [file, text] of files) {
    const target = join(directory, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

async function validatePublicProcessRole(
  directory: string,
  out: string,
  build: string,
  version: string,
) {
  publishedVersion(version);
  assert(!existsSync(join(directory, "node_modules")), "public role must be fresh");
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify(
      { private: true, dependencies: { ...PUBLIC_PROCESS_PINS, vize: version } },
      null,
      2,
    ) + "\n",
  );
  const command = [
    "npm",
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--prefer-online",
    "--registry=https://registry.npmjs.org",
    `--cache=${join(directory, ".npm-cache")}`,
  ];
  const installation = observePublicCommand(command, directory, out, build, "install", "seed");
  assert.equal(installation.status, 0, "public npm installation failed; inspect retained packets");
  const lockBytes = readFileSync(join(directory, "package-lock.json"));
  const lock = JSON.parse(lockBytes.toString("utf8"));
  const native = JSON.parse(
    readFileSync(join(directory, "node_modules/@vizejs/native/package.json"), "utf8"),
  );
  const platforms = Object.keys(native.optionalDependencies ?? {}).filter((name) =>
    existsSync(join(directory, "node_modules", name, "package.json")),
  );
  assert(platforms.length > 0, "no native platform installed");
  const versions: Record<string, string> = {
    ...PUBLIC_PROCESS_PINS,
    vize: version,
    "@vizejs/native": version,
  };
  for (const name of platforms) versions[name] = version;
  const packages = [];
  for (const [name, expected] of Object.entries(versions)) {
    const installed = JSON.parse(
      readFileSync(join(directory, "node_modules", name, "package.json"), "utf8"),
    );
    assert.equal(installed.version, expected, name);
    const response = await fetch(`https://registry.npmjs.org/${name}/${expected}`, {
      signal: AbortSignal.timeout(30_000),
    });
    assert(response.ok, `registry metadata missing: ${name}@${expected}`);
    const metadata = (await response.json()) as { dist: { integrity: string } };
    assert.equal(lock.packages[`node_modules/${name}`].integrity, metadata.dist.integrity, name);
    packages.push({ name, version: expected, integrity: metadata.dist.integrity });
  }
  return {
    packages,
    mapperCacheRoot: join(directory, ".canon-cache"),
    xdgCacheRoot: join(directory, ".xdg-cache"),
    installation: installation.packet,
    lockSha256: createHash("sha256").update(lockBytes).digest("hex"),
  };
}

export function preparePublicProcessRoots(rootPath: string, outPath: string, repository: string) {
  const root = resolve(rootPath),
    out = resolve(outPath);
  assert(root !== out && !root.startsWith(out + sep) && !out.startsWith(root + sep));
  for (const directory of [root, out]) {
    assert(directory !== repository && !directory.startsWith(repository + sep));
    mkdirSync(directory, { recursive: true });
    assert.deepEqual(readdirSync(directory), [], "measurement roots must be fresh");
  }
  return { root, out };
}

export function publicProcessRounds(value: string) {
  assert.match(value, /^[1-9]\d?$/u);
  const count = Number(value);
  assert(count <= 10);
  return count;
}

export async function installPublicProcessRole(
  directory: string,
  out: string,
  build: string,
  version: string,
) {
  try {
    return await validatePublicProcessRole(directory, out, build, version);
  } finally {
    for (const file of ["package.json", "package-lock.json"]) {
      const source = join(directory, file);
      if (existsSync(source)) writeFileSync(join(out, `${build}-${file}`), readFileSync(source));
    }
  }
}

export function publicProcessDriverRevision(repository: string) {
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
  return revision.stdout.trim();
}
