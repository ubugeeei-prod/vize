import assert from "node:assert/strict";
import { test } from "node:test";
import { checkProduct } from "../../tools/support/compat/v1/check-five-case-receipts.ts";
import { mapperHostReceipts } from "../../tools/support/compat/v1/native-product-host.ts";
import { buildV1SupportMatrix } from "../../tools/support/compat/v1/support-matrix.ts";
import { mapperProduct } from "../../tools/support/compat/v1/mapper-five-case-receipts.ts";
import {
  mapperProjects,
  type MapperProject,
} from "../../tools/support/compat/v1/mapper-five-case.ts";
import {
  projectBundles,
  type ProjectCapture,
  type ProjectProduct,
} from "../../tools/support/compat/v1/project-five-case-receipts.ts";
import {
  CHECK_VUE_MODES,
  applyCheckEdit,
  checkProjects,
  type CheckProject,
} from "../../tools/support/compat/v1/check-five-case.ts";

const context = {
  platform: "linux",
  architecture: "x64",
  sourceKind: "sfc-js",
  candidate: "a".repeat(40),
  run: 81,
  runAttempt: 1,
  job: "compiler",
  fixtureSha256: "b".repeat(64),
  dependencySha256: "c".repeat(64),
  binarySha256: "d".repeat(64),
  buildToken: "e".repeat(32),
  runtimeNode: "v24.14.0",
} as const;
const binary = "/checkout/npm/native/vize-vitrine.linux-x64-gnu.node";

function attempt<Project>(product: ProjectProduct<Project>): ProjectCapture<Project> {
  return {
    node: context.runtimeNode,
    os: "linux",
    architecture: "x64",
    glibc: "2.39",
    binary,
    sha256: context.binarySha256,
    token: context.buildToken,
    projects: product.projects(),
  };
}

function sealsEverySelector<Project>(product: ProjectProduct<Project>, combinations: number) {
  const attempts = [attempt(product), attempt(product)];
  const receipts = projectBundles(product, context, binary, attempts).flatMap((b) => b.receipts);
  assert.deepEqual(
    receipts.map((r) => r.selectorId).toSorted(),
    product
      .selectors()
      .map((s) => s.id)
      .toSorted(),
  );
  assert.equal(new Set(receipts.map((r) => r.combinationId)).size, combinations);
  for (const receipt of receipts) assert.deepEqual(receipt.sourcePacket, receipt.candidatePacket);
}

function rejects<Project>(
  product: ProjectProduct<Project>,
  mutations: ReadonlyArray<(a: ProjectCapture<Project>) => void>,
) {
  assert.throws(() => projectBundles(product, context, binary, [attempt(product)]));
  const shared: Array<(a: ProjectCapture<Project>) => void> = [
    (a) => (a.token = null),
    (a) => (a.binary += ".other"),
    (a) => (a.sha256 = "0".repeat(64)),
    (a) => (a.node = "v22.0.0"),
    (a) => a.projects.pop(),
    (a) => a.projects.reverse(),
  ];
  for (const mutate of [...shared, ...mutations]) {
    const edited = attempt(product);
    mutate(edited);
    const both = [edited, structuredClone(edited)];
    assert.throws(() => projectBundles(product, context, binary, both));
  }
}

void test("vize check and the content mapper seal every selector they run", () => {
  sealsEverySelector(checkProduct, 10);
  sealsEverySelector(mapperProduct, 2);
});

void test("each project uses its selector's own Vue mode and refuses another mode", () => {
  for (const project of [...checkProjects(), ...mapperProjects()]) {
    assert.equal(
      project.tsconfig.vueCompilerOptions.target,
      CHECK_VUE_MODES[project.vue]!.target,
      project.combination,
    );
    assert.ok(project.control.status > 0, "the other mode's sources must fail");
  }
});

