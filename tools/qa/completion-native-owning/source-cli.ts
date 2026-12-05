import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import type { BinaryLike } from "node:crypto";

export type HashInput = BinaryLike;
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue | undefined };
export type Pins = {
  sourceHead: string;
  testedMerge: string;
  sourceTree: string;
  sourceFiles: Record<string, string>;
  producerRun: number;
  artifact: { id: number; name: string; zipBytes: number; zipSha256: string };
  producerEnvelopeSha256: string;
  binarySha256: string;
  providerSha256: string;
  originalTests: string[];
  fixtureCases: number;
  historyCases: number;
};
export type ArtifactMetadata = {
  id: number;
  workflow_run: { id: number; head_sha: string };
  name: string;
  size_in_bytes: number;
  digest: string;
  expired: boolean;
};
export type Member = { path: string; mode: number; bytes: number; sha256: string };
export type Envelope = {
  identity: {
    sourceRevision: string;
    sourceTree: string;
    runId: string;
    runAttempt: string;
    platform: string;
    arch: string;
  };
  recipe: string;
  oracleRecipe: string;
  members: Member[];
};
export type BuildReceipt = { cliVersion: string };
export type SourceIdentityModule = {
  CLI_MEMBERS: readonly [string, string, string];
  TRANSPORT_MEMBER: string;
  ORACLE_RECIPE: string;
  regularMember(root: string, file: string): Member;
  physicalParent(root: string, file: string): void;
};
export type BuildModule = {
  BUILD_RECIPE: string;
  expectedBuildIdentity(root: string): unknown;
  validateBuildReceipt(receipt: unknown, identity: unknown): void;
};
export type RuntimePathModule = { stableTypeScriptRuntimePath(root: string): string };
export type Task = { name: string; files: readonly string[]; tests: number };
export type TaskResult = {
  name: string;
  status: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  tests: string | undefined;
  pass: string | undefined;
  fail: string | undefined;
  skipped: string | undefined;
};
export type WireStop = (this: WireInstance, force?: boolean) => Promise<void>;
export type WireInstance = {
  clientChunks: Buffer[];
  serverChunks: Buffer[];
  stderrChunks: Buffer[];
  exitStatus: number | null;
  signal: string | null;
  processError: string | null;
  serverBytes: number;
  stop: WireStop;
};
export type WireModule = { LspWire: { prototype: WireInstance } };
export type HistoryData = JsonObject & { id: string };
export type HistoryRecord = JsonObject;
export type HistoryModule = {
  loadHistoryManifest(root: string): { cases: { data: HistoryData; expected: HistoryRecord[] }[] };
  runHistoryCase(
    data: HistoryData,
    binary: string,
    options: { capture: true },
  ): Promise<{ records: HistoryRecord[] }>;
};
export type ManifestModule = { loadLspManifest(file: string): { cases: unknown[] } };
export type EnvironmentModule = { sourceLspRuntimeEnvironment(root: string): NodeJS.ProcessEnv };

function parseJson<T>(bytes: string | Buffer): T {
  return JSON.parse(typeof bytes === "string" ? bytes : bytes.toString("utf8")) as T;
}
function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const root = fs.realpathSync(process.cwd());
const output = process.env.QA_DIAGNOSTIC_OUTPUT;
assert(output);
fs.mkdirSync(output, { recursive: true });
const pins = parseJson<Pins>(fs.readFileSync(new URL("./pins.json", import.meta.url), "utf8"));
assert.equal(pins.fixtureCases, 152);
assert.equal(pins.historyCases, 343);
const hash = (bytes: HashInput) => createHash("sha256").update(bytes).digest("hex");
const write = (file: string, value: unknown) =>
  fs.writeFileSync(path.join(output, file), JSON.stringify(value, null, 2) + "\n");
const git = (...args: string[]) =>
  execFileSync("git", ["--no-replace-objects", ...args], { encoding: "utf8", cwd: root }).trim();
const read = (file: string) => fs.readFileSync(path.join(root, file));
assert.equal(git("rev-parse", "HEAD"), pins.testedMerge);
assert.equal(git("rev-parse", "HEAD^{tree}"), pins.sourceTree);
assert.equal(git("status", "--porcelain"), "");
for (const [file, sha256] of Object.entries(pins.sourceFiles))
  assert.equal(hash(read(file)), sha256, file);
