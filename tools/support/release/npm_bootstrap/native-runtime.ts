import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { readZipEntry, zipEntries } from "../../archive/zip.ts";
import { authority, git } from "../native-runtime/authority.ts";
import { admitNegativePackets, type Packet } from "../native-runtime/type-contract.ts";
import {
  compiler,
  files,
  verifyRuntime,
  type CompilerReceipt,
  type RuntimeReceipt,
} from "../native-runtime/custody.ts";

export interface ArtifactIdentity {
  readonly id: string;
  readonly digest: string;
}
export interface RuntimeBootstrapPlan {
  readonly candidateSha: string;
  readonly directory: string;
  readonly artifacts: {
    readonly sdk: ArtifactIdentity;
    readonly native: ArtifactIdentity;
    readonly ui: ArtifactIdentity;
  };
}

/** Only the read-only preflight has a token; later preparation uses retained verified bytes. */
export async function retainRuntimeArtifact(
  identity: ArtifactIdentity,
  token: string,
  destination: string,
  selected?: readonly string[],
) {
  const response = await fetch(
    `https://api.github.com/repos/ubugeeei-prod/vize/actions/artifacts/${identity.id}/zip`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      signal: AbortSignal.timeout(120_000),
    },
  );
  assert(response.ok, `SDK artifact ${identity.id} returned HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  assert(archive.byteLength <= 512 * 1024 * 1024, "bounded SDK evidence archive required");
  assert.equal(
    "sha256:" + createHash("sha256").update(archive).digest("hex"),
    identity.digest,
    "whole original SDK evidence archive digest",
  );
  const entries = zipEntries(archive);
  const names = new Set<string>();
  mkdirSync(destination, { recursive: true });
  for (const entry of entries) {
    const name = entry.name.replace(/\/$/, "");
    assert(name && !/[\\\p{Cc}]/u.test(name) && !path.posix.isAbsolute(name));
    assert.equal(path.posix.normalize(name), name);
    assert(!name.split("/").some((part) => part === ".." || part === "."));
    assert(!names.has(entry.name), "duplicate SDK evidence member");
    names.add(entry.name);
    const kind = (entry.externalAttributes >>> 16) & 0o170000;
    assert(
      kind === 0 || kind === 0o100000 || kind === 0o040000,
      "regular SDK evidence files required",
    );
    if (entry.isDirectory || (selected && !selected.includes(name))) continue;
    const file = path.join(destination, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, readZipEntry(archive, entry), { flag: "wx" });
  }
  if (selected)
    for (const name of selected) assert(names.has(name), `missing SDK evidence ${name}`);
  return { ...identity, bytes: archive.byteLength };
}

/** Seed only immutable dependency metadata for the existing publish-manifest preparer. */
export function seedRuntimeManifestMetadata(plan: RuntimeBootstrapPlan, stageRoot: string) {
  const selected = authority(plan.candidateSha);
  assert.equal(selected.directory, plan.directory);
  for (const directory of new Set([...selected.directories, "npm/native"])) {
    const filename = path.join(stageRoot, directory, "package.json");
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, git(["show", `${plan.candidateSha}:${directory}/package.json`]), {
      flag: "wx",
    });
  }
}

function summary(file: string, count: number) {
  const value = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  assert.equal(value.result, "Passed");
  assert.equal(value.totalTestCount, count);
  assert.equal(value.passedTests, count);
  for (const field of ["failedTests", "skippedTests", "expectedFailures"])
    assert.equal(value[field], 0);
}

export function validateRuntimeBootstrap(
  plan: RuntimeBootstrapPlan,
  stageRoot: string,
  prepared: boolean,
) {
  const raw = path.join(stageRoot, "sdk/package");
  const receipt = JSON.parse(
    readFileSync(path.join(stageRoot, "sdk/receipt.json"), "utf8"),
  ) as RuntimeReceipt;
  verifyRuntime(raw, receipt, plan.candidateSha, plan.directory);
  const native = path.join(stageRoot, "native");
  const nativeReceipt = JSON.parse(
    readFileSync(path.join(native, "build-receipt.x86_64-unknown-linux-gnu.json"), "utf8"),
  ) as CompilerReceipt;
  assert.deepEqual(nativeReceipt, receipt.compiler);
  compiler(
    nativeReceipt,
    path.join(native, nativeReceipt.nodeFile),
    plan.candidateSha,
    receipt.compiler.releaseVersion,
  );
  const uiRoot = path.join(stageRoot, "ui");
  const ui = JSON.parse(readFileSync(path.join(uiRoot, "qualification.json"), "utf8")) as {
    format: string;
    source: string;
    packetTests: number;
    nativeInteractionTests: number;
    releaseDevelopmentRefusalTests: number;
    sdkPrimitivesCompiler: CompilerReceipt;
    applicationCompiler: {
      schema: string;
      source: string;
      releaseVersion: string;
      nativeBuildToken: string;
      rustTarget: string;
      nodeFile: string;
      bytes: number;
      sha256: string;
    };
  };
  assert.equal(ui.format, "vize.native-runtime.installed-simulator-qualification");
  assert.equal(ui.source, plan.candidateSha);
  assert.deepEqual(ui.sdkPrimitivesCompiler, receipt.compiler);
  assert.equal(ui.applicationCompiler.source, plan.candidateSha);
  assert.equal(ui.applicationCompiler.schema, "vize.nativeBuildReceipt.v1");
  assert.equal(ui.applicationCompiler.releaseVersion, receipt.compiler.releaseVersion);
  assert.match(ui.applicationCompiler.rustTarget, /^(?:aarch64|x86_64)-apple-darwin$/);
  assert.equal(
    ui.applicationCompiler.nodeFile,
    ui.applicationCompiler.rustTarget.startsWith("aarch64")
      ? "vize-vitrine.darwin-arm64.node"
      : "vize-vitrine.darwin-x64.node",
  );
  assert(Number.isSafeInteger(ui.applicationCompiler.bytes) && ui.applicationCompiler.bytes > 0);
  assert.match(ui.applicationCompiler.sha256, /^[a-f0-9]{64}$/);
  assert.notEqual(ui.applicationCompiler.sha256, receipt.compiler.sha256);
  assert.match(ui.applicationCompiler.nativeBuildToken, /^[a-f0-9]{32}$/);
  assert.notEqual(ui.applicationCompiler.nativeBuildToken, receipt.compiler.nativeBuildToken);
  assert.equal(ui.packetTests, 19);
  assert.equal(ui.nativeInteractionTests, 3);
  assert.equal(ui.releaseDevelopmentRefusalTests, 1);
  summary(path.join(uiRoot, "interaction-summary.json"), 3);
  summary(path.join(uiRoot, "release-interaction-summary.json"), 1);
  const packetTests = readFileSync(path.join(uiRoot, "packet-tests.xml"), "utf8");
  assert.equal([...packetTests.matchAll(/<testcase\b/g)].length, 19);
  assert(!/<(?:failure|error|skipped)\b/.test(packetTests));
  const installed = JSON.parse(
    readFileSync(path.join(uiRoot, "installed-consumer.json"), "utf8"),
  ) as {
    source: string;
    positiveSfcTypes: boolean;
    negativeTypeAdmission: { installedPacket: Packet; sourcePacket: Packet };
  };
  assert.equal(installed.source, plan.candidateSha);
  assert.equal(installed.positiveSfcTypes, true);
  const negativeTypeAdmission = admitNegativePackets(
    installed.negativeTypeAdmission.installedPacket,
    installed.negativeTypeAdmission.sourcePacket,
    (file) =>
      git([
        "show",
        `${plan.candidateSha}:tools/fixtures/native-runtime-consumer/${file}`,
      ]).toString(),
  );
  assert.deepEqual(installed.negativeTypeAdmission, negativeTypeAdmission);
  const packageRoot = path.join(stageRoot, plan.directory);
  if (!prepared) cpSync(raw, packageRoot, { recursive: true });
  assert.deepEqual(
    files(packageRoot).filter((file) => file.file !== "package.json"),
    receipt.files.filter((file) => file.file !== "package.json"),
  );
  const rawManifest = readFileSync(path.join(raw, "package.json"));
  const preparedManifest = readFileSync(path.join(packageRoot, "package.json"));
  const evidence = {
    ...plan,
    compiler: receipt.compiler,
    applicationCompiler: ui.applicationCompiler,
    rawPackageFiles: receipt.files,
    rawManifestState: "before-publish-preparation",
    rawManifestSha512: createHash("sha512").update(rawManifest).digest("hex"),
    preparedManifestSha512: prepared
      ? createHash("sha512").update(preparedManifest).digest("hex")
      : null,
    installedSfcTypes: { positive: true, negativeTypeAdmission },
    packetTests: 19,
    debugUiTests: 3,
    releaseUiTests: 1,
  };
  writeFileSync(
    path.join(stageRoot, "sdk-source-evidence.json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  return evidence;
}
