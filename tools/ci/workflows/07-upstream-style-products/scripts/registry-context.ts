import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  array,
  decode,
  json,
  keys,
  object,
  readJson,
  run,
  sha,
  string,
  workDeadline,
  writeJson,
  type Json,
} from "./literal-style-io.ts";
import { dataPrefix, npmLockSha256 } from "./protocol.ts";
export async function registryContext(
  source: string,
  artifacts: string,
  bundle: unknown,
): Promise<string> {
  const installation = join(artifacts, "references");
  mkdirSync(installation, { recursive: true });
  for (const name of ["package.json", "package-lock.json"])
    copyFileSync(join(source, dataPrefix, name), join(installation, name));
  assert.equal(sha(readFileSync(join(installation, "package-lock.json"))), npmLockSha256);
  const env = { ...process.env, PATH: dirname(process.execPath) + ":" + (process.env.PATH ?? "") };
  const npm = join(dirname(process.execPath), "npm");
  assert.equal(
    decode(run(npm, ["--version"], installation, artifacts, "npm-owner", env)).trim(),
    "11.9.0",
  );
  run(
    npm,
    [
      "ci",
      "--ignore-scripts",
      "--include=optional",
      "--no-audit",
      "--no-fund",
      "--fetch-retries=0",
      "--fetch-timeout=30000",
    ],
    installation,
    artifacts,
    "reference-install",
    env,
    { childTimeoutMs: 120000 },
  );
  const locked = object(
    readJson(join(installation, "package-lock.json")),
    "actual unchanged reference lock",
  );
  const packages = object(locked.packages, "all locked registry entries");
  assert.equal(sha(readFileSync(join(installation, "package-lock.json"))), npmLockSha256);
  for (const [name, value] of Object.entries(packages)) {
    if (name === "") continue;
    const row = object(value, "complete locked package");
    string(row.version, "locked version");
    assert(string(row.resolved, "actual archive").startsWith("https://registry.npmjs.org/"));
    assert(string(row.integrity, "actual archive integrity").startsWith("sha512-"));
  }
  const frozen = object(bundle, "frozen registry source");
  const pins = array(frozen.pins, "original registry pins").map((value) => object(value, "pin"));
  const optional = keys(
    frozen.sourceMapCapability,
    [
      "name",
      "version",
      "integrity",
      "tarballSha256",
      "tarballBytes",
      "suppliedFromExistingLockedOptionalEntry",
      "installedWithOptionalDependencies",
    ],
    "required optional map capability",
  );
  assert.equal(optional.name, "source-map");
  assert.equal(optional.version, "0.6.1");
  const selected = [
    ...pins,
    {
      name: "source-map",
      version: "0.6.1",
      tarball: "https://registry.npmjs.org/source-map/-/source-map-0.6.1.tgz",
      integrity: optional.integrity,
    },
  ];
  const require = createRequire(join(installation, "package.json"));
  const archives = join(artifacts, "archives");
  mkdirSync(archives, { recursive: true });
  const proof: Json[] = [];
  for (const pin of selected) {
    const name = string(pin.name, "package name");
    const version = string(pin.version, "exact version");
    const installed = object(
      readJson(join(installation, "node_modules", name, "package.json")),
      "actual installed package",
    );
    assert.equal(installed.version, version);
    const lock = object(packages[`node_modules/${name}`], "actual lock entry");
    assert.equal(lock.version, version);
    assert.equal(lock.integrity, pin.integrity);
    assert.equal(lock.resolved, pin.tarball);
    require.resolve(name);
    const prefix = name.replaceAll("/", "_").replaceAll("@", "") + "-" + version;
    const path = join(archives, prefix + ".tgz");
    const fd = openSync(path, "w");
    let status: number | null = null;
    let error: string | null = null;
    writeJson(join(archives, prefix + ".started.json"), {
      url: string(pin.tarball, "pinned archive URL"),
      startedAt: Date.now(),
      absoluteDeadline: workDeadline(env),
    });
    try {
      const timeout = Math.min(30000, workDeadline(env) - Date.now());
      assert(timeout > 0);
      const response = await fetch(string(pin.tarball, "pinned registry archive"), {
        signal: AbortSignal.timeout(timeout),
      });
      status = response.status;
      assert(response.body !== null);
      const reader = response.body.getReader();
      while (true) {
        const item = await reader.read();
        if (item.done) break;
        writeSync(fd, item.value);
      }
    } catch (caught: unknown) {
      error = caught instanceof Error ? caught.message : String(caught);
    } finally {
      closeSync(fd);
    }
    const raw = readFileSync(path);
    const integrity = "sha512-" + createHash("sha512").update(raw).digest("base64");
    writeJson(join(archives, prefix + ".status.json"), {
      status,
      error,
      bytes: raw.length,
      sha256: sha(raw),
      integrity,
    });
    assert.equal(error, null);
    assert.equal(status, 200);
    assert.equal(integrity, pin.integrity);
    proof.push(json({ ...pin, bytes: raw.length, sha256: sha(raw) }));
  }
  writeJson(join(artifacts, "registry-context.json"), {
    packageLockSha256: npmLockSha256,
    fullLockedPackageEntries: Object.keys(packages).length - 1,
    archives: proof,
    actualSourceMap061Installed: true,
    optionalDependenciesIncluded: true,
    scriptsIgnored: true,
    unlockedResolution: false,
  });
  return installation;
}