write("source-preflight.json", {
  driver: process.env.QA_DRIVER_SHA,
  actualRun: process.env.GITHUB_RUN_ID,
  actualAttempt: process.env.GITHUB_RUN_ATTEMPT,
  actualWorkflowSha: process.env.GITHUB_SHA,
  sourceHead: pins.sourceHead,
  testedMerge: pins.testedMerge,
  sourceTree: pins.sourceTree,
  sourceFiles: pins.sourceFiles,
  node: process.version,
});

const metadata = parseJson<ArtifactMetadata>(
  execFileSync("gh", ["api", `repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifact.id}`], {
    encoding: "utf8",
  }),
);
write("artifact-metadata.json", metadata);
assert.equal(metadata.id, pins.artifact.id);
assert.equal(metadata.workflow_run.id, pins.producerRun);
assert.equal(metadata.workflow_run.head_sha, pins.sourceHead);
assert.equal(metadata.name, pins.artifact.name);
assert.equal(metadata.size_in_bytes, pins.artifact.zipBytes);
assert.equal(metadata.digest, `sha256:${pins.artifact.zipSha256}`);
assert.equal(metadata.expired, false);
const response = await fetch(
  `https://api.github.com/repos/ubugeeei-prod/vize/actions/artifacts/${pins.artifact.id}/zip`,
  {
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      "User-Agent": "vize-editor-completion-qualification",
    },
    redirect: "manual",
  },
);
assert.equal(response.status, 302);
const location = response.headers.get("location");
assert(location);
const download = await fetch(location, { signal: AbortSignal.timeout(120000) });
assert.equal(download.status, 200);
const zip = Buffer.from(await download.arrayBuffer());
assert.equal(zip.length, pins.artifact.zipBytes);
assert.equal(hash(zip), pins.artifact.zipSha256);
const zipPath = path.join(output, "source-cli.zip");
fs.writeFileSync(zipPath, zip);
const runnerTemp = process.env.RUNNER_TEMP;
assert(runnerTemp);
const archiveRoot = fs.realpathSync(
  fs.mkdtempSync(path.join(runnerTemp, "editor-completion-cli-")),
);
execFileSync("python3", [
  "-c",
  'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1]); assert z.namelist()==["source-cli.tar.gz"]; z.extract("source-cli.tar.gz",sys.argv[2])',
  zipPath,
  archiveRoot,
]);
fs.unlinkSync(zipPath);
const archive = path.join(archiveRoot, "source-cli.tar.gz");
const { CLI_MEMBERS, TRANSPORT_MEMBER, ORACLE_RECIPE, regularMember, physicalParent } =
  (await import(
    pathToFileURL(path.join(root, "tools/support/compat/github/source-cli-identity.ts")).href
  )) as SourceIdentityModule;
