/** Render the audited directory-cost campaign; never collect timings here. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "oxfmt";

const root = fileURLToPath(new URL("../../../", import.meta.url));
type Metrics = { cpuNs: number; wallNs: number };
type Cohort = {
  case: { operation: string; entries: number; case?: string; request?: boolean; probes?: number };
  jobs: { base: Metrics; head: Metrics; medianPairedCpuRatio: number }[];
};
type Row = { id: string; en: string; ja: string; ratios: number[] };
const record = JSON.parse(
  readFileSync(resolve(root, "tools/benchmarks/results/linux-directory-costs.json"), "utf8"),
) as {
  schema: string;
  run: number;
  base: string;
  head: string;
  driver: string;
  cohorts: Cohort[];
  chart: Row[];
  jobs: {
    audit: {
      directoryCellBytes: number;
      cli: {
        case: string;
        base: { cpuUs: number; wallNs: number; maxRssKiB: number };
        head: { cpuUs: number; wallNs: number; maxRssKiB: number };
        medianPairedRatios: { cpuUs: number };
      }[];
    };
  }[];
  trace: {
    run: number;
    hardwareCountersQualified: boolean;
    getdents: { entries: number; imports: number; base: number; head: number }[];
  };
};
assert.equal(record.schema, "vize.linuxDirectoryCosts.v1");
assert.equal(record.cohorts.length, 100);
assert.equal(record.jobs.length, 2);
assert.equal(record.trace.hardwareCountersQualified, false);
assert(
  record.jobs.every(
    (job) => job.audit.directoryCellBytes === record.jobs[0].audit.directoryCellBytes,
  ),
);
for (const row of record.chart)
  assert(
    row.ratios.length === 2 && row.ratios.every((value) => Number.isFinite(value) && value > 0),
  );
const change = (ratio: number) =>
  `${ratio < 1 ? "−" : "+"}${Math.abs((ratio - 1) * 100).toFixed(1)}%`;
const range = (values: number[]) => {
  const low = change(Math.min(...values));
  const high = change(Math.max(...values));
  return low === high ? low : `${low}…${high}`;
};
const large = record.cohorts.find(
  (row) => row.case.entries === 10000 && row.case.case === "eight-type-imports",
);
assert(large && large.jobs.every((job) => job.medianPairedCpuRatio < 1));
const savings = large.jobs.map((job) => (1 - job.medianPairedCpuRatio) * 100);
const roundedSavings = [Math.min(...savings), Math.max(...savings)].map((value) =>
  value.toFixed(1),
);
const savingRange =
  roundedSavings[0] === roundedSavings[1] ? roundedSavings[0] : roundedSavings.join("–");
const worldRows = record.cohorts
  .filter((row) => row.case.operation === "descriptor_world_and_properties")
  .sort(
    (a, b) =>
      a.case.entries - b.case.entries || String(a.case.case).localeCompare(String(b.case.case)),
  );
const increases = record.cohorts
  .filter((row) => row.case.operation === "probe_in")
  .sort(
    (a, b) =>
      Math.max(...b.jobs.map((job) => job.medianPairedCpuRatio)) -
      Math.max(...a.jobs.map((job) => job.medianPairedCpuRatio)),
  )
  .slice(0, 5);
const pair = (row: Cohort) =>
  row.jobs
    .map((job) => `${(job.base.cpuNs / 1000).toFixed(2)} → ${(job.head.cpuNs / 1000).toFixed(2)}`)
    .join(" | ");
const ratios = (row: Cohort) => range(row.jobs.map((job) => job.medianPairedCpuRatio));
const layouts = (entries: number, ja: boolean) =>
  `${entries.toLocaleString("en-US")}${entries === 2000 ? (ja ? " / 名前128 B" : " / 128 B names") : ""}`;
for (const language of ["en", "ja"] as const) {
  const ja = language === "ja";
  const worldTable = [
    ja
      ? "| 追加の兄弟ファイル | 型ワールド | CPU µs: ジョブ1 | ジョブ2 | ペアごとの変化 |"
      : "| Padding siblings | Type world | CPU µs: job 1 | Job 2 | Paired change |",
    "| ---: | --- | ---: | ---: | ---: |",
    ...worldRows.map(
      (row) =>
        `| ${layouts(row.case.entries, ja)} | ${row.case.case} | ${pair(row)} | ${ratios(row)} |`,
    ),
  ].join("\n");
  const probeTable = [
    ja
      ? "| 増加の大きい直接探索 | CPU µs: ジョブ1 | ジョブ2 | ペアごとの変化 |"
      : "| Largest direct-probe increases | CPU µs: job 1 | Job 2 | Paired change |",
    "| --- | ---: | ---: | ---: |",
    ...increases.map(
      (row) =>
        `| ${layouts(row.case.entries, ja)} / ${row.case.request ? "request" : "default"} / ${row.case.probes} probes | ${pair(row)} | ${ratios(row)} |`,
    ),
  ].join("\n");
  const cliTable = [
    ja
      ? "| CLI 対照 | ジョブ | CPU ms: 前 → 後 | 経過 ms: 前 → 後 | RSS MiB: 前 → 後 | CPU ペア比 |"
      : "| CLI control | Job | CPU ms: base → head | Wall ms: base → head | RSS MiB: base → head | Paired CPU change |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...record.jobs.flatMap((job, index) =>
      job.audit.cli.map(
        (row) =>
          `| ${row.case} | ${index + 1} | ${(row.base.cpuUs / 1000).toFixed(2)} → ${(row.head.cpuUs / 1000).toFixed(2)} | ${(row.base.wallNs / 1e6).toFixed(2)} → ${(row.head.wallNs / 1e6).toFixed(2)} | ${(row.base.maxRssKiB / 1024).toFixed(2)} → ${(row.head.maxRssKiB / 1024).toFixed(2)} | ${change(row.medianPairedRatios.cpuUs)} |`,
      ),
    ),
  ].join("\n");
  const trace = record.trace.getdents.find((row) => row.entries === 10000 && row.imports === 8);
  assert(trace && trace.base > 0 && trace.head === 0);
  const title = ja
    ? "## Linux の大きなディレクトリで型 import を解決"
    : "## Type imports in large Linux directories";
  const text = [
    ...(ja ? ['<span id="linux-directory-cost-hints"></span>'] : []),
    title,
    ja
      ? `**10,000個の兄弟ファイルがあるディレクトリで、8個の型 import を解決する型ワールドの CPU 時間が ${savingRange}% 減少しました。** Blacksmith の独立した2ジョブで、完全な型ワールドと props 解決を比較しています。CLI 対照と密な探索の増加も下表に残しています。`
      : `**A complete type world resolving eight type imports among 10,000 padding siblings uses ${savingRange}% less CPU.** Two independent Blacksmith jobs compare the full world and props resolution. CLI controls and dense-probe increases remain below.`,
    ja
      ? `計測したソース [\`${record.head.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.head}) では、Linux の最初の4回の探索は直接答えます。5回目にディレクトリのメタデータサイズが256 KiBを超えていれば、列挙を65回目まで遅らせます。サイズは件数やファイルの存在を表さず、長い名前や削除履歴でも大きくなります。密な探索は既存の最大4,096件の索引を引き続き使い、リンク・不在・後から作られたファイルは直接探索に戻します。`
      : `In measured source revision [\`${record.head.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.head}), Linux answers the first four probes directly. On the fifth, a directory metadata size above 256 KiB defers listing until probe 65. Size is a cost hint, affected by long names and deletion history; it never proves entry counts or file existence. Dense walks still use the existing 4,096-entry index limit. Links, misses and late-created files retain their direct fallbacks.`,
    `<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/linux-directory-costs-${language}-mobile.svg"><img src="/benchmarks/linux-directory-costs-${language}.svg" alt="${ja ? "型 import の CPU 比と小規模・密な探索・CLI の対照。増加も表示。" : "Type-import CPU ratios with small, dense-probe and CLI controls, retaining increases."}" style="width:100%;height:auto"></picture>`,
    ja
      ? "`resolve_descriptor_type_world` と props 解決を毎回完了し、20ケースの完全なワールド・プロパティを版・試行間で照合しました。各サンプルは新しいワールドまたは snapshot を50個作成・破棄します。追加の兄弟数は固定フィクスチャ10個を除きます。2,000個のケースだけ名前が128 Bで、それ以外の追加ファイル名は11 Bです。"
      : "Every world measurement completes `resolve_descriptor_type_world` and props resolution. Twenty complete world/property packets match across revisions and trials. Each sample creates and drops 50 fresh worlds or snapshots. Padding counts exclude ten fixture files. The 2,000-padding layout uses 128-byte names; other padding names use 11 bytes.",
    worldTable,
    ja
      ? "小規模ディレクトリのメタデータ取得と、65回目までの直接探索には追加コストがあります。直接探索は default/request の両 snapshot で1・4・5・32・64・65・256・2,048回を測定しました。以下は2ジョブの大きい方の CPU 比で並べた、増加上位5ケースです。全100ケースと全ペアは JSON に収録しています。"
      : "The metadata lookup and direct probes before indexing add cost. Both default and request snapshots sweep 1, 4, 5, 32, 64, 65, 256 and 2,048 probes. The five largest increases below are ranked by the higher job CPU ratio. All 100 cohorts and every pair remain in the JSON.",
    probeTable,
    ja
      ? "CLI は warm filesystem 上で standalone Rust バイナリの新規プロセスを起動し、同じ絶対パスの入力と全 stdout/stderr を照合しています。単一 SFC と1,000/10,000ファイルの全診断、先頭・末尾の意図的な警告まで検証します。各対照は1ウォームアップペア後の6交互ペアです。この関数の改善を CLI 全体や LSP 全体の速度には広げていません。"
      : "CLI controls start fresh standalone Rust processes on a warm filesystem, sharing absolute inputs and matching all stdout/stderr. They verify the selected SFC or every diagnostic in 1,000/10,000-file batches, including planted first/last-file warnings. Six alternating pairs follow one warmup pair. The function improvement does not establish a whole-CLI or whole-LSP speedup.",
    cliTable,
    ja
      ? `通常計測は Linux x64、Rust 1.100.0、最適化 ci-opt、CPU 0、Rayon 1 worker、同じ依存・入力、分離した Cargo target、profiling feature 無効です。関数はスレッド CPU、CLI は校正済み wait4 user+system CPU。3ペア×5サンプルの各中央値を使い、絶対値はペア中央値の中央値、比はペア比の中央値です。2ジョブをプールせず、図の点や範囲は信頼区間ではありません。ディレクトリセルは両版とも ${record.jobs[0].audit.directoryCellBytes} Bで、追加キャッシュ領域はありません。`
      : `Normal timings use Linux x64, Rust 1.100.0, optimized ci-opt, CPU 0, one Rayon worker, identical dependencies/inputs, separate Cargo targets and no profiling features. Functions use thread CPU; CLI uses calibrated wait4 user+system CPU. Each of three pairs contains five samples. Absolute values are medians of pair medians; ratios are medians of pair ratios. Jobs are not pooled; figure dots and ranges are not confidence intervals. Directory cells remain ${record.jobs[0].audit.directoryCellBytes} bytes on both sides, without an added cache field.`,
    ja
      ? `別の instrumented ジョブでは同じ型ワールド50個を処理し、getdents64 が ${trace.base}回 → ${trace.head}回になりました。直接探索の statx 増加も JSON に残しています。VM の PMU カウンタは既知のCPU処理による校正を通らず、cycles・instructions・cache-misses の速度主張には使っていません。トレース時間は通常計測に混ぜていません。`
      : `A separate instrumented job completes 50 identical worlds: getdents64 falls from ${trace.base} calls to ${trace.head}. Increased direct-probe statx calls remain in the JSON. VM PMU counters fail calibration against known CPU work, so cycles, instructions and cache misses support no speed claim. Traced time is excluded from normal timings.`,
    `[${ja ? "通常計測と生データ" : "Normal timings and raw data"}](https://github.com/ubugeeei-prod/vize/actions/runs/${record.run}) · [${ja ? "システムコール・PMU校正" : "Syscalls and PMU calibration"}](https://github.com/ubugeeei-prod/vize/actions/runs/${record.trace.run}) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-costs.json) · [${ja ? "固定した計測器" : "Immutable driver"}](https://github.com/ubugeeei-prod/vize/blob/${record.driver}/tools/ci/workflows/03-xray-runtime-calibration/scripts/directory-pair.py) · [PR #14537](https://github.com/ubugeeei-prod/vize/pull/14537). ${ja ? "通常計測 artifact は30日、トレースは90日保持。初期候補の全結果も記録しています。" : "Timing artifacts retain 30 days; traces retain 90 days. All prototype campaigns are also identified in the record."}`,
  ];
  const path = resolve(root, `docs/content/${ja ? "ja/" : ""}architecture/performance.md`);
  const source = readFileSync(path, "utf8");
  const section = `<!-- benchmark:directory-costs:start -->\n\n${text.join("\n\n")}\n\n<!-- benchmark:directory-costs:end -->`;
  const marker =
    /<!-- benchmark:directory-costs:start -->[\s\S]*?<!-- benchmark:directory-costs:end -->/u;
  const updated = marker.test(source)
    ? source.replace(marker, section)
    : source.replace(
        "<!-- benchmark:directory-worlds:start -->",
        `${section}\n\n<!-- benchmark:directory-worlds:start -->`,
      );
  const formatted = await format(path, updated);
  assert.equal(formatted.errors.length, 0);
  writeFileSync(path, formatted.code);
  for (const mobile of [false, true]) {
    const width = mobile ? 560 : 960,
      step = mobile ? 78 : 51,
      first = 180;
    const bottom = first + record.chart.length * step,
      height = bottom + 100;
    const left = mobile ? 24 : 350,
      right = mobile ? width - 24 : 780;
    const max = Math.max(1.3, ...record.chart.flatMap((row) => row.ratios)) * 1.04;
    const x = (value: number) => left + (value / max) * (right - left);
    const title = ja ? "8 import の型ワールドを軽く" : "Eight imports, fewer directory reads";
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
      `<title id="title">${title}</title><desc id="desc">${ja ? "実際の型ワールド、直接探索、CLIのCPU比。増加も掲載。2ジョブを個別に表示。" : "Actual type-world, direct-probe and CLI CPU ratios. Increases retained; two jobs shown separately."}</desc>`,
      `<style>text{font:18px 'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP',system-ui,sans-serif;fill:#121212}.headline{font-size:${mobile ? 21 : 25}px;font-weight:600;letter-spacing:-.5px}.meta{font:13px 'JetBrains Mono',ui-monospace,monospace;fill:#5a5750}.rule{stroke:#c6c2b6}.range{stroke:#121212;stroke-width:3;stroke-linecap:round}.dot{fill:#121212}.paper{fill:#f4f1e9}@media(prefers-color-scheme:dark){text{fill:#e8e4dc}.meta{fill:#aba79e}.rule{stroke:#4b4942}.range{stroke:#e8e4dc}.dot{fill:#e8e4dc}.paper{fill:#141414}}</style>`,
      `<rect class="paper" width="${width}" height="${height}"/><path class="rule" d="M24 16.5H${width - 24}"/>`,
      `<text class="headline" x="24" y="54">${title}</text>`,
      `<text class="meta" x="24" y="82">${record.base.slice(0, 8)} → ${record.head.slice(0, 8)} / SOURCE / LINUX / 1 CPU</text>`,
      '<text class="meta" x="24" y="104">2 BLACKSMITH JOBS / SAME COMPLETE OUTPUTS</text>',
      `<text class="meta" x="24" y="130">${ja ? "CPU 比 / 変更前 = 1.0× / 小さいほど CPU が少ない" : "CPU RATIO / BASE = 1.0× / LOWER USES LESS CPU"}</text>`,
    ];
    for (const [i, row] of record.chart.entries()) {
      const y = first + i * step,
        plotY = mobile ? y + 24 : y - 5;
      const low = Math.min(...row.ratios),
        high = Math.max(...row.ratios);
      svg.push(
        `<text x="24" y="${y}">${row[language]}</text><text x="${width - 24}" y="${y}" text-anchor="end">${range(row.ratios)}</text>`,
      );
      svg.push(
        `<path class="rule" d="M${x(0).toFixed(2)} ${plotY}H${x(max).toFixed(2)}"/><path class="rule" d="M${x(1).toFixed(2)} ${plotY - 12}v24"/><path class="range" d="M${x(low).toFixed(2)} ${plotY}H${x(high).toFixed(2)}"/>`,
      );
      row.ratios.forEach((ratio, job) =>
        svg.push(
          `<circle class="dot" cx="${x(ratio).toFixed(2)}" cy="${plotY}" r="${job ? 3.2 : 4.2}"/>`,
        ),
      );
    }
    svg.push(
      `<path class="rule" d="M24 ${bottom}H${width - 24}"/><text class="meta" x="24" y="${bottom + 28}">3 PAIRS × 5 SAMPLES / CLI: 6 PAIRS</text><text class="meta" x="24" y="${bottom + 51}">${ja ? "各点はジョブ別の中央値。ホスト間のプールなし。" : "DOTS ARE JOB MEDIANS. NO CROSS-HOST POOLING."}</text><text class="meta" x="24" y="${bottom + 74}">${ja ? "兄弟数は固定フィクスチャ10個を除く。増加も掲載。" : "PADDING EXCLUDES TEN FIXTURE FILES. INCREASES RETAINED."}</text></svg>`,
    );
    writeFileSync(
      resolve(
        root,
        `docs/public/benchmarks/linux-directory-costs-${language}${mobile ? "-mobile" : ""}.svg`,
      ),
      svg.join("\n") + "\n",
    );
  }
}
const readmePath = resolve(root, "README.md");
const readme = readFileSync(readmePath, "utf8");
const summary = `<!-- benchmark:directory-costs-readme:start -->\n\n**Linux type-world CPU:** resolving eight type imports among 10,000 padding siblings uses **${savingRange}% less CPU** in paired Blacksmith source builds with identical complete worlds and props. Small-directory, dense-probe and full-CLI controls retain increases. [Figures, absolute timings, all controls and raw evidence](https://vizejs.dev/architecture/performance#type-imports-in-large-linux-directories).\n\n<!-- benchmark:directory-costs-readme:end -->`;
const marker =
  /<!-- benchmark:directory-costs-readme:start -->[\s\S]*?<!-- benchmark:directory-costs-readme:end -->/u;
const updated = marker.test(readme)
  ? readme.replace(marker, summary)
  : readme.replace(/(^\*\*Sparse Linux type worlds:\*\*.*$)/mu, `$1\n\n${summary}`);
const formatted = await format(readmePath, updated);
assert.equal(formatted.errors.length, 0);
writeFileSync(readmePath, formatted.code);
