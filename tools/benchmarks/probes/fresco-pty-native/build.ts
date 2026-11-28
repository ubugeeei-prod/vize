import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { command, sha, json, profile, dependencyIdentity } from "./support.ts";

const root = process.env.PTY_PROBE_ROOT;
const base = process.env.PTY_PROBE_BASE_SHA;
const head = process.env.PTY_PROBE_HEAD_SHA;
assert.ok(root && base && head);
for (const value of [base, head]) assert.match(value, /^[a-f0-9]{40}$/u);
assert.equal(process.platform, "linux");
assert.equal(process.arch, "x64");
assert.equal(process.env.GITHUB_ACTIONS, "true");
const authored = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(root, "fresco-pty-evidence");
assert.ok(!fs.existsSync(out), "fresh evidence directory");
fs.mkdirSync(out);
const producer = command("git", ["rev-parse", "HEAD"], { cwd: root }).trim();
assert.equal(producer, process.env.GITHUB_SHA);
const gitClean = (repo: string) =>
  assert.equal(
    command("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: repo }).trim(),
    "",
  );
gitClean(root);
const files = [
  "src/main.rs",
  "src/signals.rs",
  "observer/main.rs",
  "observer/process.rs",
  "observer/support.rs",
  "Cargo.toml.in",
  "Cargo.observer.toml.in",
  "build.ts",
  "run.ts",
  "observe.ts",
  "protocol.ts",
  "fixture.ts",
  "policy.ts",
  "types.ts",
  "support.ts",
  "README.md",
  "policy.test.ts",
];
const sourceDigests = Object.fromEntries(
  files.map((file) => [file, sha(path.join(authored, file))]),
);
fs.cpSync(authored, path.join(out, "authored"), { recursive: true });
const library = (await import(
  pathToFileURL(path.join(root, "tools/benchmarks/scripts/instruction-counts-lib.mjs")).href
)) as { GUEST_ENVIRONMENT: Record<string, string>; BUILD_SOURCE_DATE_EPOCH: string };
const guest = { ...library.GUEST_ENVIRONMENT };
delete guest.VIZE_INSTRUCTION_COUNTS;
const rustc = command("rustc", ["+1.100.0", "--version", "--verbose"]).trim();
assert.ok(rustc.startsWith("rustc 1.100.0 "));
const buildEnv = {
  ...process.env,
  CARGO_TARGET_DIR: path.join(out, "build-slot/target"),
  RUSTFLAGS: "-C target-cpu=x86-64",
  SOURCE_DATE_EPOCH: library.BUILD_SOURCE_DATE_EPOCH,
};
const packageDir = path.join(out, "build-slot/package");
const build = (recipe: string, repo: string, name: string, destination: string) => {
  fs.rmSync(path.dirname(packageDir), { recursive: true, force: true });
  fs.mkdirSync(packageDir, { recursive: true });
  for (const directory of ["src", "observer"])
    fs.cpSync(path.join(authored, directory), path.join(packageDir, directory), {
      recursive: true,
    });
  assert.ok(!repo.includes('"') && !repo.includes("\\"));
  const manifest =
    fs.readFileSync(path.join(authored, recipe), "utf8").replaceAll("@REPO@", repo) +
    `\n${profile(repo, "release")}\n\n${profile(repo, "ci-opt")}\n`;
  fs.writeFileSync(path.join(packageDir, "Cargo.toml"), manifest);
  fs.copyFileSync(path.join(repo, "Cargo.lock"), path.join(packageDir, "Cargo.lock"));
  const metadata = command("cargo", ["+1.100.0", "metadata", "--format-version=1"], {
    cwd: packageDir,
    env: buildEnv,
  });
  fs.writeFileSync(path.join(destination, "metadata.json"), metadata);
  fs.cpSync(packageDir, path.join(destination, "package"), { recursive: true });
  const identity = dependencyIdentity(
    path.join(repo, "Cargo.lock"),
    path.join(packageDir, "Cargo.lock"),
  );
  const result = spawnSync(
    "cargo",
    ["+1.100.0", "build", "--locked", "--release", "--message-format=json"],
    { cwd: packageDir, env: buildEnv, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  fs.writeFileSync(path.join(destination, "build.jsonl"), result.stdout ?? "");
  fs.writeFileSync(path.join(destination, "build-stderr.txt"), result.stderr ?? "");
  if (result.status !== 0) {
    const diagnostics = result.stdout
      .split("\n")
      .flatMap((line) => {
        if (!line.trim()) return [];
        const value = JSON.parse(line) as { reason?: string; message?: { rendered?: string } };
        return value.reason === "compiler-message" && value.message?.rendered
          ? [value.message.rendered]
          : [];
      })
      .join("\n");
    assert.equal(result.status, 0, diagnostics + result.stderr);
  }
  const messages: unknown[] = result.stdout
    .trim()
    .split("\n")
    .map((line): unknown => JSON.parse(line));
  const binaries = messages.filter(
    (
      value,
    ): value is {
      reason: string;
      executable: string;
      fresh: boolean;
      target: { name: string };
    } => {
      if (!value || typeof value !== "object") return false;
      const record = value as Record<string, unknown>;
      const target = record.target as Record<string, unknown> | undefined;
      return (
        record.reason === "compiler-artifact" &&
        target?.name === name &&
        typeof record.executable === "string"
      );
    },
  );
  assert.equal(binaries.length, 1);
  const binary = binaries[0]!;
  assert.equal(binary.fresh, false);
  const retained = path.join(destination, name);
  fs.copyFileSync(binary.executable, retained);
  fs.chmodSync(retained, 0o755);
  assert.equal(sha(retained), sha(binary.executable));
  gitClean(repo);
  return {
    path: retained,
    sha256: sha(retained),
    bytes: fs.statSync(retained).size,
    dependency_identity: identity,
  };
};
const receipt = {
  producer,
  run: process.env.GITHUB_RUN_ID,
  attempt: process.env.GITHUB_RUN_ATTEMPT,
  base,
  head,
  rustc,
  flags: buildEnv.RUSTFLAGS,
  source_date_epoch: buildEnv.SOURCE_DATE_EPOCH,
  profile: profile(root, "release"),
  source_digests: sourceDigests,
  guest_environment: guest,
  images: {} as Record<string, unknown>,
  observer: {} as Record<string, unknown>,
};
try {
  const baseRepo = path.join(root, "pty-base");
  const headRepo = path.join(root, "pty-head");
  for (const [repo, expected] of [
    [baseRepo, base],
    [headRepo, head],
  ] as const) {
    assert.equal(command("git", ["rev-parse", "HEAD"], { cwd: repo }).trim(), expected);
    gitClean(repo);
    assert.equal(profile(repo, "release"), profile(root, "release"));
    assert.equal(profile(repo, "ci-opt"), profile(root, "ci-opt"));
  }
  const observerDir = path.join(out, "observer");
  fs.mkdirSync(observerDir);
  receipt.observer = {
    ...build("Cargo.observer.toml.in", baseRepo, "fresco_pty_observer", observerDir),
    source: base,
  };
  for (const [label, repo, source] of [
    ["base", baseRepo, base],
    ["head", headRepo, head],
    ["base-twin", baseRepo, base],
    ["head-twin", headRepo, head],
  ] as const) {
    const directory = path.join(out, label);
    fs.mkdirSync(directory);
    receipt.images[label] = {
      ...build("Cargo.toml.in", repo, "fresco_pty_native_probe", directory),
      source,
    };
    json(path.join(out, "images.json"), receipt);
  }
  gitClean(root);
  json(path.join(out, "images.json"), receipt);
} catch (error) {
  json(path.join(out, "build-failure.json"), {
    receipt,
    error: error instanceof Error ? error.message : String(error),
  });
  throw error;
}
