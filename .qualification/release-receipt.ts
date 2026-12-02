import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseCargoBuildOutput, record } from "./release-cargo-output.ts";
const [role, sourceArg, buildLog, buildStderr, targetArg, evidenceArg] = process.argv.slice(2);
assert.ok(role && sourceArg && buildLog && buildStderr && targetArg && evidenceArg);
assert.ok(role === "base" || role === "head");
const source = resolve(sourceArg),
  target = resolve(targetArg),
  evidence = resolve(evidenceArg);
const { rows, buildScriptText } = parseCargoBuildOutput(readFileSync(buildLog, "utf8"));
writeFileSync(
  join(evidence, `${role}-cargo-build-script-text.json`),
  JSON.stringify(
    { rawLog: resolve(buildLog), jsonMessages: rows.length, buildScriptText },
    null,
    2,
  ) + "\n",
);
const artifacts = rows.filter((row) => {
  if (row.reason !== "compiler-artifact") return false;
  const kind = record(row.target).kind;
  return (
    record(row.target).name === "vize" &&
    Array.isArray(kind) &&
    kind.includes("bin") &&
    typeof row.executable === "string"
  );
});
assert.equal(artifacts.length, 1);
const artifact = artifacts[0],
  profile = record(artifact.profile);
assert.equal(artifact.fresh, false);
assert.equal(profile.test, false);
assert.equal(profile.debug_assertions, false);
assert.equal(profile.opt_level, "3");
assert.ok(Array.isArray(artifact.features) && !artifact.features.includes("profiling"));
assert.equal(typeof artifact.executable, "string");
const binary = realpathSync(artifact.executable as string),
  owned = relative(target, binary);
assert.ok(
  owned.length > 0 && owned !== ".." && !owned.startsWith(`..${sep}`) && !isAbsolute(owned),
);
const sourceSha = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: source,
  encoding: "utf8",
}).trim();
assert.equal(
  execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
    cwd: source,
    encoding: "utf8",
  }).trim(),
  "",
);
let selected = false;
const releaseProfileSource = readFileSync(join(source, "Cargo.toml"), "utf8")
  .split("\n")
  .filter((line) => {
    if (line.startsWith("[")) selected = /^\[profile\.release(?:\.|\])/u.test(line);
    return selected;
  })
  .join("\n");
assert.match(releaseProfileSource, /^lto\s*=\s*"fat"\s*$/mu);
assert.match(releaseProfileSource, /^codegen-units\s*=\s*1\s*$/mu);
const commands = readFileSync(buildStderr, "utf8")
  .split("\n")
  .filter(
    (line) =>
      line.includes("--crate-name vize ") &&
      line.includes("/src/main.rs") &&
      line.includes("--crate-type bin"),
  );
assert.equal(commands.length, 1, "capture the actual normal release rustc invocation");
const command = commands[0];
assert.match(command, /-C\s*lto(?:=fat)?\s/u);
assert.match(command, /-C\s*codegen-units=1\s/u);
assert.match(command, /-C\s*opt-level=3\s/u);
assert.match(command, /-C\s*strip=symbols(?:\s|`|$)/u);
const version = spawnSync(binary, ["--version"], { encoding: "utf8", timeout: 10_000 });
assert.equal(version.status, 0, version.stderr);
const receipt = {
  source: sourceSha,
  role,
  target,
  targetStartedEmpty: true,
  command: [
    "cargo",
    "build",
    "--locked",
    "--release",
    "-vv",
    "-p",
    "vize",
    "--bin",
    "vize",
    "--message-format=json-render-diagnostics",
  ],
  releaseProfileSource,
  actualRustcInvocation: command,
  artifactProfile: profile,
  features: artifact.features,
  binary,
  bytes: statSync(binary).size,
  sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
  version: version.stdout,
  compilerEnvironment: Object.fromEntries(
    [
      "RUSTUP_TOOLCHAIN",
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "CARGO_INCREMENTAL",
      "CARGO_BUILD_JOBS",
    ].map((key) => [key, process.env[key] ?? null]),
  ),
};
writeFileSync(join(evidence, `${role}-release.json`), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
