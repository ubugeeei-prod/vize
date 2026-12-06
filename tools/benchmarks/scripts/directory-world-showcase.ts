/** Render audited source measurements; this program never collects timings. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "oxfmt";

const root = fileURLToPath(new URL("../../../", import.meta.url));
type Row = { id: string; en: string; ja: string; ratios: number[] };
type Metrics = { cpuNs: number; wallNs: number };
const record = JSON.parse(
  readFileSync(resolve(root, "tools/benchmarks/results/linux-directory-worlds.json"), "utf8"),
) as {
  schema: string;
  jobs: unknown[];
  chart: Row[];
  cohorts: {
    case: { operation: string; entries: number; case?: string };
    jobs: { base: Metrics; head: Metrics; medianPairedCpuRatio: number }[];
  }[];
};
assert.equal(record.schema, "vize.linuxDirectoryWorlds.v1");
assert.equal(record.jobs.length, 2);
assert.equal(record.chart.length, 11);
for (const row of record.chart) {
  assert.equal(row.ratios.length, 2);
  assert(row.ratios.every((v) => Number.isFinite(v) && v > 0));
}

const change = (ratio: number) =>
  `${ratio < 1 ? "−" : "+"}${Math.abs((ratio - 1) * 100).toFixed(1)}`;
const range = (ratios: number[]) =>
  `${change(Math.min(...ratios))}…${change(Math.max(...ratios))}%`;
const magnitudeRange = (ratios: number[], separator: string) => {
  const values = ratios.map((ratio) => Math.abs((ratio - 1) * 100));
  return [Math.min(...values), Math.max(...values)]
    .map((value) => value.toFixed(1))
    .join(separator);
};
for (const language of ["en", "ja"] as const) {
  const ja = language === "ja";
  const worldRows = record.cohorts
    .filter((r) => r.case.operation === "descriptor_world_and_properties")
    .sort(
      (a, b) =>
        a.case.entries - b.case.entries || String(a.case.case).localeCompare(String(b.case.case)),
    );
  const table = [
    ja
      ? "| 追加の兄弟ファイル | 型ワールド | CPU µs: ジョブ 1 | CPU µs: ジョブ 2 | ペアごとの CPU 変化 |"
      : "| Padding siblings | Type world | CPU µs: job 1 | CPU µs: job 2 | Paired CPU change |",
    "| ---: | --- | ---: | ---: | ---: |",
    ...worldRows.map(
      (r) =>
        `| ${r.case.entries.toLocaleString("en-US")} | ${r.case.case} | ${r.jobs.map((j) => `${(j.base.cpuNs / 1000).toFixed(2)} → ${(j.head.cpuNs / 1000).toFixed(2)}`).join(" | ")} | ${range(r.jobs.map((j) => j.medianPairedCpuRatio))} |`,
    ),
  ].join("\n");
  const cli = record.chart.slice(8);
  const single = cli.find((row) => row.id === "single-large-directory");
  const batch = cli.find((row) => row.id === "flat-1000");
  assert(single && batch && single.ratios.every((ratio) => ratio < 1));
  const savings = magnitudeRange(single.ratios, ja ? "〜" : "–");
  const batchChange = ja
    ? `${change(Math.min(...batch.ratios))}〜${change(Math.max(...batch.ratios))}%`
    : `${change(Math.min(...batch.ratios))}% to ${change(Math.max(...batch.ratios))}%`;
  const denseChange = (entries: number) => {
    const row = worldRows.find(
      (row) => row.case.case === "eight-type-imports" && row.case.entries === entries,
    );
    assert(row && row.jobs.every((job) => job.medianPairedCpuRatio > 1));
    return magnitudeRange(
      row.jobs.map((job) => job.medianPairedCpuRatio),
      ja ? "〜" : "–",
    );
  };
  const cliTable = [
    ja
      ? "| CLI lint | ペアごとの CPU 変化: ジョブ 1 | ジョブ 2 |"
      : "| CLI lint | Paired CPU change: job 1 | Job 2 |",
    "| --- | ---: | ---: |",
    ...cli.map((r) => `| ${r[language]} | ${change(r.ratios[0])}% | ${change(r.ratios[1])}% |`),
  ].join("\n");
  const text = ja
    ? [
        '<span id="linux-directory-probes"></span>',
        "## Linux のディレクトリ探索",
        `**10,000 ファイルのディレクトリから単一 SFC を lint する CPU 時間が ${savings}% 減少しました。** 同じ入力・同じ診断を返すソースビルドを Blacksmith の 2 ジョブで比較しています。1,000 ファイルのバッチは ${batchChange} と結果が分かれており、バッチ全体や LSP 全体への速度比には広げていません。`,
        "Linux の型ワールドは、最初の 4 回の探索を直接答え、必要になった時点でディレクトリ索引を作ります。少数のファイルしか使わないワールドは無関係な兄弟ファイルを列挙せずに済みます。シンボリックリンク、後から作成されたファイル、正規化パスの扱いは維持しています。",
        '<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/linux-directory-worlds-ja-mobile.svg"><img src="/benchmarks/linux-directory-worlds-ja.svg" alt="実際の型ワールド生成と CLI lint の CPU 比。8 import とバッチ対照の増加も掲載。絶対値と条件は下表。" style="width:100%;height:auto"></picture>',
        cliTable,
        "実関数は `resolve_descriptor_type_world` と props 解決を最後まで実行します。各サンプルで新しいワールドを 50 個作成・破棄し、完全なワールドとプロパティのパケットを 12 ケースで照合しました。表はジョブ別に、3 ペアそれぞれの 5 サンプルの中央値から算出しています。絶対 CPU はペア中央値の中央値、変化率はペアごとの比の中央値です。",
        table,
        `追加ファイル数には固定フィクスチャ 10 個を含みません。8 個の型 import を解決する小さなディレクトリでは CPU が ${denseChange(16)}% 増え、256 個では ${denseChange(256)}% 増えました。5 回目に索引を作る直接探索も、最初の 4 回分の追加コストを保持します。held snapshot の対照を含む全 36 ケースは JSON に残しています。`,
        "条件は Linux x64、glibc 2.39、AMD EPYC、Rust 1.100.0、最適化 `ci-opt`、CPU 0、Rayon 1 worker、同じ依存・入力、分離した Cargo target です。計測用 profiling feature は無効です。関数はスレッド CPU、CLI は校正済み `wait4` の user+system CPU を使います。CLI は warm filesystem 上の新規プロセスで、6 ペアに先立つ 1 ペアをウォームアップとして明示的に除外しています。全 stdout/stderr は版・試行間で一致し、バッチの全ファイル、先頭と末尾の意図的な警告を検証しています。",
        "ジョブをまたいだプールや信頼区間ではありません。公開バイナリ同士の比較や LSP 全体の速度ではありません。JSON には全ペア、CLI の経過時間・ピーク子 RSS、ソース・実行ファイル・入力・artifact のハッシュを収録しています。",
      ]
    : [
        '<span id="linux-directory-probes"></span>',
        "## Linux directory probes",
        `**Linting one SFC selected from a 10,000-file directory uses ${savings}% less CPU.** Two Blacksmith jobs compare source builds with identical inputs and complete diagnostic output. The 1,000-file batch varies from ${batchChange}; these results do not establish a whole-batch or whole-LSP speedup.`,
        "Linux type worlds answer their first four probes directly, then build a directory index when needed. A sparse world can finish without enumerating unrelated siblings. Canonical paths, symlinks and files created after indexing retain their existing fallbacks.",
        '<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/linux-directory-worlds-en-mobile.svg"><img src="/benchmarks/linux-directory-worlds-en.svg" alt="CPU ratios for actual type-world construction and CLI lint, retaining eight-import and batch-control increases. Absolute values and conditions follow." style="width:100%;height:auto"></picture>',
        cliTable,
        "The actual function region completes `resolve_descriptor_type_world` and property resolution, constructing and dropping 50 fresh worlds per sample. Complete world and property packets match in all 12 input cohorts. Each job has three alternating process pairs and five samples per pair. Absolute CPU below is the median of pair medians; percentage change is the median of paired ratios.",
        table,
        `Padding counts exclude ten fixed fixture files. Eight imported types in the small directory cost ${denseChange(16)}% more CPU; with 256 padding files they cost ${denseChange(256)}% more. Direct bursts that reach the fifth probe also retain the cost of four initial probes before indexing. All 36 function cohorts, including held-snapshot controls, remain in the JSON record.`,
        "Conditions: Linux x64, glibc 2.39, AMD EPYC, Rust 1.100.0, optimized `ci-opt`, CPU 0, one Rayon worker, identical dependencies and inputs, separate Cargo targets, and no profiling features. Functions use thread CPU; the calibrated CLI observer uses `wait4` user+system CPU. Every CLI observation starts a new process on a warm filesystem. Six alternating pairs follow one explicitly excluded warmup pair. Full stdout/stderr matches across versions and trials; every batch file and planted warnings in its first and last file are checked.",
        "Jobs are not pooled and ranges are not confidence intervals. This is a source comparison, not a published-binary or whole-LSP benchmark. The JSON retains every pair, CLI elapsed time and peak child RSS, source/image/input identities, and complete artifact hashes.",
      ];
  text.push(
    `[${ja ? "計測実行と生データ" : "Measurement run and raw artifacts"}](https://github.com/ubugeeei-prod/vize/actions/runs/47643552995) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-worlds.json) · [${ja ? "固定した計測器" : "Immutable driver"}](https://github.com/ubugeeei-prod/vize/blob/987174b3087cc44bd651e0d31984fe7be9b7c580/tools/ci/workflows/03-xray-runtime-calibration/scripts/directory-pair.py) · [PR #14530](https://github.com/ubugeeei-prod/vize/pull/14530). ${ja ? "Artifact は 30 日間保持。初期の警告判定で中断した実行も記録に明示しています。" : "Artifacts are retained for 30 days. Earlier runs stopped on harness warning assumptions and remain identified in the record."}`,
  );
  const path = resolve(root, `docs/content/${ja ? "ja/" : ""}architecture/performance.md`);
  const source = readFileSync(path, "utf8");
  const section = `<!-- benchmark:directory-worlds:start -->\n\n${text.join("\n\n")}\n\n<!-- benchmark:directory-worlds:end -->`;
  const marker =
    /<!-- benchmark:directory-worlds:start -->[\s\S]*?<!-- benchmark:directory-worlds:end -->/u;
  const updated = marker.test(source)
    ? source.replace(marker, section)
    : source.replace(
        "<!-- benchmark:environment:end -->",
        `<!-- benchmark:environment:end -->\n\n${section}`,
      );
  const formatted = await format(path, updated);
  assert.equal(formatted.errors.length, 0, `format ${path}`);
  writeFileSync(path, formatted.code);
}
for (const language of ["en", "ja"] as const) {
  for (const mobile of [false, true]) {
    const ja = language === "ja";
    const width = mobile ? 560 : 960;
    const step = mobile ? 78 : 51;
    const first = 180;
    const bottom = first + record.chart.length * step;
    const height = bottom + 100;
    const left = mobile ? 24 : 350;
    const right = mobile ? width - 24 : 780;
    const max = Math.max(1.3, ...record.chart.flatMap((r) => r.ratios)) * 1.04;
    const x = (ratio: number) => left + (ratio / max) * (right - left);
    const title = ja
      ? "小さな型ワールドでディレクトリ走査を削減"
      : "Sparse type worlds, fewer directory reads";
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
      `<title id="title">${title}</title>`,
      `<desc id="desc">${ja ? "Linux の実関数と CLI 対照の CPU 比。2 つの Blacksmith ジョブを個別に表示。8 import ケースと lint 対照も含み、増加も掲載。LSP 全体の速度や信頼区間ではありません。" : "CPU ratios for actual Linux type-world functions and CLI controls. Two Blacksmith jobs shown separately. Includes eight-import cases and lint controls, retaining increases. Not whole-LSP performance or confidence intervals."}</desc>`,
      `<style>text{font:18px 'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP',system-ui,sans-serif;fill:#121212}.headline{font-size:${mobile ? 21 : 25}px;font-weight:600;letter-spacing:-.5px}.meta{font:13px 'JetBrains Mono',ui-monospace,monospace;fill:#5a5750}.rule{stroke:#c6c2b6}.range{stroke:#121212;stroke-width:3;stroke-linecap:round}.dot{fill:#121212}.paper{fill:#f4f1e9}@media(prefers-color-scheme:dark){text{fill:#e8e4dc}.meta{fill:#aba79e}.rule{stroke:#4b4942}.range{stroke:#e8e4dc}.dot{fill:#e8e4dc}.paper{fill:#141414}}</style>`,
      `<rect class="paper" width="${width}" height="${height}"/><path class="rule" d="M24 16.5H${width - 24}"/>`,
      `<text class="headline" x="24" y="54">${title}</text>`,
      `<text class="meta" x="24" y="82">de92bc72 → bbbc8414 / SOURCE BUILD / LINUX / 1 CPU</text>`,
      `<text class="meta" x="24" y="104">2 BLACKSMITH JOBS / SAME INPUTS / COMPLETE OUTPUT PARITY</text>`,
      `<text class="meta" x="24" y="130">${ja ? "CPU 比 / 変更前 = 1.0× / 小さいほど CPU が少ない" : "CPU RATIO / BASE = 1.0× / LOWER USES LESS CPU"}</text>`,
    ];
    for (const [i, row] of record.chart.entries()) {
      const y = first + i * step;
      const plotY = mobile ? y + 24 : y - 5;
      const low = Math.min(...row.ratios),
        high = Math.max(...row.ratios);
      svg.push(`<text x="24" y="${y}">${row[language]}</text>`);
      svg.push(
        `<text x="${width - 24}" y="${y}" text-anchor="end">${change(low)}…${change(high)}%</text>`,
      );
      svg.push(`<path class="rule" d="M${x(0).toFixed(2)} ${plotY}H${x(max).toFixed(2)}"/>`);
      svg.push(`<path class="rule" d="M${x(1).toFixed(2)} ${plotY - 12}v24"/>`);
      svg.push(`<path class="range" d="M${x(low).toFixed(2)} ${plotY}H${x(high).toFixed(2)}"/>`);
      row.ratios.forEach((ratio, job) =>
        svg.push(
          `<circle class="dot" cx="${x(ratio).toFixed(2)}" cy="${plotY}" r="${job ? 3.2 : 4.2}"/>`,
        ),
      );
    }
    svg.push(`<path class="rule" d="M24 ${bottom}H${width - 24}"/>`);
    svg.push(
      `<text class="meta" x="24" y="${bottom + 28}">${ja ? "型ワールド: 3 ペア × 5 サンプル / CLI: 6 ペア" : "WORLD: 3 PAIRS × 5 SAMPLES / CLI: 6 PAIRS"}</text>`,
    );
    svg.push(
      `<text class="meta" x="24" y="${bottom + 51}">${ja ? "各点はジョブ別の中央値。ホスト間のプールなし。" : "DOTS ARE JOB MEDIANS. NO CROSS-HOST POOLING."}</text>`,
    );
    svg.push(
      `<text class="meta" x="24" y="${bottom + 74}">${ja ? "型ワールドの兄弟数は固定フィクスチャ 10 個を除く。" : "WORLD LABELS EXCLUDE TEN FIXTURE FILES."}</text></svg>`,
    );
    writeFileSync(
      resolve(
        root,
        `docs/public/benchmarks/linux-directory-worlds-${language}${mobile ? "-mobile" : ""}.svg`,
      ),
      svg.join("\n") + "\n",
    );
  }
}
