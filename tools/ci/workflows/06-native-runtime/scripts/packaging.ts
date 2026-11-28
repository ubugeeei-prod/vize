import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseJson, stringifyJson } from "../../../../support/release/ordered_json.ts";
import {
  normalizeDependencySections,
  parseCatalogVersions,
} from "../../../../support/release/prepare_npm_publish_manifest/main.ts";
import { replacePackageJsonVersion } from "../../../../support/release/release/preparation.ts";
import {
  assertNoWorkspaceProtocols,
  assertPublishEntrypointsExist,
  readPackageJson,
} from "../../../../support/release/smoke_release_install/manifest.ts";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";
import { npmArgv } from "../../../../support/config/windows_consumer/common.ts";
import { command, output, repository, save, type Product } from "./common.ts";

const preparationInputs = new Map<string, { bytes: number; sha256: string }>();

export function stage(directory: string, id: string): string {
  const target = path.join(output, "staging", id);
  cpSync(directory, target, {
    recursive: true,
    filter: (file) =>
      !path
        .relative(directory, file)
        .split(path.sep)
        .some((part) => ["node_modules", ".build", ".swiftpm"].includes(part)),
  });
  const filename = path.join(target, "package.json");
  preparationInputs.set(target, fileImage(filename));
  const original = readFileSync(filename, "utf8");
  const manifest = parseJson(original);
  assert(manifest);
  const dirs = ["native", "marquette", "builder/vite", "native-runtime"];
  const versions = new Map(
    dirs.map((dir) => {
      const value = readPackageJson(path.join(repository, "npm", dir));
      return [value.name, value.version];
    }),
  );
  const nativeVersion = readPackageJson(path.join(repository, "npm/native")).version;
  const catalogs = parseCatalogVersions(
    readFileSync(path.join(repository, "pnpm-workspace.yaml"), "utf8"),
  );
  assert.deepEqual(normalizeDependencySections(manifest, versions, catalogs, nativeVersion), []);
  writeFileSync(filename, stringifyJson(manifest, 2) + "\n");
  const prepared = readPackageJson(target);
  assertNoWorkspaceProtocols(target, prepared);
  assertPublishEntrypointsExist(target, prepared);
  const stamped = replacePackageJsonVersion(
    original,
    prepared.version,
    "0.0.0-runtime-stamp-probe",
  );
  assert.equal(JSON.parse(stamped).version, "0.0.0-runtime-stamp-probe");
  assert.equal(
    replacePackageJsonVersion(stamped, "0.0.0-runtime-stamp-probe", prepared.version),
    original,
  );
  return target;
}

interface PackRow {
  readonly filename: string;
  readonly name: string;
  readonly version: string;
  readonly size: number;
  readonly unpackedSize: number;
  readonly files: readonly { path: string }[];
}

export function pack(directory: string, id: string): Product {
  const destination = path.join(output, "packages", id);
  mkdirSync(destination, { recursive: true });
  const dry = JSON.parse(
    command(`dry-pack-${id}`, npmArgv("pack", "--dry-run", "--ignore-scripts", "--json"), directory)
      .stdout,
  ) as PackRow[];
  assert.equal(dry.length, 1);
  if (id === "runtime") {
    const files = new Set(dry[0]!.files.map((file) => file.path));
    for (const file of [
      "ios/Package.swift",
      "ios/Sources/NativeHostViewController.swift",
      "ios/Sources/NativeBridgePacket.swift",
      "ios/Sources/NativeHostLocation.swift",
      "ios/Sources/NativeBootstrap.swift",
      "ios/PacketTests/NativeBootstrapTests.swift",
      "resources/index.html",
      "dist/index.mjs",
      "dist/index.d.mts",
      "dist/sfc-build.json",
    ])
      assert(files.has(file), `actual npm pack must retain ${file}`);
    assert(
      ![...files].some(
        (file) => file.includes("native-host-fixture") || file.startsWith("consumer/"),
      ),
    );
    save(path.join(output, "runtime-dry-run.json"), dry[0]);
  }
  const rows = JSON.parse(
    command(
      `pack-${id}`,
      npmArgv("pack", "--ignore-scripts", "--json", "--pack-destination", destination),
      directory,
    ).stdout,
  ) as PackRow[];
  assert.equal(rows.length, 1);
  const row = rows[0]!;
  const file = path.join(destination, row.filename);
  assert.equal(path.dirname(file), destination);
  const image = fileImage(file);
  assert.equal(image.bytes, row.size);
  return {
    name: row.name,
    version: row.version,
    file,
    bytes: image.bytes,
    sha256: image.sha256,
    unpackedSize: row.unpackedSize,
    manifests: {
      beforePreparation:
        preparationInputs.get(directory) ?? fileImage(path.join(directory, "package.json")),
      prepared: fileImage(path.join(directory, "package.json")),
    },
  };
}