const { BUILD_RECIPE, expectedBuildIdentity, validateBuildReceipt } = (await import(
  pathToFileURL(path.join(root, "tests/differential/build-receipt.ts")).href
)) as BuildModule;
const entries = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).trim().split("\n");
assert.deepEqual(entries, [...CLI_MEMBERS, TRANSPORT_MEMBER]);
assert.deepEqual(
  execFileSync("tar", ["-tvzf", archive], { encoding: "utf8" })
    .trim()
    .split("\n")
    .map((line) => line[0]),
  ["-", "-", "-", "-"],
);
execFileSync("tar", ["-xzf", archive, "--no-same-owner", "-C", archiveRoot]);
const envelopeBytes = fs.readFileSync(path.join(archiveRoot, TRANSPORT_MEMBER));
fs.writeFileSync(path.join(output, "source-build-original.json"), envelopeBytes);
assert.equal(hash(envelopeBytes), pins.producerEnvelopeSha256);
const envelope = parseJson<Envelope>(envelopeBytes);
assert.equal(envelope.identity.sourceRevision, pins.testedMerge);
assert.equal(envelope.identity.sourceTree, pins.sourceTree);
assert.equal(envelope.identity.runId, String(pins.producerRun));
assert.equal(envelope.identity.runAttempt, "1");
assert.equal(envelope.identity.platform, "linux");
assert.equal(envelope.identity.arch, "x64");
assert.equal(envelope.recipe, BUILD_RECIPE);
assert.equal(envelope.oracleRecipe, ORACLE_RECIPE);
assert.equal(regularMember(archiveRoot, TRANSPORT_MEMBER).mode, 0o644);
assert.deepEqual(
  envelope.members.map((member) => member.path),
  CLI_MEMBERS,
);
assert.deepEqual(
  envelope.members,
  CLI_MEMBERS.map((file) => regularMember(archiveRoot, file)),
);
assert.deepEqual(
  envelope.members.map((member) => member.mode),
  [0o755, 0o644, 0o755],
);
const binaryMember = envelope.members[0];
assert(binaryMember);
assert.equal(binaryMember.sha256, pins.binarySha256);
for (const member of envelope.members) {
  assert(member.bytes > 0);
  physicalParent(root, member.path);
  assert(
    !fs.existsSync(path.join(root, member.path)),
    "Pre-existing source binary member is forbidden",
  );
  fs.copyFileSync(
    path.join(archiveRoot, member.path),
    path.join(root, member.path),
    fs.constants.COPYFILE_EXCL,
  );
  fs.chmodSync(path.join(root, member.path), member.mode);
}
assert.deepEqual(
  envelope.members,
  CLI_MEMBERS.map((file) => regularMember(root, file)),
);
const receiptBytes = read(CLI_MEMBERS[1]);
fs.writeFileSync(path.join(output, "differential-build-original.json"), receiptBytes);
const receipt = parseJson<BuildReceipt>(receiptBytes);
validateBuildReceipt(receipt, expectedBuildIdentity(root));
assert.equal(
  execFileSync(path.join(root, CLI_MEMBERS[0]), ["--version"], { encoding: "utf8" }).trim(),
  receipt.cliVersion,
);
const { stableTypeScriptRuntimePath } = (await import(
  pathToFileURL(path.join(root, "tests/tooling/support/typecheck-dependency.ts")).href
)) as RuntimePathModule;
const provider = fs.realpathSync(stableTypeScriptRuntimePath(root));
const providerSha256 = hash(fs.readFileSync(provider));
assert.equal(providerSha256, pins.providerSha256);
const providerVersion = execFileSync(provider, ["--version"], { encoding: "utf8" }).trim();
assert.equal(providerVersion, "Version 7.0.2");
assert(fs.statSync(path.join(root, "tests/node_modules/vue/package.json")).isFile());
write("identity.json", {
  schema: "vize.editor.completion.cross-run-qualification.v1",
  sourceHead: pins.sourceHead,
  testedMerge: pins.testedMerge,
  sourceTree: pins.sourceTree,
  diagnostic: {
    driver: process.env.QA_DRIVER_SHA,
    run: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
  },
  producer: {
    run: pins.producerRun,
    artifact: pins.artifact,
    identity: envelope.identity,
    receiptSha256: hash(envelopeBytes),
    archiveSha256: hash(fs.readFileSync(archive)),
    members: envelope.members,
  },
  provider: { path: provider, sha256: providerSha256, version: providerVersion },
  sourceFiles: pins.sourceFiles,
  originalTestsUnmodified: true,
  qualification:
    "Original completion owning tests executed in a distinct diagnostic run using a byte-verified existing source binary. This is not same-run shared-source-cli restore qualification.",
});
const environment: NodeJS.ProcessEnv = {
  ...process.env,
  VIZE_LSP_BIN: path.join(root, CLI_MEMBERS[0]),
  VIZE_LSP_REQUIRE_SOURCE_BUILD: "1",
  VIZE_TEST_REQUIRE_TSGO: "1",
  CORSA_PATH: provider,
};
for (const name of [
  "NODE_TEST_CONTEXT",
  "CORSA_BIN",
  "CORSA_EXECUTABLE",
  "TSGO_PATH",
  "TSGO_EXECUTABLE",
  "TSRS_PATH",
  "TSRS_EXECUTABLE",
  "VIZE_SOURCE_CLI_RECEIPT_SHA256",
  "VIZE_SOURCE_CLI_USE_RECEIPT_SHA256",
])
  delete environment[name];
