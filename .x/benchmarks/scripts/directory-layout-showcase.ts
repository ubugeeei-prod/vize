import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Pair = {
  case: { operation: string; entries: number; case?: string; request?: boolean; probes?: number };
  base: { cpuNs: number };
  head: { cpuNs: number };
  cpuReductionPercent: number;
};
type Cli = {
  case: string;
  base: { cpuUs: number };
  head: { cpuUs: number };
  medianPairedRatios: { cpuUs: number; wallNs: number; maxRssKiB: number };
};
type Job = {
  audit: {
    replica: string;
    directoryMetadata: { paddingEntries: number; stSize: number }[];
    functionPairs: Pair[];
    cli: Cli[];
    build?: Cli[];
  };
};
type Phase = { id: string; run: number; driver: string; source: string; jobs: Job[] };
type RecordData = {
  base: string;
  mergedSource: string;
  phases: Phase[];
  trace: {
    run: number;
    audit: { instructionModels: { entries: number; side: string; events: { Ir: number } }[] };
  };
};
const root = fileURLToPath(new URL("../../../", import.meta.url));
const record = JSON.parse(
  fs.readFileSync(path.join(root, "tools/benchmarks/results/linux-directory-layouts.json"), "utf8"),
) as RecordData;
const merged = record.phases.find((phase) => phase.id === "merged-source")!;
assert.equal(merged.source, record.mergedSource);
assert.equal(merged.jobs.length, 2);
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  assert.ok(sorted.length);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const change = (value: number) =>
  Math.abs(value) < 0.05 ? "0.0%" : `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(1)}%`;
