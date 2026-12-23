import assert from "node:assert/strict";
import {
  LSP_LAYOUTS,
  LSP_LANGUAGES,
  LSP_VUE_LINES,
  lspExamples,
  type LspSourceKind,
} from "./lsp-five-case.ts";
import type { LspCapture, LspRow } from "./lsp-five-case-worker.ts";
import type { V1QualificationIdentity } from "./qualification-admission.ts";
import {
  buildV1FiveCaseShardPlan,
  digestV1FiveCaseValue as digest,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  validateV1FiveCaseReceiptBundles,
} from "./five-case-receipts.ts";
import { V1_CASES, buildV1SupportMatrix, type V1Case } from "./support-matrix.ts";

/** A product whose cases are these documents, and the image that shows them. */
export interface LspProduct {
  id: string;
  /** The document kind behind each of the product's source kinds. */
  kinds: Record<string, LspSourceKind>;
  /** What the replay reports as its own version. */
  version: (context: LspReceiptContext) => string;
  exit: unknown;
  /** The editors that each show every document, in replay order. */
  hosts?: Record<string, { name: string; version: string; observes: string }>;
  /** Advertised editors that show nothing here, so the capture says so. */
  notDriven?: string[];
}
/** What a build without a release stamp says about itself. */
export const serverVersion = (version: string) => `vize-lsp ${version}-dev`;

export const LSP_SERVER: LspProduct = {
  id: "lsp-server",
  kinds: Object.fromEntries(
    (Object.keys(LSP_LANGUAGES) as LspSourceKind[]).map((kind) => [kind, kind]),
  ),
  version: ({ version }) => serverVersion(version),
  exit: { answer: null, code: 0, signal: null, trailingBytes: 0 },
};

export interface LspReceiptContext extends V1QualificationIdentity {
  job: string;
  node: string;
  binary: string;
  binarySha256: string;
  dependencySha256: string;
  /** The version the candidate's manifest declares. */
  version: string;
  /** The Vue release each lockfile installs, by Vue line. */
  vue: Record<string, string>;
}

const PLATFORM = {
  target: "x86_64-unknown-linux-gnu",
  os: "linux",
  architecture: "x64",
  libc: "glibc",
} as const;

/** The selectors this producer observes; every other one stays missing. */
export function lspSelectors(
  matrix: ReturnType<typeof buildV1SupportMatrix>,
  product: LspProduct = LSP_SERVER,
) {
  const lines: string[] = Object.keys(LSP_VUE_LINES);
  return matrix.caseSelectors.filter(
    (row) =>
      row.product === product.id &&
      lines.includes(row.vue) &&
      Object.hasOwn(product.kinds, row.sourceKind),
  );
}

export function productExamples(product: LspProduct) {
  const kinds = Object.values(product.kinds);
  return lspExamples().filter((example) => kinds.includes(example.sourceKind));
}

/** The rows a correct server produces, in replay order. */
export function expectedLspRows(product: LspProduct = LSP_SERVER): LspRow[] {
  const hosts = product.hosts ? Object.keys(product.hosts) : [undefined];
  return hosts.flatMap((host) =>
    productExamples(product).map((example) => ({
      ...(host === undefined ? {} : { host, observes: product.hosts![host]!.observes }),
      vue: example.vue,
      sourceKind: example.sourceKind,
      case: example.case,
      filename: example.filename,
      published: example.steps.map((step) => step.diagnostics),
      checked: example.steps.map(() => true),
      exit: structuredClone(product.exit),
    })),
  );
}

