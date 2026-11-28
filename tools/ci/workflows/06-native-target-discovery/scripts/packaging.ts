import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseJson, stringifyJson } from "../../../../support/release/ordered_json.ts";
import {
  normalizeDependencySections,
  parseCatalogVersions,
} from "../../../../support/release/prepare_npm_publish_manifest/main.ts";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { npmArgv } from "../../../../support/config/windows_consumer/common.ts";
import {
  assertNoWorkspaceProtocols,
  assertPublishEntrypointsExist,
  assertVizeNativeVersion,
  readPackageJson,
} from "../../../../support/release/smoke_release_install/manifest.ts";
import { command, output, repository, type PackedProduct } from "./common.ts";

/** Copies a real package's normal build products without workspace dependency links. */
export function stagePackage(source: string, target: string): void {
  cpSync(source, target, {
    recursive: true,
    filter: (filename) => !path.relative(source, filename).split(path.sep).includes("node_modules"),
  });
}

/** Runs the same publish normalization against copied manifests, preserving every other field. */
export function prepareManifest(directory: string): void {
  const native = readPackageJson(path.join(repository, "npm/native"));
  const cli = readPackageJson(path.join(repository, "npm/cli"));
  const versions = new Map([
    [native.name, native.version],
    [cli.name, cli.version],
  ]);
  const catalogs = parseCatalogVersions(
    readFileSync(path.join(repository, "pnpm-workspace.yaml"), "utf8"),
  );
  const filename = path.join(directory, "package.json");
  const manifest = parseJson(readFileSync(filename, "utf8"));
  assert(manifest !== undefined, "the staged package manifest must parse");
  assert.deepEqual(normalizeDependencySections(manifest, versions, catalogs, native.version), []);
  writeFileSync(filename, `${stringifyJson(manifest, 2)}\n`);
  const prepared = readPackageJson(directory);
  assertNoWorkspaceProtocols(directory, prepared);
  assertVizeNativeVersion(prepared);
  assertPublishEntrypointsExist(directory, prepared);
}

/** Packs the actual prepared package and binds npm's reported size to the retained tarball. */
export function packProduct(id: string, directory: string, artifactRoot: string): PackedProduct {
  const destination = path.join(artifactRoot, "packages", id);
  mkdirSync(destination, { recursive: true });
  const packet = command(
    `pack-${id}`,
    npmArgv("pack", "--ignore-scripts", "--json", "--pack-destination", destination),
    directory,
  );
  const rows = JSON.parse(packet.stdout) as {
    readonly name: string;
    readonly version: string;
    readonly filename: string;
    readonly size: number;
    readonly unpackedSize: number;
  }[];
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  const filename = path.resolve(destination, row.filename);
  assert.equal(path.dirname(filename), destination);
  const image = fileImage(filename);
  assert.equal(image.bytes, row.size);
  return {
    id,
    name: row.name,
    version: row.version,
    file: path.relative(artifactRoot, filename),
    bytes: image.bytes,
    sha256: image.sha256,
    unpackedSize: row.unpackedSize,
  };
}

/** Builds the baseline from its actual source tree with the common frozen build dependencies. */
export function buildBaselineCli(base: string): string {
  const baseline = path.join(output, "baseline");
  mkdirSync(baseline, { recursive: true });
  const archive = path.join(output, "baseline-cli.tar");
  command("archive-base", [
    "git",
    "archive",
    "--format=tar",
    `--output=${archive}`,
    base,
    "package.json",
    "npm/cli",
    "crates/vize_carton/src/config/loader",
  ]);
  command("extract-base", ["tar", "-xf", archive, "-C", baseline]);
  const directory = path.join(baseline, "npm/cli");
  symlinkSync(
    path.join(repository, "npm/cli/node_modules"),
    path.join(directory, "node_modules"),
    "dir",
  );
  command("build-base-cli", ["vp", "pack"], directory);
  return directory;
}
