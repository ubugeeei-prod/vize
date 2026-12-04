import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, HEAD, sha256 } from "./contract.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const scratch = process.env.RUNNER_TEMP;
assert(scratch);
assert.equal(process.env.HEAD_SOURCE_SHA, HEAD);
assert.equal(process.env.BASE_SOURCE_SHA, BASE);
const command = (program: string, args: string[], cwd = root) =>
  execFileSync(program, args, { cwd, encoding: "utf8" }).trim();
command("git", [
  "fetch",
  "--no-tags",
  "--depth",
  "1",
  "https://github.com/ubugeeei-prod/vize.git",
  HEAD,
  BASE,
]);
const target = path.join(scratch, "virtual-warm-build");
fs.mkdirSync(target, { recursive: true });
for (const [label, source] of [
  ["head", HEAD],
  ["base", BASE],
] as const) {
  const checkout = path.join(scratch, `virtual-warm-${label}-source`);
  assert(!fs.existsSync(checkout), "a prior build checkout cannot authorize this run");
  command("git", ["clone", "--shared", "--no-checkout", "--no-tags", root, checkout]);
  command("git", ["checkout", "--detach", source], checkout);
  assert.equal(command("git", ["rev-parse", "HEAD"], checkout), source);
  assert.equal(command("git", ["status", "--porcelain"], checkout), "");
  const argv = ["build", "--locked", "--profile", "ci-opt", "-p", "vize", "--target-dir", target];
  const built = spawnSync("cargo", argv, { cwd: checkout, stdio: "inherit" });
  assert.equal(built.status, 0, `actual ${label} source build`);
  assert.equal(command("git", ["status", "--porcelain"], checkout), "");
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
    rustc: command("rustc", ["-vV"]),
    cargo: command("cargo", ["-V"]),
    lockSha256: sha256(fs.readFileSync(path.join(checkout, "Cargo.lock"))),
    binary,
    binarySha256: sha256(fs.readFileSync(binary)),
    binaryBytes: fs.statSync(binary).size,
    cliVersion: command(binary, ["--version"]),
  };
  fs.writeFileSync(binary + ".json", JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify({ label, source, binarySha256: receipt.binarySha256 }));
}
