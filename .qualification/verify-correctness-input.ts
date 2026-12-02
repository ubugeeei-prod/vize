/** Authenticate a separately executed exact-source Rust packet before any timings. */
import assert from "node:assert/strict";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assertActualTestElf,
  assertOneActualTest,
  parseManifest,
} from "./correctness-source-contract.ts";
import {
  encoded,
  object,
  parseCampaignPlan,
  sha,
  type CampaignPlan,
} from "./cache-campaign-schema.ts";
import type { GateEvidence, GateReceipt } from "./cache-campaign-gates.ts";

export function assertCorrectnessSelection(
  metadata: Record<string, unknown>,
  artifact: Record<string, unknown>,
  selection: Record<string, unknown>,
  supplier: Record<string, unknown>,
  archive: Uint8Array,
): void {
  assert(typeof selection.runId === "string" && /^[1-9][0-9]*$/u.test(selection.runId));
  assert.equal(String(metadata.id), selection.runId);
  assert.equal(sha(archive), selection.sha256);
  assert.equal(artifact.name, supplier.artifactName);
  assert.equal(artifact.id, selection.artifactId);
  assert.equal(artifact.digest, `sha256:${String(selection.sha256)}`);
  assert.equal(artifact.expired, false);
  object(artifact.workflow_run, "artifact owning run");
  assert.equal(String(artifact.workflow_run.id), selection.runId);
  assert.equal(artifact.workflow_run.head_sha, supplier.controller);
  assert.equal(metadata.head_sha, supplier.controller);
  assert.equal(metadata.name, supplier.runName);
  assert.equal(metadata.path, supplier.workflowPath);
  assert.equal(metadata.event, "workflow_dispatch");
  assert.equal(metadata.status, "completed");
  assert.equal(metadata.conclusion, "success");
}