function packet(all: LspRow[], vue: string, sourceKind: string, kase: V1Case, hosts: number) {
  const rows = all.filter(
    (row) => row.vue === vue && row.sourceKind === sourceKind && row.case === kase,
  );
  assert.equal(rows.length, LSP_LAYOUTS.length * hosts);
  const examples = lspExamples().filter(
    (row) => row.vue === vue && row.sourceKind === sourceKind && row.case === kase,
  );
  return {
    diagnosticsSha256: digest(
      rows.map((row) => [
        ...(row.host ? [row.host, row.observes] : []),
        row.published,
        row.checked,
      ]),
    ),
    authoredRangesSha256: digest(
      rows.map((row, index) => ({
        filename: row.filename,
        texts: examples[index % examples.length]!.steps.map((step) => step.text),
        ranges: row.published.map((published) => published.map((d) => d.range)),
      })),
    ),
    editsSha256: digest(examples.map((example) => example.steps.map((step) => step.edit))),
    // A language server writes no files: the workers compared the saved bytes.
    generatedOutputSha256: digest(examples.map((example) => example.steps[0]!.text)),
    orderingSha256: digest(
      rows.map((row) => row.published.map((published) => published.map((d) => [d.source, d.code]))),
    ),
    exitBehaviorSha256: digest(rows.map((row) => row.exit)),
  };
}

export function lspBundles(
  context: LspReceiptContext,
  attempts: LspCapture[],
  product: LspProduct = LSP_SERVER,
) {
  assert.equal(attempts.length, 2);
  assert.match(context.node, /^v(?:22|24)\./u);
  for (const capture of attempts) {
    assert.equal(capture.node, context.node);
    assert.equal(capture.bun, undefined);
    assert.equal(capture.os, PLATFORM.os);
    assert.equal(capture.architecture, PLATFORM.architecture);
    assert.ok(capture.glibc, "GNU runtime must be observed");
    assert.equal(capture.muslLoader, undefined);
    assert.equal(capture.binary, context.binary);
    assert.equal(capture.sha256, context.binarySha256);
    assert.equal(capture.version, product.version(context));
    assert.deepEqual(capture.vue, context.vue);
    assert.deepEqual(capture.notDriven, product.notDriven);
    assert.deepEqual(capture.rows, expectedLspRows(product));
  }
  assert.deepEqual(attempts[0], attempts[1]);
  const matrix = buildV1SupportMatrix();
  const selectors = lspSelectors(matrix, product);
  assert.equal(
    selectors.length,
    Object.keys(LSP_VUE_LINES).length * Object.keys(product.kinds).length * V1_CASES.length,
    "every observed combination is a declared one",
  );
  const fixtureSha256 = digest(productExamples(product));
  const identity = {
    mode: "release" as const,
    sourceSha: context.candidate,
    candidateSha: context.candidate,
    runId: context.run,
    runAttempt: context.runAttempt,
  };
  const plan = buildV1FiveCaseShardPlan(matrix, "release", 8);
  const bundles = plan.shards.flatMap((shard) => {
    const owner = { ...identity, shardIndex: shard.index, shardTotal: shard.total };
    const receipts = selectors
      .filter((row) => shard.selectorIds.includes(row.id))
      .map((selector) => {
        const runtime = {
          name: "node",
          version: context.node.slice(1).split(".")[0]!,
          ...PLATFORM,
          vue: selector.vue,
        };
        const [source, candidate] = attempts.map((attempt) =>
          packet(
            attempt.rows,
            selector.vue,
            product.kinds[selector.sourceKind]!,
            selector.case,
            product.hosts ? Object.keys(product.hosts).length : 1,
          ),
        );
        return sealV1FiveCaseReceipt({
          ...owner,
          schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
          id: `${product.id}:${selector.id}`,
          selectorId: selector.id,
          selectorSha256: selector.selectorSha256,
          combinationId: selector.combinationId,
          case: selector.case,
          job: context.job,
          outcome: "passed",
          reason: null,
          fixtureSha256,
          dependencySha256: context.dependencySha256,
          runtime,
          runtimeSha256: digest(runtime),
          sourceBinarySha256: attempts[0]!.sha256,
          candidateBinarySha256: attempts[1]!.sha256,
          sourcePacket: source!,
          candidatePacket: candidate!,
        });
      });
    if (receipts.length === 0) return [];
    return [
      sealV1FiveCaseReceiptBundle({
        ...owner,
        schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
        id: `${product.id}:shard-${shard.index}`,
        receipts,
      }),
    ];
  });
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  return bundles;
}
