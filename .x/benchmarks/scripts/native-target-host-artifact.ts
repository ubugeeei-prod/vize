/** Reuse one frozen native producer; observer revisions never replace product authority. */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { digestFile, digestToFile } from "../../support/compat/github/artifact-payload-files.ts";
import {
  readZip,
  readZipEntry,
  zipEntryChunks,
} from "../../support/compat/github/artifact-payload-zip.ts";
import { hash, roles } from "./native-target-host-common.ts";
import type { SourceRole } from "./imported-props-types.ts";

type ObjectValue = Record<string, unknown>;
export interface ReplayPolicy {
  runId: number;
  runAttempt: number;
  productAnchor: string;
  workflowPath: string;
  repository: string;
  artifact: number;
  jobId: number;
  zipBytes: number;
  zipSHA256: string;
  reportSHA256: string;
  featuresSHA256: string;
  packageLockSHA256: string;
  allowedObserverFiles: string[];
  images: Record<
    SourceRole,
    {
      member: string;
      source: string;
      tree: string;
      token: string;
      sha256: string;
    }
  >;
}

const successfulSteps = [
  "Test the dependency union, shared walks, cycles and freshness",
  "Test measurement controls",
  "Test shared native dependency path normalization",
  "Test complete owned and shared target packets",
  "Test default Vite host measurement controls",
  "Test config membership against the previous normalization",
  "Compare exact source images across threads and chunk sizes",
];
const failedHostStep = "Compare default Vite cold builds and watcher-driven client and SSR edits";

function object(value: unknown): ObjectValue {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as ObjectValue;
}

/** Refuse malformed UTF-8 instead of silently replacing source or JSON bytes. */
export function parseJSON(bytes: Uint8Array): unknown {
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
  ) as unknown;
}

export function validateProducer(
  policy: ReplayPolicy,
  runValue: unknown,
  artifactValue: unknown,
  jobValue: unknown,
): void {
  const run = object(runValue),
    artifact = object(artifactValue),
    job = object(jobValue);
  assert.equal(run.id, policy.runId);
  assert.equal(run.run_attempt, policy.runAttempt);
  assert.equal(run.head_sha, policy.productAnchor);
  assert.equal(run.path, policy.workflowPath);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.status, "completed");
  assert.equal(run.conclusion, "failure");
  assert.equal(object(run.repository).full_name, policy.repository);
  assert.equal(artifact.id, policy.artifact);
  assert.equal(artifact.expired, false);
  assert.equal(artifact.size_in_bytes, policy.zipBytes);
  assert.equal(artifact.digest, `sha256:${policy.zipSHA256}`);
  assert.equal(object(artifact.workflow_run).id, policy.runId);
  assert.equal(object(artifact.workflow_run).head_sha, policy.productAnchor);
  assert.equal(job.id, policy.jobId);
  assert.equal(job.run_id, policy.runId);
  assert(Array.isArray(job.steps));
  const steps = new Map<string, ObjectValue>();
  for (const value of job.steps as unknown[]) {
    const step = object(value);
    assert.equal(typeof step.name, "string");
    assert(!steps.has(step.name as string), "producer step names must be unique");
    steps.set(step.name as string, step);
  }
  for (const name of successfulSteps) {
    assert.equal(steps.get(name)?.status, "completed");
    assert.equal(steps.get(name)?.conclusion, "success");
  }
  assert.equal(steps.get(failedHostStep)?.conclusion, "failure");
}