export function verifyCorrectnessInput(rootArg: string, plan: CampaignPlan): GateReceipt {
  const root = realpathSync(rootArg),
    protocol = fileURLToPath(new URL(".", import.meta.url));
  const supplier: unknown = JSON.parse(
    readFileSync(join(protocol, "correctness-supplier.json"), "utf8"),
  );
  object(supplier, "frozen correctness supplier");
  assert(Array.isArray(supplier.files));
  for (const [copied, original] of [
    ["correctness-source-contract.ts", "correctness-contract.ts"],
    ["correctness-source-manifest.json", "correctness.json"],
  ] as const) {
    const matches: unknown[] = supplier.files.filter((value: unknown) => {
      object(value, "supplier image");
      return value.path === original;
    });
    assert.equal(matches.length, 1);
    const expected = matches[0];
    object(expected, "fixed source contract");
    const content = readFileSync(join(protocol, copied));
    assert.equal(content.length, expected.bytes);
    assert.equal(sha(content), expected.sha256);
  }
  const manifestBytes = readFileSync(join(protocol, "correctness-source-manifest.json"));
  const manifest = parseManifest(JSON.parse(manifestBytes.toString("utf8")) as unknown);
  assert.equal(manifest.source, plan.headSource);
  const evidence: GateEvidence[] = [];
  function bytes(relative: string, expected?: unknown): Buffer {
    const path = join(root, relative),
      info = lstatSync(path);
    assert(info.isFile() && !info.isSymbolicLink(), "correctness proof must be a regular file");
    const value = readFileSync(path),
      image = { path: realpathSync(path), bytes: value.length, sha256: sha(value) };
    if (expected !== undefined) {
      object(expected, "correctness image receipt");
      assert.equal(expected.bytes, image.bytes);
      assert.equal(expected.sha256, image.sha256);
    }
    evidence.push(image);
    return value;
  }
  function json(relative: string): Record<string, unknown> {
    const value: unknown = JSON.parse(bytes(relative).toString("utf8"));
    object(value, relative);
    return value;
  }
  const metadata = json("run.json");
  const selection = json("selection.json"),
    archive = bytes("artifact.zip");
  const artifactMetadata = json("artifact.json");
  assertCorrectnessSelection(metadata, artifactMetadata, selection, supplier, archive);
  assert.equal(
    bytes("unpacked/control-evidence/controller-source.txt").toString("utf8").trim(),
    supplier.controller,
  );
  assert(Array.isArray(supplier.files));
  for (const file of supplier.files) {
    object(file, "correctness protocol image");
    assert(typeof file.path === "string");
    const content = bytes(`unpacked/control-evidence/protocol/${file.path}`);
    assert.equal(content.length, file.bytes);
    assert.equal(sha(content), file.sha256);
  }
  assert.deepEqual(bytes("unpacked/evidence/manifest.json"), manifestBytes);
  const receipt = json("unpacked/evidence/correctness-receipt.json");
  assert.equal(receipt.schema, 1);
  assert.equal(receipt.gate, "source-correctness");
  assert.equal(receipt.status, "PASS");
  assert.equal(receipt.source, plan.headSource);
  assert.equal(receipt.tree, manifest.tree);
  assert.equal(receipt.parent, manifest.parent);
  assert.equal(receipt.manifestSha256, sha(manifestBytes));
  assert.equal(receipt.testCount, 16);
  assert(Array.isArray(receipt.tests) && receipt.tests.length === 16);
  const sourceImages: unknown = JSON.parse(
    bytes("unpacked/evidence/source-images.json").toString("utf8"),
  );
  assert(Array.isArray(sourceImages));
  const expectedImages = new Map(
    [
      ...manifest.oracles,
      ...manifest.locks,
      ...manifest.tests.map((test) => ({ path: test.source, sha256: test.sourceSha256 })),
    ].map((file) => [file.path, file.sha256]),
  );
  assert.equal(sourceImages.length, expectedImages.size);
  const observedImages = new Set<string>();
  for (const image of sourceImages) {
    object(image, "copied declared source image");
    assert(typeof image.sourcePath === "string");
    assert(!observedImages.has(image.sourcePath));
    observedImages.add(image.sourcePath);
    assert(expectedImages.has(image.sourcePath));
    assert.equal(
      sha(bytes(`unpacked/evidence/source-images/${image.sourcePath}`, image.retained)),
      expectedImages.get(image.sourcePath),
    );
  }
  assertActualTestElf(receipt.compilerArtifact);
  object(receipt.testElf, "actual test ELF");
  object(receipt.runtime, "actual runtime");
  object(receipt.runtime.corsa, "actual backend ELF");
  const corsaSource = receipt.runtime.corsa.source;
  assert(typeof corsaSource === "string");
  function elf(relative: string, image: unknown): string {
    object(image, "copied ELF image");
    const content = bytes(relative, image.retained);
    assert(content.length >= 64);
    assert.equal(content.subarray(0, 6).toString("hex"), "7f454c460201");
    assert.equal(content.readUInt16LE(18), 62);
    return sha(content);
  }
  elf("unpacked/evidence/native/vize-canon-test", receipt.testElf);
  assert.equal(
    elf("unpacked/evidence/native/corsa-7.0.2", receipt.runtime.corsa),
    manifest.runtime.corsaSha256,
  );
  const vue = bytes("unpacked/evidence/native/vue-package.json");
  assert.equal(sha(vue), manifest.runtime.vuePackageJsonSha256);
  object(receipt.testElf.retained, "copied test ELF location");
  assert(typeof receipt.testElf.retained.path === "string");
  const outputRoot = receipt.testElf.retained.path.replace(/\/native\/vize-canon-test$/u, "");
  assert.notEqual(outputRoot, receipt.testElf.retained.path);
  const declarations: unknown = JSON.parse(
    bytes("unpacked/evidence/vue-declarations.json").toString("utf8"),
  );
  assert(Array.isArray(declarations));
  assert.deepEqual(declarations, receipt.runtime.declarations);
  const packages = [
    "vue",
    "@vue/runtime-dom",
    "@vue/runtime-core",
    "@vue/reactivity",
    "@vue/shared",
  ];
  const packageRows = new Map<string, string[]>();
  for (const image of declarations) {
    object(image, "installed Vue declaration image");
    object(image.retained, "retained declaration");
    assert(typeof image.package === "string" && packages.includes(image.package));
    assert(
      typeof image.retained.path === "string" &&
        image.retained.path.startsWith(`${outputRoot}/vue-declarations/${image.package}/`),
    );
    const path = image.retained.path.slice(outputRoot.length + 1);
    assert(!isAbsolute(path) && !path.split("/").includes(".."));
    const content = bytes(`unpacked/evidence/${path}`, image.retained);
    const relative = path.slice(`vue-declarations/${image.package}/`.length);
    const rows = packageRows.get(image.package) ?? [];
    assert(!rows.includes(relative));
    rows.push(relative);
    packageRows.set(image.package, rows);
    if (relative === "package.json") {
      const provider: unknown = JSON.parse(content.toString("utf8"));
      object(provider, "installed declaration package");
      assert.equal(provider.name, image.package);
      assert.equal(provider.version, manifest.runtime.vueVersion);
    } else assert(/\.d\.(?:ts|mts|cts)$/u.test(relative));
  }
  assert.deepEqual([...packageRows.keys()].sort(), [...packages].sort());
  for (const rows of packageRows.values()) assert(rows.includes("package.json") && rows.length > 1);
  function processProof(label: string, record: unknown): string {
    object(record, "actual process receipt");
    assert.equal(record.status, 0);
    assert.equal(record.signal, null);
    assert.equal(record.error, null);
    const stored = json(`unpacked/evidence/${label}.process.json`);
    assert.deepEqual(stored, record);
    object(record.environment, "test runtime environment");
    assert.equal(record.environment.VIZE_TEST_REQUIRE_TSGO, "1");
    assert.equal(record.environment.VIZE_TEST_DISABLE_TSGO, null);
    assert.equal(record.environment.INSTA_UPDATE, "no");
    assert.equal(record.environment.CARGO_BUILD_JOBS, "2");
    assert.equal(record.environment.RUSTUP_TOOLCHAIN, manifest.rust);
    assert.equal(record.environment.CORSA_PATH, corsaSource);
    bytes(`unpacked/evidence/${label}.stderr.txt`, record.stderr);
    return bytes(`unpacked/evidence/${label}.stdout.txt`, record.stdout).toString("utf8");
  }
  for (const [index, required] of manifest.tests.entries()) {
    const actual: unknown = receipt.tests[index];
    object(actual, "required test result");
    assert.equal(actual.name, required.name);
    assert.equal(actual.result, "PASS");
    object(actual.process, "test process");
    assert.deepEqual(actual.process.command, [
      receipt.compilerArtifact.executable,
      required.name,
      "--exact",
      "--nocapture",
      "--test-threads=1",
    ]);
    assertOneActualTest(
      processProof(`test-${String(index).padStart(2, "0")}`, actual.process),
      required.name,
    );
  }
  const compilerText = processProof("rust-build", receipt.compilerProcess);
  object(receipt.compilerProcess, "actual Cargo command");
  assert.deepEqual(receipt.compilerProcess.command, [
    "cargo",
    "test",
    "--locked",
    "--profile",
    manifest.profile,
    "-p",
    "vize_canon",
    "--lib",
    "--no-run",
    "--message-format=json-render-diagnostics",
  ]);
  const artifacts: unknown[] = compilerText
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("{"))
    .map((line): unknown => JSON.parse(line));
  assert(
    artifacts.some((value) => JSON.stringify(value) === JSON.stringify(receipt.compilerArtifact)),
    "test ELF lacks its actual Cargo event",
  );
  object(receipt.rustc, "actual Rust version");
  assert(processProof("rustc", receipt.rustc.process).startsWith(`rustc ${manifest.rust} `));
  const version = json("unpacked/evidence/corsa-version.process.json");
  assert.deepEqual(version.command, [corsaSource, "--version"]);
  assert.equal(processProof("corsa-version", version).trim(), manifest.runtime.corsaVersion);
  return {
    schema: 1,
    gate: "correctness",
    status: "PASS",
    campaign: plan.id,
    baseSource: plan.baseSource,
    headSource: plan.headSource,
    planCanonicalSha256: sha(encoded(plan)),
    evidence,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [root, output, ...extra] = process.argv.slice(2);
  assert(root && output && extra.length === 0);
  const plan = parseCampaignPlan(
    JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
  );
  writeFileSync(output, `${JSON.stringify(verifyCorrectnessInput(root, plan), null, 2)}\n`, {
    flag: "wx",
  });
}
