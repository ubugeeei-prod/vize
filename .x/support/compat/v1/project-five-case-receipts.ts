import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CHECK_VUE_MODES } from "./check-five-case.ts";
import { compilerPlatform, type CompilerReceiptContext } from "./compiler-five-case-receipts.ts";
import { fileSha256 } from "./compiler-five-case-validation.ts";
import { verifyNativeLibc } from "./native-libc.ts";
import { buildV1SupportMatrix } from "./support-matrix.ts";
import {
  buildV1FiveCaseShardPlan,
  digestV1FiveCaseValue as digest,
  sealV1FiveCaseReceipt,
  sealV1FiveCaseReceiptBundle,
  V1_FIVE_CASE_RECEIPT_SCHEMA,
  V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
  validateV1FiveCaseReceiptBundles,
  type V1FiveCasePacketIdentity,
  type V1FiveCaseReceiptBody,
} from "./five-case-receipts.ts";

/** What a product worker observed in one process, on one native image. */
export interface ProjectCapture<Project> {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  muslLoader?: string;
  binary: string;
  sha256: string;
  token: string | null;
  projects: Project[];
}

/** A product that runs as a command in an installed project, once per case. */
export interface ProjectProduct<Project> {
  id: string;
  worker: string;
  /** What the worker runs, from the checkout; the packaged launcher if absent. */
  target?: string;
  /** Workspace directories and the frozen fixtures they install, by Vue mode if absent. */
  installs?: Readonly<Record<string, string>>;
  projects: () => Project[];
  selectors: () => ReturnType<typeof buildV1SupportMatrix>["caseSelectors"];
  packet: (projects: Project[], selector: string) => V1FiveCasePacketIdentity;
  /** The part of Musea this product runs, for a selector that asks for every part. */
  museaIntegration?: V1FiveCaseReceiptBody["museaIntegration"];
}

const fixtureDirectory = "tests/fixtures/qualification/v1-check-five-case";

export function projectBundles<Project>(
  product: ProjectProduct<Project>,
  context: CompilerReceiptContext,
  binary: string,
  attempts: Array<ProjectCapture<Project>>,
) {
  assert.equal(attempts.length, 2);
  const platform = compilerPlatform(context);
  const version = context.runtimeBun ?? context.runtimeNode?.slice(1).split(".")[0];
  assert.ok(version, "missing observed host runtime");
  assert.ok(context.runtimeBun ? version === "1.3.14" : version === "22" || version === "24");
  assert.match(context.buildToken, /^[0-9a-f]{32}$/u);
  const expected = product.projects();
  for (const capture of attempts) {
    assert.equal(capture.bun, context.runtimeBun);
    assert.equal(capture.node, context.runtimeBun ? "v24.3.0" : context.runtimeNode);
    assert.equal(capture.os, platform.os);
    assert.equal(capture.architecture, platform.architecture);
    verifyNativeLibc(platform, capture);
    assert.equal(capture.binary, binary);
    assert.equal(capture.sha256, context.binarySha256);
    assert.equal(capture.token, context.buildToken);
    assert.deepEqual(capture.projects, expected);
  }
  const matrix = buildV1SupportMatrix();
  const selectors = product.selectors();
  const fixtureSha256 = digest(expected);
  const identity = {
    mode: "release" as const,
    sourceSha: context.candidate,
    candidateSha: context.candidate,
    runId: context.run,
    runAttempt: context.runAttempt,
  };
  const bundles = buildV1FiveCaseShardPlan(matrix, "release", 8).shards.flatMap((shard) => {
    const owner = { ...identity, shardIndex: shard.index, shardTotal: shard.total };
    const receipts = selectors
      .filter((row) => shard.selectorIds.includes(row.id))
      .map((selector) => {
        const runtime = {
          name: context.runtimeBun ? "bun" : "node",
          version,
          ...platform,
          vue: selector.vue,
        };
        return sealV1FiveCaseReceipt({
          ...owner,
          schema: V1_FIVE_CASE_RECEIPT_SCHEMA,
          id: product.id + ":" + selector.id,
          ...(selector.requiredQualificationSets.includes("musea-vue3-integrations")
            ? { museaIntegration: product.museaIntegration }
            : {}),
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
          sourcePacket: product.packet(attempts[0]!.projects, selector.id),
          candidatePacket: product.packet(attempts[1]!.projects, selector.id),
        });
      });
    return receipts.length
      ? [
          sealV1FiveCaseReceiptBundle({
            ...owner,
            schema: V1_FIVE_CASE_RECEIPT_BUNDLE_SCHEMA,
            id: product.id + ":shard-" + shard.index,
            receipts,
          }),
        ]
      : [];
  });
  validateV1FiveCaseReceiptBundles(matrix, bundles);
  return bundles;
}

