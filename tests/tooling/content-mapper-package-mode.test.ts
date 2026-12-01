import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readTarGz } from "../../tools/support/archive/tar.ts";
import { beforeContentMapperExecutables } from "../../tools/support/compat/content-mapper/content-mapper-executables-transition.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const manifestPath = path.join(root, "npm/cli/package.json");

test("pnpm packs an executable Content Mapper after artifact transport loses its mode", (t) => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "vize-mapper-package-mode-"));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const source = path.join(temporary, "source");
  fs.mkdirSync(path.join(source, "bin"), { recursive: true });
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const workspace = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  fs.writeFileSync(
    path.join(source, "package.json"),
    JSON.stringify({
      name: "vize",
      version: manifest.version,
      packageManager: workspace.packageManager,
      bin: manifest.bin,
      files: ["bin"],
      publishConfig: manifest.publishConfig,
      typescript: manifest.typescript,
    }),
  );
  // GitHub's artifact download produces 0644 even for a Git executable.
  fs.writeFileSync(
    path.join(source, "bin/vize-content-mapper"),
    fs.readFileSync(path.join(root, "npm/cli/bin/vize-content-mapper")),
    { mode: 0o644 },
  );
  fs.writeFileSync(path.join(source, "bin/vize"), 'console.log("packed mapper started");\n');
  const output = path.join(temporary, "packed");
  const packed = spawnSync("vp", ["pm", "pack", "--pack-destination", output], {
    cwd: source,
    env: process.env,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(packed.error, undefined);
  assert.equal(packed.status, 0, packed.stdout + packed.stderr);
  const names = fs.readdirSync(output).filter((name) => name.endsWith(".tgz"));
  assert.equal(names.length, 1);
  const members = readTarGz(fs.readFileSync(path.join(output, names[0])));
  const entry = members.find((member) => member.name === "package/bin/vize-content-mapper");
  assert.ok(entry, "the host entry must exist in the actual packed archive");
  assert.equal(entry.kind, "file");
  assert.notEqual(
    entry.mode & 0o111,
    0,
    "a TypeScript host must be able to execute the tarball entry",
  );
  const installed = path.join(temporary, "installed");
  for (const name of ["package.json", "bin/vize", "bin/vize-content-mapper"]) {
    const member = members.find((member) => member.name === `package/${name}`);
    assert.ok(member);
    const target = path.join(installed, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, member.data, { mode: member.mode });
  }
  if (process.platform !== "win32") {
    const started = spawnSync(path.join(installed, "bin/vize-content-mapper"), [], {
      cwd: installed,
      env: { ...process.env, NODE: process.execPath, PATH: "" },
      encoding: "utf8",
      timeout: 10_000,
    });
    assert.equal(started.error, undefined);
    assert.equal(started.status, 0, started.stderr);
    assert.equal(started.stdout, "packed mapper started\n");
  }
});

test("the executable manifest layer authenticates exact bytes before frozen history", () => {
  const current = fs.readFileSync(manifestPath, "utf8");
  const before = beforeContentMapperExecutables("npm/cli/package.json", current);
  assert.notEqual(before, current);
  assert.equal(JSON.parse(before).publishConfig.executableFiles, undefined);
  assert.equal(beforeContentMapperExecutables("npm/cli/package.json", before), before);
  for (const foreign of [`${current}\n`, current + current])
    assert.equal(beforeContentMapperExecutables("npm/cli/package.json", foreign), foreign);
});