const tasks: readonly Task[] = [
  { name: "original-two-stdio", files: pins.originalTests, tests: 58 },
  {
    name: "all-152-fixtures",
    files: ["tests/tooling/lsp-versioned-lint-manifest.test.ts"],
    tests: 4,
  },
  { name: "all-343-history", files: ["tests/tooling/differential-lsp-history.test.ts"], tests: 4 },
];
const results: TaskResult[] = [];
for (const task of tasks) {
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", ...task.files], {
    cwd: root,
    env: environment,
    encoding: "utf8",
    timeout: 480000,
    maxBuffer: 32 * 1024 * 1024,
  });
  fs.writeFileSync(path.join(output, `${task.name}.tap`), result.stdout ?? "");
  fs.writeFileSync(path.join(output, `${task.name}.stderr`), result.stderr ?? "");
  const record: TaskResult = {
    name: task.name,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
    tests: result.stdout?.match(/^# tests (\d+)$/m)?.[1],
    pass: result.stdout?.match(/^# pass (\d+)$/m)?.[1],
    fail: result.stdout?.match(/^# fail (\d+)$/m)?.[1],
    skipped: result.stdout?.match(/^# skipped (\d+)$/m)?.[1],
  };
  results.push(record);
  write("tasks.json", results);
  console.log(JSON.stringify(record));
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
  assert.equal(record.tests, String(task.tests));
  assert.equal(record.pass, String(task.tests));
  assert.equal(record.fail, "0");
  assert.equal(record.skipped, "0");
}
const { LspWire } = (await import(
  pathToFileURL(path.join(root, "tests/differential/lsp-wire.ts")).href
)) as WireModule;
const { loadHistoryManifest, runHistoryCase } = (await import(
  pathToFileURL(path.join(root, "tests/differential/lsp-history.ts")).href
)) as HistoryModule;
const { loadLspManifest } = (await import(
  pathToFileURL(path.join(root, "tests/differential/lsp-manifest.ts")).href
)) as ManifestModule;
const { sourceLspRuntimeEnvironment } = (await import(
  pathToFileURL(path.join(root, "tests/tooling/support/lsp/runtime-environment.ts")).href
)) as EnvironmentModule;
const selectedProvider = sourceLspRuntimeEnvironment(root).CORSA_PATH;
assert(selectedProvider);
assert.equal(fs.realpathSync(selectedProvider), provider);
const loaded = loadLspManifest(path.join(root, "tests/_fixtures/differential/lsp/manifest.json"));
assert.equal(loaded.cases.length, 152);
const history = loadHistoryManifest(root);
assert.equal(history.cases.length, 343);
const selected = history.cases.find(
  ({ data }) => data.id === "lsp/fix-history/member-completion-without-vue-extras-3936",
);
assert(selected);
const stop = LspWire.prototype.stop;
LspWire.prototype.stop = async function (this: WireInstance, ...args: Parameters<WireStop>) {
  const save = () => {
    for (const [name, chunks] of [
      ["client", this.clientChunks],
      ["server", this.serverChunks],
      ["stderr", this.stderrChunks],
    ] as const)
      fs.writeFileSync(path.join(output, `3936-${name}.bin`), Buffer.concat(chunks));
    write("3936-transport.json", {
      exitStatus: this.exitStatus,
      signal: this.signal,
      processError: this.processError,
      serverBytes: this.serverBytes,
    });
  };
  save();
  try {
    return await stop.apply(this, args);
  } finally {
    save();
  }
};
const captured = await runHistoryCase(selected.data, path.join(root, CLI_MEMBERS[0]), {
  capture: true,
});
write("3936-records.json", captured.records);
write("3936-expected.json", selected.expected);
assert.deepEqual(captured.records, selected.expected, "new differences require explicit review");
const bytes = fs.readFileSync(path.join(output, "3936-server.bin"));
const completionRecord = captured.records[3];
assert(completionRecord);
const completionResult = completionRecord.result;
assert(isJsonObject(completionResult));
write("3936-summary.json", {
  wireBytes: bytes.length,
  wireSha256: hash(bytes),
  count: completionResult.count,
  captureMode: true,
  originalInputsUnchanged: true,
  wireBudgetUnchanged: true,
});
assert.equal(completionResult.count, 1074);
const summary = {
  tasks: results,
  sourceFilesUnchanged: Object.entries(pins.sourceFiles).every(
    ([file, sha256]) => hash(read(file)) === sha256,
  ),
  binaryUnchanged: hash(read(CLI_MEMBERS[0])) === pins.binarySha256,
  providerUnchanged: hash(fs.readFileSync(provider)) === pins.providerSha256,
  sourceCheckoutUnmodified: git("status", "--porcelain") === "",
  fixtureCases: loaded.cases.length,
  historyCases: history.cases.length,
};
write("completion.json", summary);
assert(
  Object.entries(summary)
    .filter(([key]) => key.endsWith("Unchanged") || key === "sourceCheckoutUnmodified")
    .every(([, value]) => value === true),
);
