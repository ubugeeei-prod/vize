import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { retainPrPerformanceEvidence } from "./pr-performance-retention.ts";
import { flags } from "./pr-performance-build.ts";

// Controlled bytes exercise custody only. They are never executed or measured.
const image = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(128, 7)]);
const digest = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
function write(file: string, value: string | Buffer) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, value);
}
const writeJson = (file: string, value: unknown) => write(file, JSON.stringify(value));
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

function fixture(t: { after(fn: () => void): void }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "vize-stock-finish-")));
  t.after(() => rmSync(root, { recursive: true }));
  const workspace = join(root, "workspace");
  const temporary = join(root, "runner");
  mkdirSync(temporary, { recursive: true });
  const git = (directory: string, ...args: string[]) =>
    execFileSync("git", ["-C", directory, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const shas: Record<string, string> = {};
  for (const role of ["base", "head", "driver"]) {
    const directory = join(workspace, role);
    write(
      join(directory, "Cargo.toml"),
      `# controlled ${role} source\n[workspace]\nmembers = ["crates/vize"]\n[workspace.package]\nversion = "1.0.0"\n`,
    );
    write(
      join(directory, "crates/vize/Cargo.toml"),
      '[package]\nname = "vize"\nversion.workspace = true\n[[bin]]\nname = "vize"\npath = "src/main.rs"\n',
    );
    write(
      join(directory, "crates/vize/src/main.rs"),
      `// controlled ${role} source; never compiled\nfn main() {}\n`,
    );
    write(join(directory, "Cargo.lock"), `# ${role} exact committed lock\n`);
    write(join(directory, "nested/Cargo.lock"), `# ${role} exact nested lock\n`);
    git(directory, "init", "--quiet", "--template=");
    git(directory, "add", ".");
    git(
      directory,
      "-c",
      "user.name=Controlled fixture",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "core.hooksPath=/dev/null",
      "commit",
      "--quiet",
      "--no-verify",
      "-m",
      "test: initialize disposable source fixture",
    );
    shas[role] = git(directory, "rev-parse", "HEAD");
  }
  const env = {
    GITHUB_WORKSPACE: workspace,
    RUNNER_TEMP: temporary,
    GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_EVENT_NAME: "pull_request",
    BASE_SHA: shas.base,
    HEAD_SHA: shas.head,
    DRIVER_SHA: shas.driver,
    GITHUB_WORKFLOW_SHA: shas.driver,
  };
  const evidence = join(workspace, "performance-observation");
  const custody = join(evidence, "stock-custody");
  writeJson(join(evidence, "source-pair.json"), {
    schema: 1,
    event: "pull_request",
    base: shas.base,
    head: shas.head,
    driver: shas.driver,
    driverTree: git(join(workspace, "driver"), "rev-parse", "HEAD^{tree}"),
  });
  retainPrPerformanceEvidence("prepare", env);
  const binary = (role: string) => join(temporary, `pr-performance-${role}-123-1/ci-opt/vize`);
  const binaries: Record<string, unknown> = {};
  const sourceBuildReceipts: Record<string, unknown> = {};
  for (const role of ["base", "head"]) {
    write(binary(role), image);
    const profile = { debug_assertions: false, test: false };
    const artifact = {
      reason: "compiler-artifact",
      manifest_path: join(workspace, role, "crates/vize/Cargo.toml"),
      target: {
        name: "vize",
        kind: ["bin"],
        crate_types: ["bin"],
        src_path: join(workspace, role, "crates/vize/src/main.rs"),
      },
      executable: binary(role),
      fresh: false,
      features: [],
      profile,
      package_id: `path+${pathToFileURL(join(workspace, role, "crates/vize")).href}#1.0.0`,
    };
    const receipt = {
      schemaVersion: 1,
      role,
      sourceSha: shas[role],
      treeSha: git(join(workspace, role), "rev-parse", "HEAD^{tree}"),
      sourceRoot: join(workspace, role),
      targetDir: dirname(dirname(binary(role))),
      targetStartedEmpty: true,
      binary: binary(role),
      binarySha256: digest(binary(role)),
      binaryBytes: image.length,
      manifests: {
        "Cargo.toml": digest(join(workspace, role, "Cargo.toml")),
        "Cargo.lock": digest(join(workspace, role, "Cargo.lock")),
        ".cargo/config": null,
        ".cargo/config.toml": null,
      },
      cargoArtifact: {
        executable: binary(role),
        fresh: false,
        features: [],
        packageId: artifact.package_id,
      },
      allocation: false,
      profile: { name: "ci-opt", artifact: profile },
      cargo: { args: ["controlled fixture recipe; never executed"], version: "controlled cargo" },
      compilerEnvironment: {},
      rustc: "controlled rustc",
    };
    const receiptPath = join(evidence, "build", `${role}.json`);
    writeJson(receiptPath, receipt);
    write(receiptPath + ".stdout.jsonl", JSON.stringify(artifact) + "\n");
    write(receiptPath + ".stderr.txt", "controlled partial stderr\n");
    binaries[role] = { path: binary(role), sha256: digest(binary(role)), bytes: image.length };
    sourceBuildReceipts[`${role}.json`] = {
      path: receiptPath,
      sha256: digest(receiptPath),
      contents: receipt,
    };
  }
  const reportPath = join(evidence, "measurements/report.json");
  writeJson(reportPath, {
    schemaVersion: 2,
    advisory: true,
    failOnRegression: false,
    identitiesUnchanged: true,
    source: { base: shas.base, head: shas.head },
    binaries,
    sourceBuildReceipts,
  });
  write(join(evidence, "measurements/raw/incomplete/stdout.txt"), "controlled partial raw\n");
  return { root, workspace, evidence, custody, binary, env, reportPath, shas };
}

// Keep the original fixture construction unchanged; its synthetic receipts now
// receive the exact authoritative stock argv before any finishing control runs.
function stockFixture(t: Parameters<typeof fixture>[0]) {
  const result = fixture(t);
  const report = readJson(result.reportPath);
  for (const role of ["base", "head"]) {
    const path = join(result.evidence, "build", `${role}.json`);
    const receipt = readJson(path);
    receipt.cargo.args = [...flags];
    writeJson(path, receipt);
    report.sourceBuildReceipts[`${role}.json`] = { path, sha256: digest(path), contents: receipt };
  }
  writeJson(result.reportPath, report);
  return result;
}

export { digest, stockFixture as fixture, image, readJson, write, writeJson };