/** The frozen original has a plain single-disk directory and ASCII names, not ZIP64. */
function checkedEntries(archive: string) {
  const entries = readZip(archive),
    fd = fs.openSync(archive, "r");
  const read = (offset: number, length: number) => {
    const bytes = Buffer.alloc(length);
    assert.equal(fs.readSync(fd, bytes, 0, length, offset), length, "complete ZIP field required");
    return bytes;
  };
  try {
    const size = fs.fstatSync(fd).size,
      tailLength = Math.min(size, 65557),
      tail = read(size - tailLength, tailLength);
    let end = -1;
    for (let index = tail.length - 22; index >= 0; index--)
      if (
        tail.readUInt32LE(index) === 0x06054b50 &&
        index + 22 + tail.readUInt16LE(index + 20) === tail.length
      ) {
        end = index;
        break;
      }
    assert(end >= 0, "exact ZIP directory end required");
    assert.equal(tail.readUInt16LE(end + 4), 0);
    assert.equal(tail.readUInt16LE(end + 6), 0);
    assert.equal(tail.readUInt16LE(end + 8), entries.length);
    assert.equal(tail.readUInt16LE(end + 10), entries.length);
    assert(entries.length < 0xffff, "the frozen producer has no ZIP64 directory");
    const offset = tail.readUInt32LE(end + 16),
      directorySize = tail.readUInt32LE(end + 12);
    assert.equal(offset + directorySize, size - tailLength + end);
    const directory = read(offset, directorySize),
      names = new Set<string>();
    let cursor = 0;
    for (const entry of entries) {
      assert.equal(directory.readUInt32LE(cursor), 0x02014b50);
      const length = directory.readUInt16LE(cursor + 28),
        raw = directory.subarray(cursor + 46, cursor + 46 + length);
      // Every original name is ASCII; do not invent a replacement/CP437 fallback.
      assert(
        raw.every((byte) => byte >= 0x20 && byte < 0x7f),
        "exact frozen ASCII member name required",
      );
      assert.equal(new TextDecoder("utf-8", { fatal: true }).decode(raw), entry.name);
      assert(!names.has(entry.name), "duplicate ZIP member");
      names.add(entry.name);
      const local = read(entry.offset, 30);
      assert.equal(local.readUInt32LE(0), 0x04034b50);
      assert.equal(local.readUInt16LE(6), entry.flags);
      assert.equal(local.readUInt16LE(8), entry.method);
      assert.equal(local.readUInt16LE(26), raw.length);
      assert(
        read(entry.offset + 30, raw.length).equals(raw),
        "raw local and directory names must match",
      );
      cursor +=
        46 + length + directory.readUInt16LE(cursor + 30) + directory.readUInt16LE(cursor + 32);
    }
    assert.equal(cursor, directory.length);
    return entries;
  } finally {
    fs.closeSync(fd);
  }
}

export async function extractVerified(
  archive: string,
  output: string,
  policy: ReplayPolicy,
): Promise<Record<SourceRole, string>> {
  assert.equal(fs.statSync(archive).size, policy.zipBytes);
  assert.equal(await digestFile(archive), policy.zipSHA256);
  const entries = checkedEntries(archive);
  // Complete every member's CRC and size BEFORE writing any selected body.
  for (const entry of entries)
    for await (const chunk of zipEntryChunks(archive, entry)) assert(Buffer.isBuffer(chunk));
  const member = (name: string) => {
    const entry = entries.find((row) => row.name === name);
    assert(entry, `missing exact ZIP member ${name}`);
    return entry;
  };
  for (const [name, destination, expected] of [
    ["report.json", "report.json", policy.reportSHA256],
    [
      "default-vite-host/cargo-features.json",
      "producer-cargo-features.json",
      policy.featuresSHA256,
    ],
    [
      "default-vite-host/consumer/package-lock.json",
      "producer-package-lock.json",
      policy.packageLockSHA256,
    ],
  ] as const) {
    const bytes = await readZipEntry(archive, member(name));
    assert.equal(hash(bytes), expected);
    fs.writeFileSync(path.join(output, destination), bytes);
  }
  const report = object(parseJSON(fs.readFileSync(path.join(output, "report.json"))));
  assert.equal(report.status, "measured");
  assert(Array.isArray(report.samples) && report.samples.length === 567);
  assert(Array.isArray(report.vue) && report.vue.length === 21);
  assert.equal(object(report.recipe).features, "napi,legacy");
  assert.equal(object(report.recipe).profile, "ci-opt");
  const sources = object(report.sources),
    images = {} as Record<SourceRole, string>;
  for (const role of roles) {
    const expected = policy.images[role],
      actual = object(sources[role]);
    for (const [field, key] of [
      ["sha", "source"],
      ["tree", "tree"],
      ["token", "token"],
      ["imageSha256", "sha256"],
    ] as const)
      assert.equal(actual[field], expected[key]);
    assert.deepEqual(actual.cargoArgs, [
      "build",
      "--locked",
      "--profile",
      "ci-opt",
      "-p",
      "vize_vitrine",
      "--features",
      "napi,legacy",
    ]);
    assert(["base.node", "head.node"].includes(expected.member));
    const destination = path.resolve(output, expected.member);
    if (!fs.existsSync(destination))
      await digestToFile(
        zipEntryChunks(archive, member(expected.member)),
        fs.openSync(destination, "wx"),
      );
    assert.equal(await digestFile(destination), expected.sha256);
    images[role] = destination;
  }
  assert.equal(images.base, images.aa);
  return images;
}

