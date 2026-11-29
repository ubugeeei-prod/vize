/** Fail-closed custody controls; no native build, benchmark or production image extraction. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { writeZip, zipEntries } from "../../support/archive/zip.ts";
import { extractVerified, parseJSON, validateProducer } from "./native-target-host-artifact.ts";
import type { ReplayPolicy } from "./native-target-host-artifact.ts";
import { hash, roles } from "./native-target-host-common.ts";

const policy = parseJSON(
  fs.readFileSync(new URL("./native-target-host-replay.json", import.meta.url)),
) as ReplayPolicy;
const names = [
  "Test the dependency union, shared walks, cycles and freshness",
  "Test measurement controls",
  "Test shared native dependency path normalization",
  "Test complete owned and shared target packets",
  "Test default Vite host measurement controls",
  "Test config membership against the previous normalization",
  "Compare exact source images across threads and chunk sizes",
  "Compare default Vite cold builds and watcher-driven client and SSR edits",
];

function metadata() {
  return [
    {
      id: policy.runId,
      run_attempt: 1,
      head_sha: policy.productAnchor,
      path: policy.workflowPath,
      event: "workflow_dispatch",
      status: "completed",
      conclusion: "failure",
      repository: { full_name: policy.repository },
    },
    {
      id: policy.artifact,
      expired: false,
      size_in_bytes: policy.zipBytes,
      digest: `sha256:${policy.zipSHA256}`,
      workflow_run: { id: policy.runId, head_sha: policy.productAnchor },
    },
    {
      id: policy.jobId,
      run_id: policy.runId,
      steps: names.map((name, index) => ({
        name,
        status: "completed",
        conclusion: index === names.length - 1 ? "failure" : "success",
      })),
    },
  ] as const;
}

void test("the exact failed host but complete native producer is required", () => {
  validateProducer(policy, ...metadata());
  for (const [index, field, wrong] of [
    [0, "head_sha", "0".repeat(40)],
    [0, "run_attempt", 2],
    [0, "path", "other.yml"],
    [0, "event", "pull_request"],
    [0, "status", "in_progress"],
    [1, "id", 1],
    [1, "expired", true],
    [1, "size_in_bytes", 1],
    [1, "digest", `sha256:${"0".repeat(64)}`],
    [2, "run_id", 1],
  ] as const) {
    const values: readonly Record<string, unknown>[] = structuredClone(metadata());
    const value = values[index];
    assert(value);
    value[field] = wrong;
    assert.throws(() => validateProducer(policy, values[0], values[1], values[2]));
  }
  for (let index = 0; index < names.length - 1; index++) {
    const values = metadata(),
      step = values[2].steps[index];
    assert(step);
    step.conclusion = "failure";
    assert.throws(() => validateProducer(policy, ...values));
  }
  const missing = metadata();
  missing[2].steps.pop();
  assert.throws(() => validateProducer(policy, ...missing));
  const duplicate = metadata();
  duplicate[2].steps.push({ ...duplicate[2].steps[0]! });
  assert.throws(() => validateProducer(policy, ...duplicate));
});

void test("wrong archive size or hash stops before any extraction", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "native-artifact-wrong-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const archive = path.join(root, "bad.zip"),
    output = path.join(root, "output");
  fs.writeFileSync(archive, "untrusted bytes");
  fs.mkdirSync(output);
  await assert.rejects(extractVerified(archive, output, policy));
  await assert.rejects(
    extractVerified(archive, output, { ...policy, zipBytes: fs.statSync(archive).size }),
  );
  assert.deepEqual(fs.readdirSync(output), []);
});

function fixture(reportChange?: (report: Record<string, unknown>) => void) {
  const images = {
    base: Buffer.from("base fixture bytes"),
    head: Buffer.from("head fixture bytes"),
    aa: Buffer.from("base fixture bytes"),
  };
  const current = structuredClone(policy);
  for (const role of roles) current.images[role].sha256 = hash(images[role]);
  const report: Record<string, unknown> = {
    status: "measured",
    samples: Array.from({ length: 567 }, () => null),
    vue: Array.from({ length: 21 }, () => null),
    recipe: { features: "napi,legacy", profile: "ci-opt" },
    sources: Object.fromEntries(
      roles.map((role) => {
        const expected = current.images[role];
        return [
          role,
          {
            sha: expected.source,
            tree: expected.tree,
            token: expected.token,
            imageSha256: expected.sha256,
            cargoArgs: [
              "build",
              "--locked",
              "--profile",
              "ci-opt",
              "-p",
              "vize_vitrine",
              "--features",
              "napi,legacy",
            ],
          },
        ];
      }),
    ),
  };
  reportChange?.(report);
  const reportBytes = Buffer.from(JSON.stringify(report)),
    features = Buffer.from("{}\n"),
    lock = Buffer.from('{"lock":true}\n');
  current.reportSHA256 = hash(reportBytes);
  current.featuresSHA256 = hash(features);
  current.packageLockSHA256 = hash(lock);
  const members = [
    { name: "report.json", data: reportBytes },
    { name: "default-vite-host/cargo-features.json", data: features },
    { name: "default-vite-host/consumer/package-lock.json", data: lock },
    { name: "base.node", data: images.base },
    { name: "head.node", data: images.head },
    { name: "not-selected.txt", data: "every member retains its own CRC" },
  ];
  return { current, members };
}

async function withArchive(
  bytes: Buffer,
  current: ReplayPolicy,
  verify: (archive: string, output: string, current: ReplayPolicy) => Promise<void>,
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "native-artifact-fixture-"));
  try {
    const archive = path.join(root, "fixture.zip"),
      output = path.join(root, "output");
    fs.writeFileSync(archive, bytes);
    fs.mkdirSync(output);
    await verify(archive, output, { ...current, zipBytes: bytes.length, zipSHA256: hash(bytes) });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

void test("all ZIP members and exact report and provider bytes pass before roles are returned", async () => {
  const { current, members } = fixture();
  await withArchive(writeZip(members), current, async (archive, output, expected) => {
    const images = await extractVerified(archive, output, expected);
    assert.equal(images.base, images.aa);
    assert.equal(hash(fs.readFileSync(images.head)), expected.images.head.sha256);
    assert.equal(hash(fs.readFileSync(path.join(output, "report.json"))), expected.reportSHA256);
    assert.deepEqual(fs.readdirSync(output).sort(), [
      "base.node",
      "head.node",
      "producer-cargo-features.json",
      "producer-package-lock.json",
      "report.json",
    ]);
  });
});

void test("a corrupt unselected member fails its CRC before any selected output", async () => {
  const { current, members } = fixture(),
    bytes = writeZip(members),
    entry = zipEntries(bytes).find((row) => row.name === "not-selected.txt");
  assert(entry);
  const offset = entry.localHeaderOffset + 30 + Buffer.byteLength(entry.name);
  bytes[offset] = (bytes[offset] ?? 0) ^ 1;
  await withArchive(bytes, current, async (archive, output, expected) => {
    await assert.rejects(extractVerified(archive, output, expected), /CRC/u);
    assert.deepEqual(fs.readdirSync(output), []);
  });
});

void test("missing, duplicate, malformed or aliased ZIP names fail closed", async () => {
  const { current, members } = fixture();
  for (const inputs of [
    members.filter((row) => row.name !== "report.json"),
    [...members, members[0]!],
    members.map((row) =>
      row.name === "report.json" ? { ...row, name: "report.json\0alias" } : row,
    ),
  ])
    await withArchive(writeZip(inputs), current, async (archive, output, expected) => {
      await assert.rejects(extractVerified(archive, output, expected));
    });
  const bytes = writeZip(members),
    entry = zipEntries(bytes)[0];
  assert(entry);
  bytes[entry.localHeaderOffset + 30] = 0xff;
  await withArchive(bytes, current, async (archive, output, expected) => {
    await assert.rejects(extractVerified(archive, output, expected), /names must match/u);
    assert.deepEqual(fs.readdirSync(output), []);
  });
});

void test("changed report recipes, packet counts or source providers cannot reuse images", async () => {
  for (const change of [
    (report: Record<string, unknown>) => {
      report.samples = [];
    },
    (report: Record<string, unknown>) => {
      report.vue = [];
    },
    (report: Record<string, unknown>) => {
      report.recipe = { features: "napi,legacy,dyn-symbols", profile: "ci-opt" };
    },
    (report: Record<string, unknown>) => {
      report.sources = {};
    },
  ]) {
    const { current, members } = fixture(change);
    await withArchive(writeZip(members), current, async (archive, output, expected) => {
      await assert.rejects(extractVerified(archive, output, expected));
    });
  }
  const { current, members } = fixture();
  current.images.head.sha256 = "0".repeat(64);
  await withArchive(writeZip(members), current, async (archive, output, expected) => {
    await assert.rejects(extractVerified(archive, output, expected));
  });
});

void test("JSON byte decoding rejects invalid UTF-8 and malformed JSON", () => {
  assert.deepEqual(parseJSON(Buffer.from('{"ok":true}')), { ok: true });
  assert.throws(() => parseJSON(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])));
  assert.throws(() => parseJSON(Buffer.from('{"missing":')));
});