const vueModeInstalls = Object.fromEntries(
  Object.keys(CHECK_VUE_MODES).map((vue) => ["vue-" + vue, `${fixtureDirectory}/vue-${vue}`]),
);

/** Each project is installed from its own frozen lockfile. */
function installWorkspace(
  root: string,
  workspace: string,
  installs: Readonly<Record<string, string>>,
) {
  const windowsNpm = path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
  const npm = process.platform === "win32" ? [process.execPath, windowsNpm] : ["npm"];
  for (const [name, fixture] of Object.entries(installs)) {
    const project = path.join(workspace, name);
    mkdirSync(project);
    for (const file of ["package.json", "package-lock.json"])
      copyFileSync(path.join(root, fixture, file), path.join(project, file));
    execFileSync(npm[0]!, [...npm.slice(1), "ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
      cwd: project,
      stdio: "inherit",
    });
  }
}

/**
 * Runs the product, by default the packaged launcher in `cli/npm/vize/bin`, on the
 * native image that the qualification job already built.
 */
export function produceProjects<Project>(
  product: ProjectProduct<Project>,
  shared: CompilerReceiptContext,
  root: string,
  binary: string,
  raw: string,
  bundles: string,
  executable: string,
) {
  const target = path.join(root, product.target ?? "cli/npm/vize/bin/vize");
  const installs = product.installs ?? vueModeInstalls;
  const locks = Object.values(installs).map((fixture) => `${fixture}/package-lock.json`);
  const context = {
    ...shared,
    dependencySha256: digest({
      shared: shared.dependencySha256,
      locks: Object.fromEntries(locks.map((file) => [file, fileSha256(path.join(root, file))])),
    }),
  };
  const attempts = ["source", "candidate"].map((lane) => {
    const directory = path.join(raw, `${product.id}-${lane}`);
    mkdirSync(directory);
    const output = path.join(directory, "capture.json");
    const workspace = realpathSync(mkdtempSync(path.join(tmpdir(), "vize-project-")));
    try {
      installWorkspace(root, workspace, installs);
      const { status, signal, error, stdout, stderr } = spawnSync(
        executable,
        [path.join(root, ".x/support/compat/v1", product.worker), target, workspace, output],
        { cwd: root, encoding: "utf8", timeout: 300_000 },
      );
      const result = { status, signal, error: error?.message ?? null, stdout, stderr };
      writeFileSync(path.join(directory, "process.json"), JSON.stringify(result, null, 2));
      assert.deepEqual(result, { status: 0, signal: null, error: null, stdout: "", stderr: "" });
      return JSON.parse(readFileSync(output, "utf8")) as ProjectCapture<Project>;
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
  const verified = projectBundles(product, context, binary, attempts);
  for (const bundle of verified)
    writeFileSync(
      path.join(bundles, product.id + "-" + bundle.shardIndex + ".json"),
      JSON.stringify(bundle, null, 2),
      { flag: "wx" },
    );
  console.log(
    `Verified ${product.selectors().length} ${product.id} selectors through ${product.target ?? "the packaged launcher"} in two independent processes`,
  );
  return { context, bundles: verified };
}