async function main(): Promise<void> {
  const policyPath = new URL("./native-target-host-replay.json", import.meta.url);
  const policy = parseJSON(fs.readFileSync(policyPath)) as ReplayPolicy;
  assert.equal(process.platform, "linux");
  assert.equal(process.env.NATIVE_TARGET_REPLAY_RUN, String(policy.runId));
  assert.equal(process.env.IMPORTED_PROPS_BASE_SHA, policy.images.base.source);
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(process.argv.length, 3, "one output directory argument required");
  const root = path.resolve(import.meta.dirname, "../../..");
  const git = (...args: string[]) =>
    new TextDecoder("utf-8", { fatal: true })
      .decode(execFileSync("git", args, { cwd: root }))
      .trim();
  const observer = git("rev-parse", "HEAD");
  assert.equal(observer, process.env.GITHUB_SHA);
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
  const changed = git("diff", "--name-only", policy.productAnchor, "HEAD").split("\n");
  assert(changed.length > 0 && changed.every((name) => policy.allowedObserverFiles.includes(name)));
  const authority = {
    sha: observer,
    tree: git("rev-parse", "HEAD^{tree}"),
    productAnchor: policy.productAnchor,
    changedFiles: changed,
    fileSHA256: Object.fromEntries(
      changed.map((name) => [name, hash(fs.readFileSync(path.join(root, name)))]),
    ),
  };
  const token = process.env.GH_TOKEN;
  assert(token, "GitHub token required");
  const base = `https://api.github.com/repos/${policy.repository}/actions/`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const api = async (suffix: string) => {
    const response = await fetch(base + suffix, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(60000),
    });
    assert.equal(response.status, 200);
    return parseJSON(new Uint8Array(await response.arrayBuffer()));
  };
  const run = await api(`runs/${policy.runId}`),
    artifact = await api(`artifacts/${policy.artifact}`),
    job = await api(`jobs/${policy.jobId}`);
  validateProducer(policy, run, artifact, job);
  const argument = process.argv[2];
  assert(argument);
  const output = path.resolve(argument);
  assert(!fs.existsSync(output), "a replay needs a fresh host directory");
  fs.mkdirSync(output, { recursive: true });
  for (const [name, data] of [
    ["producer-run", run],
    ["producer-artifact", artifact],
    ["producer-job", job],
  ] as const)
    fs.writeFileSync(path.join(output, `${name}.json`), JSON.stringify(data, null, 2) + "\n");
  const redirect = await fetch(base + `artifacts/${policy.artifact}/zip`, {
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(redirect.status, 302, "the authenticated artifact redirect is required");
  const location = redirect.headers.get("Location");
  assert(location);
  assert.equal(new URL(location).protocol, "https:");
  // Start a separate request: GitHub credentials NEVER follow the signed storage URL.
  const response = await fetch(location, { signal: AbortSignal.timeout(180000) });
  assert.equal(response.status, 200);
  const body = response.body;
  assert(body);
  async function* chunks() {
    const reader = body!.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
  }
  const archive = path.join(output, "producer-original.zip");
  await digestToFile(chunks(), fs.openSync(archive, "wx"));
  const images = await extractVerified(archive, output, policy);
  const receipt = {
    schema: "vize.nativeTargetReplayAuthority.v1",
    policySHA256: hash(fs.readFileSync(policyPath)),
    observer: authority,
    producerRun: policy.runId,
    artifact: policy.artifact,
    zipSHA256: await digestFile(archive),
    allOriginalCRCs: true,
    images,
    reportSHA256: await digestFile(path.join(output, "report.json")),
    packageLockSHA256: await digestFile(path.join(output, "producer-package-lock.json")),
    featuresSHA256: await digestFile(path.join(output, "producer-cargo-features.json")),
  };
  fs.writeFileSync(
    path.join(output, "replay-authority.json"),
    JSON.stringify(receipt, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      observer,
      product: policy.productAnchor,
      artifact: policy.artifact,
      roles: Object.keys(images),
      rebuilds: 0,
    }),
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main();