const range = (values: number[]) => {
  const low = change(Math.min(...values)),
    high = change(Math.max(...values));
  return low === high ? low : `${low}…${high}`;
};
function world(job: Job, entries: number) {
  const rows = job.audit.functionPairs.filter(
    (row) =>
      row.case.operation === "descriptor_world_and_properties" &&
      row.case.entries === entries &&
      row.case.case === "eight-type-imports",
  );
  assert.equal(rows.length, 3);
  return {
    base: median(rows.map((row) => row.base.cpuNs)) / 1000,
    head: median(rows.map((row) => row.head.cpuNs)) / 1000,
    change: -median(rows.map((row) => row.cpuReductionPercent)),
  };
}
function render(ja: boolean) {
  const lines = [
    ...(ja ? ['<span id="linux-directory-layouts"></span>', ""] : []),
    ja ? "## Linux ディレクトリの物理配置" : "## Physical layouts of Linux directories",
    "",
    ja
      ? "同じ追加ファイル4,000個のコーパスでも、Blacksmith の別ジョブではディレクトリのメタデータサイズが124・128・132 KiBに分かれました。サイズのヒントが適用される配置と、変化しなかった配置をすべて残しています。"
      : "The same 4,000-padding-file corpus occupied 124, 128 or 132 KiB of directory metadata across Blacksmith jobs. The record retains every eligible and unchanged layout.",
    "",
    ja
      ? `以下はマージ済みソース [\`${record.mergedSource.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.mergedSource}) と基準 [\`${record.base.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.base}) の比較です。Linux はメタデータサイズが128 KiB以上なら列挙を65回目まで遅らせます。128 KiBの配置では型 import 8個の処理が約95%改善し、124 KiBの配置はほぼ横ばいでした。サイズはファイルの存在を判定する根拠には使いません。`
      : `Compare merged source [\`${record.mergedSource.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.mergedSource}) with baseline [\`${record.base.slice(0, 8)}\`](https://github.com/ubugeeei-prod/vize/commit/${record.base}). Linux defers listing until probe 65 when metadata size is at least 128 KiB. The 128 KiB layout improves the eight-import world by about 95%; 124 KiB layouts remain nearly unchanged. Size never proves that a file exists.`,
    "",
    ja
      ? "| 追加ファイル | ジョブ | メタデータ KiB | 型ワールド CPU µs: 前 → 後 | CPU 変化 |"
      : "| Padding files | Job | Metadata KiB | World CPU µs: base → head | CPU change |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const entries of [16, 256, 2000, 4000, 4096, 10000]) {
    for (const job of merged.jobs) {
      const metadata = job.audit.directoryMetadata.find((row) => row.paddingEntries === entries)!;
      const result = world(job, entries);
      lines.push(
        `| ${entries.toLocaleString("en-US")}${entries === 2000 ? " / 128 B" : ""} | ${job.audit.replica} | ${metadata.stSize / 1024} | ${result.base.toFixed(2)} → ${result.head.toFixed(2)} | ${change(result.change)} |`,
      );
    }
  }
  lines.push(
    "",
    ja
      ? "追加数は型モジュール8個と SFC 2個を除き、2,000個のケースだけ名前が128 Bです。絶対値とペア比の中央値は、それぞれ計算するため単純な割り算とは異なる場合があります。"
      : "Padding excludes eight type modules and two SFCs. Only the 2,000-padding case uses 128-byte names. Absolute medians and median paired changes are computed separately.",
    "",
    ja ? "### 採用前後の全キャンペーン" : "### Every campaign before and after adoption",
    "",
    "| Campaign | Job | Padding | Metadata KiB | World CPU change |",
    "| --- | ---: | ---: | ---: | ---: |",
  );
  for (const phase of record.phases)
    for (const job of phase.jobs)
      for (const entries of [4000, 4096]) {
        const metadata = job.audit.directoryMetadata.find((row) => row.paddingEntries === entries)!;
        lines.push(
          `| [${phase.id}](https://github.com/ubugeeei-prod/vize/actions/runs/${phase.run}) | ${job.audit.replica} | ${entries.toLocaleString("en-US")} | ${metadata.stSize / 1024} | ${change(world(job, entries).change)} |`,
        );
      }
  const candidate = record.phases.find((phase) => phase.id === "inclusive-candidate")!;
  const dense = candidate.jobs.map(
    (job) =>
      -median(
        job.audit.functionPairs
          .filter(
            (row) =>
              row.case.operation === "probe_in" &&
              row.case.entries === 4000 &&
              row.case.request === true &&
              row.case.probes === 65,
          )
          .map((row) => row.cpuReductionPercent),
      ),
  );
  lines.push(
    "",
    ja
      ? `最初の strict-prototype は128 KiBを超える比較だったため、境界ちょうどの配置で適用されませんでした。比較を128 KiB以上に修正しています。inclusive-candidate の4,000追加・held snapshot・65回探索では CPU が ${range(dense)} 増えました。マージ後の124 KiB配置では同じ索引猶予が適用されません。全120ケースとすべてのペアを JSON に保持しています。`
      : `The strict prototype used a greater-than comparison and missed the exact 128 KiB boundary. The inclusive candidate fixes that boundary. Its 4,000-padding held-snapshot control at 65 probes costs ${range(dense)} more CPU. Merged-source 124 KiB layouts do not enter that grace period. All 120 cohorts and every pair remain in the JSON record.`,
    "",
    ja ? "### 通常 CLI の全対照" : "### Every normal CLI control",
    "",
    "| Case | CPU change | Wall change | Peak child RSS change |",
    "| --- | ---: | ---: | ---: |",
  );
  const getCli = (job: Job) => [...job.audit.cli, ...(job.audit.build ?? [])];
  for (const first of getCli(merged.jobs[0])) {
    const rows = merged.jobs.map((job) => getCli(job).find((row) => row.case === first.case)!);
    assert.ok(rows.every(Boolean));
    lines.push(
      `| ${first.case} | ${range(rows.map((row) => (row.medianPairedRatios.cpuUs - 1) * 100))} | ${range(rows.map((row) => (row.medianPairedRatios.wallNs - 1) * 100))} | ${range(rows.map((row) => (row.medianPairedRatios.maxRssKiB - 1) * 100))} |`,
    );
  }
  lines.push(
    "",
    ja
      ? "マージ済みソースの2ジョブは、通常360観測と明示的な60ウォームアップを保持します。9 lint ケースの全診断が一致し、6 build ケースは8個の runtime props と生成 JS 全体のバイト一致を確認しました。build の生 stderr も保持し、比較では ANSI 色と既知の最終成功サマリーの時間だけを除きます。"
      : "The merged-source jobs retain 360 normal observations and 60 explicit warmups. All diagnostics match in nine lint cases. Six build cases prove all eight runtime props and identical emitted JavaScript bytes. Raw build stderr is retained; its comparison removes only ANSI color and the known final success-summary elapsed scalar.",
    "",
    ja ? "### libc と命令モデルの別観測" : "### Separate libc and instruction-model observations",
    "",
    "| Padding | Callgrind guest instructions: base → candidate |",
    "| --- | ---: |",
  );
  for (const entries of [256, 4000, 4096]) {
    const value = (side: string) =>
      record.trace.audit.instructionModels.find(
        (row) => row.entries === entries && row.side === side,
      )!.events.Ir;
    lines.push(
      `| ${entries.toLocaleString("en-US")} | ${value("base").toLocaleString("en-US")} → ${value("head").toLocaleString("en-US")} |`,
    );
  }
  lines.push(
    "",
    ja
      ? "別の50ワールド観測では、4,000/4,096追加の getdents64 が250回から0回になりました。Callgrind は Rust・libc・起動処理を含むコマンド全体の命令・分岐モデルです。計測ソースはレビュー済み候補で、マージ後と Rust ソース・依存は同一です。PMU は既知の busy/sleep 対照の両方で37 instructions・0 cyclesとなり、校正に通りませんでした。モデルやトレース時間を実時間・物理ハードウェアの速度比に使っていません。"
      : "A separate fifty-world observation reduces getdents64 from 250 calls to zero in the 4,000/4,096-padding layouts. Callgrind models the whole command, including Rust, libc and startup. It observes the reviewed candidate, whose Rust sources and dependencies match the merge. PMU calibration returns 37 instructions and zero cycles for both known busy and sleep controls, so it does not qualify. Models and traced time do not enter normal timings or physical-hardware speed claims.",
    "",
    ja
      ? "通常計測は Linux x64・Rust 1.100.0・ci-opt・CPU 0・Rayon 1、同一依存と入力、分離した Cargo target、profiling feature 無効です。関数はスレッド CPU、CLI は校正済み wait4 user+system と子プロセスのピーク RSSです。ファイルシステムは warm で、CLI は毎回新規プロセス。ジョブをプールせず、表の範囲は信頼区間ではありません。アプリ全体・LSP・mapper throughput の改善率は示していません。"
      : "Normal observations use Linux x64, Rust 1.100.0, ci-opt, CPU 0, Rayon 1, identical locked inputs, separate Cargo targets and disabled profiling features. Functions use thread CPU; CLI uses calibrated wait4 user+system CPU and peak child RSS. The filesystem is warm and each CLI observation starts a fresh process. Jobs are not pooled; ranges are not confidence intervals. These observations do not establish whole-application, LSP or mapper-throughput gains.",
    "",
    `[Merged-source run and raw observations](https://github.com/ubugeeei-prod/vize/actions/runs/${merged.run}) · [Separate trace and models](https://github.com/ubugeeei-prod/vize/actions/runs/${record.trace.run}) · [All campaigns and paired results](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-layouts.json)`,
    "",
  );
  return lines.join("\n");
}
for (const ja of [false, true]) {
  const file = path.join(
    root,
    "docs/content",
    ja ? "ja/architecture/performance.md" : "architecture/performance.md",
  );
  const start = "<!-- benchmark:directory-layouts:start -->",
    end = "<!-- benchmark:directory-layouts:end -->";
  let source = fs.readFileSync(file, "utf8");
  const detail = render(ja).replace(/^## /m, "# ");
  const detailPath = path.join(
    root,
    "docs/content",
    ja ? "ja/architecture/linux-directory-layouts.md" : "architecture/linux-directory-layouts.md",
  );
  const title = ja ? "Linux ディレクトリの物理配置" : "Physical layouts of Linux directories";
  fs.writeFileSync(detailPath, `---\ntitle: ${title}\n---\n\n${detail}`);
  const summary = ja
    ? "[Linux ディレクトリの物理配置](./linux-directory-layouts.md)では、同じファイル群が124〜132 KiBに分かれた3キャンペーンの全結果、改善が出なかった配置、密な探索の増加、通常 CLI と libc の対照を公開しています。"
    : "[Physical layouts of Linux directories](./linux-directory-layouts.md) retains all three campaigns: identical files occupying 124–132 KiB, unchanged layouts, dense-probe increases, normal CLI controls and libc observations.";
  const block = `${start}\n\n${summary}\n\n${end}`;
  if (source.includes(start)) {
    const begin = source.indexOf(start),
      finish = source.indexOf(end, begin);
    assert.ok(finish > begin);
    source = source.slice(0, begin) + block + source.slice(finish + end.length);
  } else source = source.trimEnd() + "\n\n" + block + "\n";
  fs.writeFileSync(file, source);
}
