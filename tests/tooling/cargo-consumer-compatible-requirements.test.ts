import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { parse as parseToml, stringify as stringifyToml } from "@iarna/toml";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifest = parseToml(fs.readFileSync(path.join(repoRoot, "Cargo.toml"), "utf8"));
const workspace = manifest.workspace as { dependencies: Record<string, string> };

for (const name of ["regex", "libc"]) {
  test(`published ${name} requirements permit a compatible consumer and retain the minimum`, () => {
    const requirement = workspace.dependencies[name];
    const minimum = requirement.match(/\d+\.\d+\.\d+/)?.[0];
    assert.ok(minimum, `expected a version floor for ${name}`);
    const [major, minor, patch] = minimum.split(".").map(Number);
    assert.ok(patch > 0, "the below-floor control needs a preceding patch release");
    const newer = `${major}.${minor}.${patch + 1}`;
    const older = `${major}.${minor}.${patch - 1}`;
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-cargo-consumer-"));
    try {
      // Tiny directory sources exercise Cargo's registry resolver without downloads or builds.
      const vendor = path.join(directory, "vendor");
      for (const version of [older, minimum, newer]) {
        const source = path.join(vendor, `${name}-${version}`);
        fs.mkdirSync(path.join(source, "src"), { recursive: true });
        fs.writeFileSync(path.join(source, "src/lib.rs"), "");
        fs.writeFileSync(
          path.join(source, "Cargo.toml"),
          stringifyToml({ package: { name, version, edition: "2021" } }),
        );
        fs.writeFileSync(
          path.join(source, ".cargo-checksum.json"),
          JSON.stringify({ files: {}, package: null }),
        );
      }
      fs.mkdirSync(path.join(directory, ".cargo"));
      fs.writeFileSync(
        path.join(directory, ".cargo/config.toml"),
        stringifyToml({
          source: {
            "crates-io": { "replace-with": "fixture" },
            fixture: { directory: vendor },
          },
        }),
      );
      for (const member of ["src", "provider/src"]) {
        fs.mkdirSync(path.join(directory, member), { recursive: true });
        fs.writeFileSync(path.join(directory, member, "lib.rs"), "");
      }
      const resolve = (providerRequirement: string, consumerVersion: string) => {
        fs.rmSync(path.join(directory, "Cargo.lock"), { force: true });
        fs.writeFileSync(
          path.join(directory, "provider/Cargo.toml"),
          stringifyToml({
            package: { name: "vize_requirement_fixture", version: "0.0.0", edition: "2021" },
            dependencies: { [name]: providerRequirement },
          }),
        );
        fs.writeFileSync(
          path.join(directory, "Cargo.toml"),
          stringifyToml({
            package: { name: "vize_consumer_fixture", version: "0.0.0", edition: "2021" },
            workspace: {},
            dependencies: {
              vize_requirement_fixture: { path: "provider" },
              [name]: `=${consumerVersion}`,
            },
          }),
        );
        const result = spawnSync("cargo", ["metadata", "--offline", "--format-version", "1"], {
          cwd: directory,
          encoding: "utf8",
          timeout: 30_000,
          env: { ...process.env, CARGO_HOME: path.join(directory, "cargo-home") },
        });
        assert.equal(result.error, undefined);
        assert.equal(result.signal, null);
        return result;
      };

      const compatible = resolve(requirement, newer);
      assert.equal(compatible.status, 0, compatible.stderr);
      const metadata = JSON.parse(compatible.stdout) as {
        packages: { name: string; version: string }[];
      };
      assert.deepEqual(
        metadata.packages.filter((pkg) => pkg.name === name).map((pkg) => pkg.version),
        [newer],
      );

      // The historical exact pin must reproduce the compatible-version conflict.
      const exact = resolve(`=${minimum}`, newer);
      assert.equal(exact.status, 101, exact.stderr);
      assert.ok(exact.stderr.includes(`failed to select a version for \`${name}\``), exact.stderr);

      const belowFloor = resolve(requirement, older);
      assert.equal(belowFloor.status, 101, belowFloor.stderr);
      assert.ok(
        belowFloor.stderr.includes(`failed to select a version for \`${name}\``),
        belowFloor.stderr,
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
}