void test("a malformed edit and its repair start from the previous bytes", () => {
  for (const { cases } of checkProjects()) {
    const [clean, , , broken, repaired] = cases;
    for (const [index, file] of clean!.files.entries()) {
      const edited = applyCheckEdit(Buffer.from(file.text), broken!.edits![index]!);
      assert.equal(edited.toString("utf8"), broken!.files[index]!.text);
      assert.equal(
        applyCheckEdit(edited, repaired!.edits![index]!).toString("utf8"),
        repaired!.files[index]!.text,
      );
      assert.equal(repaired!.files[index]!.text, file.text);
    }
    assert.deepEqual(
      cases.map((row) => row.status),
      [0, 1, 1, 1, 0],
    );
  }
});

void test("stale or identically corrupted captures are rejected in both processes", () => {
  rejects<CheckProject>(checkProduct, [
    (a) => (a.projects[0]!.tsconfig.vueCompilerOptions.target = 3),
    (a) => (a.projects[0]!.cases[1]!.status = 0),
    (a) => (a.projects[0]!.cases[1]!.progress = ""),
    (a) => a.projects[0]!.cases[1]!.report.files[0]!.diagnostics.reverse(),
    (a) => a.projects[0]!.cases[1]!.report.files.reverse(),
    (a) => a.projects[0]!.cases[3]!.edits![0]!.start++,
    (a) => (a.projects[0]!.control.report.files[0]!.diagnostics = []),
  ]);
  rejects<MapperProject>(mapperProduct, [
    (a) => (a.projects[0]!.tsconfig.contentMappers = []),
    (a) => (a.projects[0]!.cases[1]!.status = 0),
    (a) => (a.projects[0]!.cases[1]!.stdout = ""),
    (a) => a.projects[0]!.cases[3]!.edits![0]!.start++,
    (a) => (a.projects[0]!.control.stdout = ""),
  ]);
});

void test("content mapper cases on one host admit only that host's rows", () => {
  const matrix = buildV1SupportMatrix();
  const hosts = [
    { platform: "darwin", architecture: "arm64", target: "aarch64-apple-darwin" },
    { platform: "win32", architecture: "x64", target: "x86_64-pc-windows-msvc" },
    { platform: "linux", architecture: "x64", target: "x86_64-unknown-linux-gnu" },
    { platform: "linux", architecture: "arm64", target: "aarch64-unknown-linux-musl" },
  ] as const;
  for (const { platform, architecture, target } of hosts)
    for (const runtime of ["bun-1.3.14", "node-22", "node-24"] as const) {
      const musl = target.endsWith("-musl");
      if (musl && runtime !== "node-24") continue;
      const bun = runtime.startsWith("bun");
      const node = runtime === "node-22" ? "v22.22.0" : "v24.14.0";
      const host = {
        ...context,
        platform,
        architecture,
        backend: "vdom" as const,
        ...(musl ? { libc: "musl" as const } : {}),
        ...(bun
          ? { runtimeNode: undefined, runtimeBun: "1.3.14" }
          : { runtimeNode: node, runtimeBun: undefined }),
      };
      const capture = {
        ...attempt(mapperProduct),
        os: platform,
        architecture,
        node: bun ? "v24.3.0" : node,
        ...(bun ? { bun: "1.3.14" } : {}),
        glibc: platform === "linux" && !musl ? "2.39" : null,
        ...(musl ? { muslLoader: "/lib/ld-musl-aarch64.so.1" } : {}),
      };
      const bundles = projectBundles(mapperProduct, host, binary, [
        capture,
        structuredClone(capture),
      ]);
      const rows = mapperHostReceipts(matrix, host, bundles);
      assert.equal(rows.length, 10);
      assert.deepEqual(
        [...new Set(rows.map((r) => String(r.row)))].toSorted(),
        ["2.7", "3.x"].map((vue) => `content-mapper/${vue}/analysis/${runtime}/${target}`),
      );
      assert.throws(() => mapperHostReceipts(matrix, host, bundles.slice(1)));
      assert.throws(() => mapperHostReceipts(matrix, { ...host, runAttempt: 2 }, bundles));
    }
});
