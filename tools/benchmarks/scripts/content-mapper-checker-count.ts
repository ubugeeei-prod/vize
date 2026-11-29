/** Fixed same-source official-TS7 count contrast; no build or default-policy change. */
import assert from "node:assert/strict";
import { relative } from "node:path";
import type { Consumer } from "./content-mapper-provider-runtime.ts";

export const CHECKER_COUNT_PLAN = {
  schema: "vize.ts7-checker-count-cohort.v1",
  ready: false,
  providerAuthoritySha256: "7128aac1badf655ee797889cbf6864ddbbd7391d5294164438520ea09216a0b6",
  source: "7225d5fc548b9d042ec2e43bb621643877e385e3",
  tree: "f089d2f9d446f37f3a21d869ed94df031553158f",
  artifactId: 15294451298,
  imageSha256: "286dd5dcc3cef21cf034071e8cc0e125258d25b253a6a79b45c179e33d870741",
  imageBytes: 77976912,
  token: "cec2e264baa5f1576193479a7479148a",
  officialCheckerSha256: "a183b1956edbe7e7d98f2249858eedf2d8a9790809cc4909db1276e202faaa70",
  officialCheckerBytes: 24522912,
  nodeSha256: "bf9112eb83a827dc9f9c8d19bb7bddcbf00f7b2fedae18fdcaee05406981f20a",
  nodeVersion: "v24.14.1",
  sharedGlobalsSha256: "d2cc4d1e40b40dac7e6362a3532ba92e9cefc4d7272a345f73f096919aba390e",
  corpusId: "vue-1000",
  corpusSha256: "f6ac9b340df6ec78c303cd427fe758ad44c0c02798f7c0e57ec0fee74a53d12a",
  consumerCheckers: {
    A: null,
    B: 16,
    C: null,
  },
  orders: [
    ["A", "B", "C"],
    ["B", "C", "A"],
    ["C", "A", "B"],
    ["C", "B", "A"],
    ["B", "A", "C"],
    ["A", "C", "B"],
  ],
  firstImageSamples: 3,
  balancedSamples: 18,
  totalSamples: 21,
} as const;

export function validateCheckerCountPlan(value: unknown, authorityHash: string): void {
  assert.deepEqual(value, { ...CHECKER_COUNT_PLAN, ready: true });
  assert.equal(authorityHash, CHECKER_COUNT_PLAN.providerAuthoritySha256);
}

/** Every variant must be the same source delivery, with independent physical images. */
export function requireCheckerCountConsumers(consumers: Consumer[]): void {
  assert.deepEqual(
    consumers.map((item) => item.id),
    ["A", "B", "C"],
  );
  const reference = consumers[0]!;
  const bytes = (consumer: Consumer) =>
    Object.fromEntries(
      Object.entries(consumer.immutable).map(([file, digest]) => [
        relative(consumer.root, file),
        digest,
      ]),
    );
  const inodes = new Set<string>();
  for (const consumer of consumers) {
    assert.equal(consumer.image.sha256, CHECKER_COUNT_PLAN.imageSha256);
    assert.equal(consumer.image.bytes, CHECKER_COUNT_PLAN.imageBytes);
    assert.equal(consumer.expectedToken, CHECKER_COUNT_PLAN.token);
    assert.equal(consumer.hosts["ts7-default"].sha256, CHECKER_COUNT_PLAN.officialCheckerSha256);
    assert.equal(consumer.hosts["ts7-default"].bytes, CHECKER_COUNT_PLAN.officialCheckerBytes);
    assert.equal(
      bytes(consumer)["node_modules/vize/virtual-ts-globals.d.ts"],
      CHECKER_COUNT_PLAN.sharedGlobalsSha256,
    );
    assert.deepEqual(consumer.packages, reference.packages);
    assert.deepEqual(bytes(consumer), bytes(reference));
    inodes.add(`${consumer.image.dev}:${consumer.image.ino}`);
  }
  assert.equal(inodes.size, 3, "all three source images need independent physical inodes");
}
