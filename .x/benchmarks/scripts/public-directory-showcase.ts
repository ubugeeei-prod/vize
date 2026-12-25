/** Publish complete audited shipping-CLI observations, without collecting timings. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "oxfmt";
const root = fileURLToPath(new URL("../../../", import.meta.url));
type Metrics = { cpuUs: number; wallNs: number; maxRssKiB: number };
type Row = {
  case: { id: string; operation: string; paddingEntries: number; filename: string };
  jobs: { replica: string; base: Metrics; head: Metrics; medianPairedRatios: Metrics }[];
};
const record = JSON.parse(
  readFileSync(resolve(root, "tools/benchmarks/results/public-directory-cli.json"), "utf8"),
) as {
  schema: string;
  run: number;
  driver: string;
  versions: { base: string; head: string };
  cohorts: Row[];
  jobs: { audit: { normalSamples: number; warmupSamples: number } }[];
};
assert.equal(record.schema, "vize.publicDirectoryCli.v1");
assert.equal(record.cohorts.length, 12);
assert.equal(record.jobs.length, 2);
assert(
  record.jobs.every((job) => job.audit.normalSamples === 480 && job.audit.warmupSamples === 48),
);
const change = (ratio: number) => {
  const value = Math.abs((ratio - 1) * 100).toFixed(1);
  return value === "0.0" ? "0.0%" : `${ratio < 1 ? "−" : "+"}${value}%`;
};
const range = (values: number[]) => {
  const ends = [change(Math.min(...values)), change(Math.max(...values))];
  return ends[0] === ends[1] ? ends[0] : ends.join("…");
};
const target = record.cohorts.find((row) => row.case.id === "lint-eight-imports-10000");
assert(target && target.jobs.every((job) => job.medianPairedRatios.cpuUs < 1));
const inline = record.cohorts.find((row) => row.case.id === "lint-inline-10000");
assert(inline);
const inlineChange = range(inline.jobs.map((job) => job.medianPairedRatios.cpuUs));
const reductions = target.jobs.map((job) => 100 * (1 - job.medianPairedRatios.cpuUs));
const savings = [Math.min(...reductions), Math.max(...reductions)]
  .map((value) => value.toFixed(1))
  .join("–");
const label = (row: Row, ja: boolean) => {
  const shape =
    row.case.filename === "Inline.vue"
      ? ja
        ? "inline 対照"
        : "inline control"
      : ja
        ? "型 import 8 個"
        : "8 type imports";
  return `${row.case.operation} · ${shape} · ${row.case.paddingEntries.toLocaleString("en-US")}${row.case.paddingEntries === 2000 ? " / 128 B" : ""}`;
};
for (const language of ["en", "ja"] as const) {
  const ja = language === "ja";
  const table = [
    ja
      ? "| ケース | CPU ms: ジョブ1 | ジョブ2 | CPU 変化 | 経過時間変化 | ピーク子 RSS 変化 |"
      : "| Case | CPU ms: job 1 | Job 2 | CPU change | Wall change | Peak child RSS change |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...record.cohorts.map(
      (row) =>
        `| ${label(row, ja)} | ${row.jobs.map((job) => `${(job.base.cpuUs / 1000).toFixed(3)} → ${(job.head.cpuUs / 1000).toFixed(3)}`).join(" | ")} | ${range(row.jobs.map((job) => job.medianPairedRatios.cpuUs))} | ${range(row.jobs.map((job) => job.medianPairedRatios.wallNs))} | ${range(row.jobs.map((job) => job.medianPairedRatios.maxRssKiB))} |`,
    ),
  ].join("\n");
  const absoluteTable = [
    ja
      ? "| ケース | ジョブ | 経過 ms: 前 → 後 | ピーク子 RSS MiB: 前 → 後 |"
      : "| Case | Job | Wall ms: base → head | Peak child RSS MiB: base → head |",
    "| --- | ---: | ---: | ---: |",
    ...record.cohorts.flatMap((row) =>
      row.jobs.map(
        (job) =>
          `| ${label(row, ja)} | ${job.replica} | ${(job.base.wallNs / 1e6).toFixed(3)} → ${(job.head.wallNs / 1e6).toFixed(3)} | ${(job.base.maxRssKiB / 1024).toFixed(3)} → ${(job.head.maxRssKiB / 1024).toFixed(3)} |`,
      ),
    ),
  ].join("\n");
  const body = [
    "---",
    `title: ${ja ? "公開 CLI の型 import パフォーマンス" : "Published CLI type-import performance"}`,
    "---",
    "",
    ja ? "# 公開 CLI の型 import パフォーマンス" : "# Published CLI type-import performance",
    "",
    ja
      ? `**公開済み ${record.versions.head} は、型 import 8 個・追加ファイル10,000個の単一 SFC の lint で、${record.versions.base} より CPU 時間が ${savings}% 減少しました。** Blacksmith の独立した2ジョブで、実際の配布バイナリを比較しています。`
      : `**Published ${record.versions.head} uses ${savings}% less CPU than ${record.versions.base} to lint one SFC with eight type imports among 10,000 padding siblings.** Two independent Blacksmith jobs directly execute the shipping binaries.`,
    "",
    ja
      ? "各観測は warm filesystem 上の新規 standalone Rust CLI プロセスです。CPU 0・Rayon 1 worker、build は `--threads 1`。NPM ランチャーの起動やアプリ全体のビルド、LSP、checker/mapper の throughput を計測したものではありません。"
      : "Each observation starts a fresh standalone Rust CLI process on a warm filesystem, pinned to CPU 0 with one Rayon worker; build also uses `--threads 1`. The scope excludes npm-launcher startup, full application builds, LSP and checker/mapper throughput.",
    "",
    ja ? "## 全ケースと対照" : "## All cases and controls",
    "",
    ja
      ? `小規模ディレクトリと build はほぼ横ばいで、増加も残しています。inline の lint 対照の CPU 変化は ${inlineChange} です。これらを含む全12ケース・通常960観測を保持し、96ウォームアップ観測を明示的に除外しています。表の範囲はジョブ別のペア比中央値の最小〜最大で、ホスト間のプールや信頼区間ではありません。`
      : `Small directories and build change little, with increases retained. Inline lint CPU changes ${inlineChange}. All twelve cases and 960 normal observations remain; 96 warmup observations are explicitly excluded. Table ranges span the two job median paired ratios, without cross-host pooling or confidence intervals.`,
    "",
    table,
    "",
    ja
      ? "追加の兄弟数は、型モジュール8個と SFC 2個の固定フィクスチャ10個を除きます。2,000個のケースだけ追加ファイル名が128 Bで、他は11 Bです。絶対値は20観測の中央値、変化率は20ペアの比の中央値なので、絶対値同士の比とは異なる場合があります。"
      : "Padding counts exclude ten fixture files: eight type modules and two SFCs. Only the 2,000-padding case uses 128-byte padding names; others use 11 bytes. Absolute values are medians of twenty observations; changes are medians of twenty paired ratios, which may differ from ratios of absolute medians.",
    "",
    absoluteTable,
    "",
    ja ? "## 出力と計測の検証" : "## Product and measurement verification",
    "",
    ja
      ? "build は8個すべての runtime props が生成されることを確認し、生成 JS 全体を版・試行間でバイト比較します。lint は全 stdout/stderr が一致し、意図的な未定義参照の診断まで検証します。build の生ログもすべて保存し、診断比較では ANSI 色と既知の最終成功サマリーの経過時間だけを除きます。生成 JS の比較では除外・正規化をしません。"
      : "Build proves that all eight runtime props are emitted and compares every generated JavaScript byte across versions and trials. Lint matches all stdout/stderr and checks the planted undefined-reference diagnostic. Raw build logs are also retained; diagnostic comparison removes only ANSI color and the known final success-summary elapsed scalar. Generated JavaScript is compared without normalization.",
    "",
    ja
      ? "CPU は校正済み C observer による `wait4` user+system 時間、経過時間は fork/exec/wait を囲む `CLOCK_MONOTONIC_RAW`、RSS は子プロセスのピークです。busy・sleep・touch-memory の対照を先に通し、終了値と signal を検証します。各ケースは2ウォームアップペア後の20交互ペアです。ハードウェアカウンタやトレース時間はこの比較に使いません。"
      : "CPU is calibrated C-observer `wait4` user+system time; wall time uses `CLOCK_MONOTONIC_RAW` around fork/exec/wait. RSS is the child's peak. Busy, sleep and touched-memory controls run first, with exit and signal checks. Each cohort contains twenty alternating pairs after two warmup pairs. Hardware counters and traced time do not contribute to this comparison.",
    "",
    ja
      ? "両版とも公開アーカイブの digest と実行 ELF のハッシュを記録し、各実行前にも ELF を検証します。両候補コミットはバージョン情報だけの変更として監査済みで、対応する Rust ソースの差分はディレクトリ探索と回帰テストの2ファイルです。依存ロックとリリースワークフローは同一です。通常のバージョン情報・配布ビルド差分は公開バイナリ比較の一部に含まれます。"
      : "Both public archive digests and executed ELF hashes are recorded; ELF identity is checked before every invocation. Both candidate commits are audited as version-only changes. Their Rust source delta contains only the directory-probe implementation and its regression test; dependency locks and release workflows match. Normal version metadata and shipping-build differences remain part of this released-binary comparison.",
    "",
    `[${ja ? "Blacksmith 実行と生データ" : "Blacksmith run and raw observations"}](https://github.com/ubugeeei-prod/vize/actions/runs/${record.run}) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-directory-cli.json) · [${ja ? "固定した計測器" : "Immutable driver"}](https://github.com/ubugeeei-prod/vize/blob/${record.driver}/tools/ci/workflows/03-xray-runtime-calibration/scripts/public-directory-pair.py) · [${ja ? "関数全体・syscall・密な探索の対照" : "Full-function, syscall and dense-probe controls"}](../architecture/performance.md#${ja ? "linux-directory-cost-hints" : "type-imports-in-large-linux-directories"}).`,
    "",
    ja
      ? "生データ artifact は90日間保持します。公開前の12ケース検証は入力・出力の校正だけで、性能サンプルに含めていません。"
      : "Raw artifacts retain 90 days. The twelve-case preliminary validation qualifies inputs and products only and contributes no performance samples.",
    "",
  ].join("\n");
  const page = resolve(
    root,
    `docs/content/${ja ? "ja/" : ""}guide/standalone-cli-directory-performance.md`,
  );
  const formatted = await format(page, body);
  assert.equal(formatted.errors.length, 0);
  writeFileSync(page, formatted.code);
}
const readmePath = resolve(root, "README.md"),
  readme = readFileSync(readmePath, "utf8");
const summary = `<!-- benchmark:public-directory-readme:start -->\n\n**Published Rust lint, ${record.versions.head}:** one SFC with eight type imports among 10,000 padding siblings uses **${savings}% less CPU** than ${record.versions.base} on Blacksmith. Full diagnostics and emitted JavaScript match; small-directory, inline and build controls retain increases. [CPU/wall/RSS, all twelve cases and raw evidence](https://vizejs.dev/guide/standalone-cli-directory-performance).\n\n<!-- benchmark:public-directory-readme:end -->`;
const marker =
  /<!-- benchmark:public-directory-readme:start -->[\s\S]*?<!-- benchmark:public-directory-readme:end -->/u;
const updated = marker.test(readme)
  ? readme.replace(marker, summary)
  : readme.replace(/^\*\*Sparse Linux type worlds:\*\*.*$/mu, summary);
assert(marker.test(readme) || /^\*\*Sparse Linux type worlds:\*\*.*$/mu.test(readme));
const formatted = await format(readmePath, updated);
assert.equal(formatted.errors.length, 0);
writeFileSync(readmePath, formatted.code);
