import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { BASE, HEAD, sha256 } from "./contract.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const scratch = process.env.RUNNER_TEMP;
assert(scratch);
assert.equal(process.env.HEAD_SOURCE_SHA, HEAD);
assert.equal(process.env.BASE_SOURCE_SHA, BASE);
const command = (program: string, args: string[], cwd = root) =>
  execFileSync(program, args, { cwd, encoding: "utf8" }).trim();
const target = path.join(scratch, "virtual-warm-build");
const buildEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    /^(?:RUSTFLAGS|RUSTDOCFLAGS|RUSTC|RUSTC_BOOTSTRAP|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|RUSTUP_TOOLCHAIN|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_.*|CARGO_BUILD_.*|CARGO_TARGET_.*)$/.test(
      name,
    ),
  ),
);
function configFiles(checkout: string) {
  const candidates = new Set<string>();
  let directory = checkout;
  while (true) {
    for (const file of ["config", "config.toml"])
      candidates.add(path.join(directory, ".cargo", file));
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  const cargoHome = process.env.CARGO_HOME ?? path.join(os.homedir(), ".cargo");
  for (const file of ["config", "config.toml"]) candidates.add(path.join(cargoHome, file));
  return [...candidates]
    .filter((file) => fs.existsSync(file))
    .map((file) => ({ path: file, sha256: sha256(fs.readFileSync(file)) }));
}
fs.mkdirSync(target, { recursive: true });
for (const [label, source] of [
  ["head", HEAD],
  ["base", BASE],
] as const) {
  const checkout = path.join(scratch, `virtual-warm-${label}-source`);
  assert(!fs.existsSync(checkout), "a prior build checkout cannot authorize this run");
  command("git", ["clone", "--shared", "--no-checkout", "--no-tags", root, checkout]);
  // The workflow checkout may be shallow; an unreferenced fetched object in
  // its store is not sufficient custody for an independent source checkout.
  command(
    "git",
    ["fetch", "--no-tags", "--depth", "1", "https://github.com/ubugeeei-prod/vize.git", source],
    checkout,
  );
  command("git", ["checkout", "--detach", source], checkout);
  assert.equal(command("git", ["rev-parse", "HEAD"], checkout), source);
  assert.equal(command("git", ["status", "--porcelain"], checkout), "");
  const configuration = configFiles(checkout);
  const rustc = command("rustc", ["-vV"], checkout);
  const cargo = command("cargo", ["-V"], checkout);
  const argv = ["build", "--locked", "--profile", "ci-opt", "-p", "vize", "--target-dir", target];
  const built = spawnSync("cargo", argv, { cwd: checkout, stdio: "inherit" });
  assert.equal(built.status, 0, `actual ${label} source build`);
  assert.equal(command("git", ["status", "--porcelain"], checkout), "");
  assert.deepEqual(
    configFiles(checkout),
    configuration,
    "build configuration cannot change during compilation",
  );
  const binary = path.join(scratch, `virtual-warm-${label}`);
  fs.copyFileSync(path.join(target, "ci-opt/vize"), binary);
  fs.chmodSync(binary, 0o755);
  const receipt = {
    schema: "vize.lsp.virtual-warm.build",
    version: 1,
    source,
    tree: command("git", ["rev-parse", "HEAD^{tree}"], checkout),
    checkout,
    command: ["cargo", ...argv],
    rustc,
    cargo,
    buildEnvironment,
    configFiles: configuration,
    lockSha256: sha256(fs.readFileSync(path.join(checkout, "Cargo.lock"))),
    binary,
    binarySha256: sha256(fs.readFileSync(binary)),
    binaryBytes: fs.statSync(binary).size,
    cliVersion: command(binary, ["--version"]),
  };
  fs.writeFileSync(binary + ".json", JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify({ label, source, binarySha256: receipt.binarySha256 }));
}
