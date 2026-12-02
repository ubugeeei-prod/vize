/** Authenticate the complete original archive; derive copies without rewriting producer receipts. */
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRetainedCli, isSourceRecords, isBinaryRecords, object, readJson } from "./schema.ts";
import { assertNormalArtifact, type NormalArtifact } from "./scoped-status.ts";
import { base, head, sides, sha, type Side } from "./types.ts";

export const PRODUCER = {
  driver: "f29bab8a27b6fe46aaad318beffc1c8fd9db531f",
  run: 46953042604,
  attempt: 1,
  job: 143719481002,
  artifact: 15657008244,
  repositoryId: 1123610216,
  artifactName: "shared-project-discovery-shipping-96a067b03dae28c6ffdd7aec7d90b604a9a16219",
  zipSha256: "c1b0a2c41af334378d2cfe29936a8733548897c5f8debb5e2108212ab3d1de72",
  zipBytes: 61186729,
  files: 2870,
  extractedBytes: 140007546,
  inventorySha256: "503f93b84187ad9009e5985764773c6938b02478d38883e658749548d14c3f12",
  assessmentSha256: "21ea9cbd4116faf22eefb31d883b525c0cbe48984605e82cc1c95bdfe15938a7",
  scheduleSha256: "6ff052e06523ec828ca54eeffad37e68bc1584e3c7945c9e136a1a2e776d11b2",
} as const;
export const producerRoot = path.resolve("evidence/producer");
export const producerContents = path.join(producerRoot, "contents");
const apiRoot = "https://api.github.com/repos/ubugeeei-prod/vize";
type Inventory = { path: string; bytes: number; sha256: string }[];
export type ReusedCli = {
  source: string;
  tree: string;
  cli: {
    path: string;
    sha256: string;
    bytes: number;
    copyMeaning: "byte-exact producer normal ELF";
  };
  producer: {
    run: number;
    attempt: number;
    driver: string;
    zipSha256: string;
    entry: string;
    receiptPath: string;
    receiptSha256: string;
    sourcePath: string;
  };
};
export type ReuseRecords = Record<Side, ReusedCli>;
function write(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
function git(root: string, ...args: string[]): string {
  const run = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.signal, null);
  return run.stdout.trim();
}
function isInventory(value: unknown): value is Inventory {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        object(row) &&
        typeof row.path === "string" &&
        typeof row.bytes === "number" &&
        Number.isSafeInteger(row.bytes) &&
        row.bytes >= 0 &&
        typeof row.sha256 === "string" &&
        /^[a-f0-9]{64}$/u.test(row.sha256),
    )
  );
}
function inventory(): Inventory {
  const bytes = readFileSync(".qualification/producer-inventory.json");
  assert.equal(sha(bytes), PRODUCER.inventorySha256);
  const rows: unknown = JSON.parse(bytes.toString("utf8"));
  assert(isInventory(rows));
  assert.equal(rows.length, PRODUCER.files);
  assert.equal(
    rows.reduce((sum, row) => sum + row.bytes, 0),
    PRODUCER.extractedBytes,
  );
  return rows;
}
function safeEntry(file: string): void {
  assert(
    file.length > 0 &&
      !path.posix.isAbsolute(file) &&
      !file.includes("\\") &&
      !file.split("/").some((part) => part === ".." || part === "."),
    "exact safe archive path",
  );
}
export function authenticateMetadata(run: unknown, artifact: unknown): void {
  assert(object(run) && object(artifact));
  assert.equal(run.id, PRODUCER.run);
  assert.equal(run.run_attempt, PRODUCER.attempt);
  assert.equal(run.head_sha, PRODUCER.driver);
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "failure");
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.path, ".github/workflows/03-source-comparison.yml");
  assert(object(run.repository));
  assert.equal(run.repository.id, PRODUCER.repositoryId);
  assert.equal(run.repository.full_name, "ubugeeei-prod/vize");
  assert.equal(artifact.id, PRODUCER.artifact);
  assert.equal(artifact.name, PRODUCER.artifactName);
  assert.equal(artifact.size_in_bytes, PRODUCER.zipBytes);
  assert.equal(artifact.digest, `sha256:${PRODUCER.zipSha256}`);
  assert.equal(artifact.expired, false);
  assert(object(artifact.workflow_run));
  const workflow = artifact.workflow_run;
  assert.equal(workflow.id, PRODUCER.run);
  assert.equal(workflow.head_sha, PRODUCER.driver);
  assert.equal(workflow.repository_id, PRODUCER.repositoryId);
}
async function api(file: string, url: string, token: string): Promise<unknown> {
  const result = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(30000),
  });
  const bytes = Buffer.from(await result.arrayBuffer());
  writeFileSync(path.join(producerRoot, file), bytes);
  write(path.join(producerRoot, `${file}.http.json`), {
    status: result.status,
    path: new URL(url).pathname,
    sha256: sha(bytes),
  });
  assert.equal(result.status, 200, "producer API metadata");
  const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return value;
}
export async function downloadProducer(): Promise<void> {
  assert.equal(existsSync(producerRoot), false, "new producer receipt owner");
  mkdirSync(producerRoot, { recursive: true });
  const token = process.env.GH_TOKEN;
  assert(typeof token === "string" && token.length > 0);
  const run = await api(
    "run-attempt-1.json",
    `${apiRoot}/actions/runs/${PRODUCER.run}/attempts/1`,
    token,
  );
  const artifact = await api(
    "artifact.json",
    `${apiRoot}/actions/artifacts/${PRODUCER.artifact}`,
    token,
  );
  authenticateMetadata(run, artifact);
  const url = `${apiRoot}/actions/artifacts/${PRODUCER.artifact}/zip`;
  let response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
    redirect: "manual",
    signal: AbortSignal.timeout(30000),
  });
  const status = response.status;
  const location = response.headers.get("location");
  if (status === 302) {
    assert(location && new URL(location).protocol === "https:");
    response = await fetch(location, { redirect: "error", signal: AbortSignal.timeout(120000) });
  }
  write(path.join(producerRoot, "download-started.json"), {
    producer: PRODUCER,
    apiStatus: status,
    archiveStatus: response.status,
    storageOrigin: location ? new URL(location).origin : new URL(url).origin,
    startedAt: new Date().toISOString(),
  });
  assert.equal(response.status, 200);
  assert(response.body);
  const partial = path.join(producerRoot, "archive.zip.partial"),
    descriptor = openSync(partial, "wx");
  const hash = createHash("sha256");
  let bytes = 0,
    failure: string | null = null;
  try {
    for await (const chunk of response.body) {
      const value = Buffer.from(chunk);
      let offset = 0;
      while (offset < value.length) offset += writeSync(descriptor, value, offset);
      bytes += value.length;
      hash.update(value);
    }
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  } finally {
    closeSync(descriptor);
  }
  const digest = hash.digest("hex");
  write(path.join(producerRoot, "download-outcome.json"), {
    bytes,
    sha256: digest,
    error: failure,
  });
  assert.equal(failure, null);
  assert.equal(bytes, PRODUCER.zipBytes);
  assert.equal(digest, PRODUCER.zipSha256);
  renameSync(partial, path.join(producerRoot, "archive.zip"));
  chmodSync(path.join(producerRoot, "archive.zip"), 0o444);
}
function tool(command: string, args: string[], owner: string): Buffer {
  const result = spawnSync(command, args, { maxBuffer: 8 * 1024 * 1024, timeout: 180000 });
  mkdirSync(owner, { recursive: true });
  writeFileSync(path.join(owner, "stdout.bin"), result.stdout ?? Buffer.alloc(0));
  writeFileSync(path.join(owner, "stderr.bin"), result.stderr ?? Buffer.alloc(0));
  write(path.join(owner, "outcome.json"), {
    command,
    args,
    status: result.status,
    signal: result.signal,
    error: result.error?.message ?? null,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
  return result.stdout;
}
export function authenticateArchive(archive: string, root: string): void {
  const bytes = readFileSync(archive);
  assert.equal(bytes.length, PRODUCER.zipBytes);
  assert.equal(sha(bytes), PRODUCER.zipSha256);
  assert.equal(existsSync(root), false, "new exact archive extraction owner");
  const expected = inventory();
  const listing = new TextDecoder("utf-8", { fatal: true })
    .decode(tool("unzip", ["-Z", "-1", archive], path.join(producerRoot, "unzip-list")))
    .trimEnd()
    .split("\n");
  listing.forEach(safeEntry);
  assert.equal(new Set(listing).size, listing.length);
  assert.deepEqual([...listing].sort(), expected.map((row) => row.path).sort());
  tool("unzip", ["-tq", archive], path.join(producerRoot, "unzip-test"));
  mkdirSync(root);
  tool("unzip", ["-q", archive, "-d", root], path.join(producerRoot, "unzip-extract"));
  const found: string[] = [];
  const walk = (directory: string) => {
    for (const name of readdirSync(directory)) {
      const file = path.join(directory, name),
        info = lstatSync(file);
      assert(!info.isSymbolicLink(), "producer archive has no substituted symlinks");
      if (info.isDirectory()) walk(file);
      else {
        assert(info.isFile());
        found.push(path.relative(root, file).split(path.sep).join("/"));
      }
    }
  };
  walk(root);
  assert.deepEqual(found.sort(), expected.map((row) => row.path).sort());
  for (const row of expected) {
    const file = path.join(root, row.path),
      actual = readFileSync(file);
    assert.equal(actual.length, row.bytes, row.path);
    assert.equal(sha(actual), row.sha256, row.path);
    chmodSync(file, 0o444);
  }
  write(path.join(producerRoot, "archive-authenticated.json"), {
    producer: PRODUCER,
    verifiedFiles: expected.length,
    verifiedBytes: PRODUCER.extractedBytes,
    completeProducerArchiveRetained: true,
    producerReceiptsRewritten: false,
  });
}
function isReuseRecords(value: unknown): value is ReuseRecords {
  return (
    object(value) &&
    Object.keys(value).length === 2 &&
    sides.every((side) => {
      const row = value[side];
      return (
        object(row) &&
        typeof row.source === "string" &&
        typeof row.tree === "string" &&
        object(row.cli) &&
        typeof row.cli.path === "string" &&
        typeof row.cli.sha256 === "string" &&
        typeof row.cli.bytes === "number" &&
        row.cli.copyMeaning === "byte-exact producer normal ELF" &&
        object(row.producer) &&
        row.producer.run === PRODUCER.run &&
        row.producer.attempt === 1 &&
        row.producer.driver === PRODUCER.driver &&
        row.producer.zipSha256 === PRODUCER.zipSha256 &&
        typeof row.producer.entry === "string" &&
        typeof row.producer.receiptPath === "string" &&
        typeof row.producer.receiptSha256 === "string" &&
        typeof row.producer.sourcePath === "string"
      );
    })
  );
}
export function readReusedRecords(): ReuseRecords {
  const records = readJson("evidence/reused-binaries.json", isReuseRecords);
  for (const side of sides) {
    const row = records[side];
    assert.equal(row.source, side === "base" ? base : head);
    assert.equal(row.cli.path, path.resolve("evidence", `${side}-vize`));
    assert.equal(row.producer.entry, `${side}-vize`);
    assert.equal(
      row.producer.receiptPath,
      path.join(producerContents, `${side}-cli-retained.json`),
    );
    assert.equal(sha(readFileSync(row.producer.receiptPath)), row.producer.receiptSha256);
    const pinnedReceipt = inventory().find((entry) => entry.path === `${side}-cli-retained.json`);
    assert(pinnedReceipt);
    assert.equal(
      row.producer.receiptSha256,
      pinnedReceipt.sha256,
      "original producer receipt bytes remain unchanged",
    );
    const original = readJson(row.producer.receiptPath, isRetainedCli);
    assert.equal(original.source, row.source);
    assert.equal(original.tree, row.tree);
    assert.equal(original.cli.sourcePath, row.producer.sourcePath);
    assert.equal(original.cli.sha256, row.cli.sha256);
    assert.equal(original.cli.bytes, row.cli.bytes);
    const info = lstatSync(row.cli.path);
    assert(info.isFile() && !info.isSymbolicLink());
    assert.equal(info.mode & 0o777, 0o555);
    assert.equal(info.size, row.cli.bytes);
    assert.equal(sha(readFileSync(row.cli.path)), row.cli.sha256);
    assertNormalArtifact({
      side,
      source: row.source,
      tree: row.tree,
      path: row.cli.path,
      sourcePath: row.producer.sourcePath,
      sha256: row.cli.sha256,
      bytes: row.cli.bytes,
    });
  }
  return records;
}
export function bindReusedNormalArtifact(side: Side, row: ReusedCli): NormalArtifact {
  const result = {
    side,
    source: row.source,
    tree: row.tree,
    path: row.cli.path,
    sourcePath: row.producer.sourcePath,
    sha256: row.cli.sha256,
    bytes: row.cli.bytes,
  };
  assertNormalArtifact(result);
  return Object.freeze(result);
}
export function bindProducer(): void {
  authenticateMetadata(
    JSON.parse(readFileSync(path.join(producerRoot, "run-attempt-1.json"), "utf8")),
    JSON.parse(readFileSync(path.join(producerRoot, "artifact.json"), "utf8")),
  );
  authenticateArchive(path.join(producerRoot, "archive.zip"), producerContents);
  const sources = readJson(path.join(producerContents, "sources.json"), isSourceRecords);
  const binaryRecords = readJson(path.join(producerContents, "binaries.json"), isBinaryRecords);
  const plan: unknown = JSON.parse(
    readFileSync(path.join(producerContents, "shipping-build-plan.json"), "utf8"),
  );
  assert(object(plan) && object(plan.locks) && object(plan.recipes));
  assert.equal(plan.base, base);
  assert.equal(plan.head, head);
  assert.equal(plan.profile, "unmodified release fat-LTO 1CGU normal allocator; default features");
  assert.equal(plan.target, "x86_64-unknown-linux-gnu.2.17");
  assert.equal(plan.version, "0.474.0");
  assert(object(plan.observer) && object(plan.observer.files));
  assert.equal(plan.observer.source, "392b2e363fc3cbf3b3b5b45990d91963b9d6fc75");
  assert.equal(Object.keys(plan.observer.files).length, 2);
  for (const [file, expected] of Object.entries(plan.observer.files)) {
    assert(typeof expected === "string");
    assert.equal(sha(readFileSync(file)), expected, "unchanged common observer source");
  }
  const contractsBytes = readFileSync(".qualification/negative-source-contracts.json");
  assert.equal(
    sha(contractsBytes),
    "32166a76016329605cf542bbec729b2d4e4474dfa95dc823827c56df673c5374",
  );
  const contracts: unknown = JSON.parse(contractsBytes.toString("utf8"));
  assert(object(contracts) && object(contracts.sources));
  const mappings: Partial<ReuseRecords> = {};
  for (const side of sides) {
    const sourceRoot = path.resolve(side),
      original = readJson(path.join(producerContents, `${side}-cli-retained.json`), isRetainedCli),
      source = sources[side];
    assert.equal(source.head, side === "base" ? base : head);
    assert.equal(original.source, source.head);
    assert.equal(original.tree, source.tree);
    assert.equal(git(sourceRoot, "rev-parse", "HEAD"), source.head);
    assert.equal(git(sourceRoot, "rev-parse", "HEAD^{tree}"), source.tree);
    assert.equal(git(sourceRoot, "status", "--porcelain", "--untracked-files=no"), "");
    const negativeSources: unknown = contracts.sources[source.head];
    assert(object(negativeSources));
    assert.equal(Object.keys(negativeSources).length, 6);
    for (const [file, expected] of Object.entries(negativeSources)) {
      assert(typeof expected === "string");
      assert.equal(
        sha(execFileSync("git", ["-C", sourceRoot, "show", `HEAD:${file}`])),
        expected,
        `${side} source-derived exact negative contract`,
      );
    }
    for (const [file, hash] of Object.entries(source.sourceFiles))
      assert.equal(
        sha(execFileSync("git", ["-C", sourceRoot, "show", `HEAD:${file}`])),
        hash,
        `${side}/${file}`,
      );
    for (const entry of Object.entries(plan.locks)) {
      const file: string = entry[0],
        lockHash: unknown = entry[1];
      assert(typeof lockHash === "string");
      assert.equal(sha(execFileSync("git", ["-C", sourceRoot, "show", `HEAD:${file}`])), lockHash);
    }
    const recipes: unknown = plan.recipes[side];
    assert(object(recipes));
    assert.equal(Object.keys(recipes).length, 11);
    for (const [file, hash] of Object.entries(recipes)) {
      assert(typeof hash === "string");
      assert.equal(
        sha(execFileSync("git", ["-C", sourceRoot, "show", `HEAD:${file}`])),
        hash,
        `producer shipping recipe ${side}/${file}`,
      );
    }
    assert.deepEqual(original.cli, binaryRecords[side].cli);
    assert.equal(
      original.compiler.sha256,
      "5073422953727c9427a76b7fce03aa9404da46315e5a1e4965389512a41e8db0",
    );
    assert(original.compiler.version.startsWith("rustc 1.100.0 (0ef1bc386 2026-11-09)\n"));
    assert.equal(original.compiler.target, "x86_64-unknown-linux-gnu");
    const from = path.join(producerContents, `${side}-vize`),
      target = path.resolve("evidence", `${side}-vize`);
    assert.equal(existsSync(target), false);
    assert.equal(sha(readFileSync(from)), original.cli.sha256);
    copyFileSync(from, target);
    chmodSync(target, 0o555);
    const mapping: ReusedCli = {
      source: original.source,
      tree: original.tree,
      cli: {
        path: target,
        sha256: original.cli.sha256,
        bytes: original.cli.bytes,
        copyMeaning: "byte-exact producer normal ELF",
      },
      producer: {
        run: PRODUCER.run,
        attempt: 1,
        driver: PRODUCER.driver,
        zipSha256: PRODUCER.zipSha256,
        entry: `${side}-vize`,
        receiptPath: path.join(producerContents, `${side}-cli-retained.json`),
        receiptSha256: sha(readFileSync(path.join(producerContents, `${side}-cli-retained.json`))),
        sourcePath: original.cli.sourcePath,
      },
    };
    bindReusedNormalArtifact(side, mapping);
    mappings[side] = mapping;
    assert.equal(sha(readFileSync(target)), original.cli.sha256);
  }
  write("evidence/reused-binaries.json", mappings);
  readReusedRecords();
  assert.equal(
    sha(readFileSync(".qualification/producer-assessment.json")),
    PRODUCER.assessmentSha256,
  );
  assert.equal(
    sha(readFileSync(path.join(producerContents, "frozen-schedule.json"))),
    PRODUCER.scheduleSha256,
  );
  assert.equal(sha(readFileSync(".qualification/frozen-schedule.json")), PRODUCER.scheduleSha256);
  write("evidence/producer-diagnostics-reference.json", {
    producer: PRODUCER,
    archiveContents: producerContents,
    assessment: ".qualification/producer-assessment.json",
    assessmentSha256: PRODUCER.assessmentSha256,
    oldDiagnosticScenarios: 16,
    oldDiagnosticTriplets: 288,
    oldTimedDiagnosticSamples: 864,
    oldPreflightSamples: 80,
    oldRawCalls: 944,
    rerunDiagnosticCalls: 0,
    newShippingAuthority: false,
    unresolvedAdmissionRelative: {
      ratio: 1.231438151496493,
      ci: [1.1972896930904728, 1.2446533548119616],
      state: "causal risk held; cannot be erased by shipping results",
    },
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "download") await downloadProducer();
  else {
    assert.equal(process.argv[2], "bind");
    bindProducer();
  }
}
