/** Publish same-projection checker results; differing mapper diagnostics never earn a rank. */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { format } from "oxfmt";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const dataRoot = resolve(root, "tools/benchmarks/results/native-vue-checking");
const hosts = ["tsc", "tsrs-default", "tsrs", "tsrs-0.23-fast"];
const labels: Record<string, string> = {
  tsc: "TypeScript 7.1 beta (native)",
  "tsrs-default": "tsrs 0.20 · default",
  tsrs: "tsrs 0.20 · --fast",
  "tsrs-0.23-fast": "tsrs 0.23 · --fast",
};
type Sample = [number, number, number, number, number];
interface Lane {
  host: string;
  variant: string;
  diagnostics: number;
  fingerprint: string;
  probe: {
    files: number;
    transforms: number;
    bytes: number;
    replyBytes: number;
    spans: number;
    directives: number;
  };
  samples: Sample[];
}
export interface Corpus {
  corpus: string;
  label: string;
  revision: string;
  sfcs: number;
  columns: string[];
  lanes: Lane[];
  plants: {
    scenarios: number;
    hosts: Record<string, { exact: number; collateralAdded: number; collateralRemoved: number }>;
    families: string[];
  };
}
interface Measurement {
  schema: string;
  source: string;
  base: string;
  date: string;
  run: string;
  runs: number;
  inputs: string[];
  scope: string;
  artifact: { id: number; sha256: string; resultsSha256: string; mutationsSha256: string };
  measurement: { runner: string; node: string; packages: Record<string, string> };
}
const read = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
export const median = (values: number[]) => {
  assert.ok(values.length > 0 && values.length % 2 === 1);
  const value = [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  assert.ok(value !== undefined);
  return value;
};

export function validateCorpus(corpus: Corpus, runs: number): void {
  assert.match(corpus.revision, /^[a-f0-9]{40}$/u);
  assert.ok(Number.isInteger(corpus.sfcs) && corpus.sfcs > 0);
  assert.deepEqual(corpus.columns, [
    "wallMs",
    "processTreeCpuMs",
    "largestProcessMaxRssKb",
    "exitStatus",
    "cacheFiles",
  ]);
  assert.equal(corpus.lanes.length, hosts.length * 3);
  let expected: string | undefined;
  for (const host of hosts)
    for (const variant of ["vize-base", "vize-head", "vue"]) {
      const rows = corpus.lanes.filter((row) => row.host === host && row.variant === variant);
      assert.equal(rows.length, 1, `one ${host}/${variant} required`);
      const row = rows[0];
      assert.ok(row);
      assert.match(row.fingerprint, /^[a-f0-9]{64}$/u);
      assert.equal(row.probe.files, corpus.sfcs);
      assert.equal(row.probe.transforms, corpus.sfcs);
      assert.equal(row.samples.length, runs);
      for (const sample of row.samples) {
        assert.equal(sample.length, 5);
        assert.ok(sample.slice(0, 3).every((value) => Number.isFinite(value) && value > 0));
        assert.equal(sample[3], row.diagnostics > 0 ? 2 : 0);
        assert.equal(sample[4], 0, "fresh application caches required");
      }
      if (variant !== "vue") {
        const identity = JSON.stringify([row.fingerprint, row.diagnostics, row.probe]);
        expected ??= identity;
        assert.equal(identity, expected, "same Vue projection and normalized diagnostics required");
      }
    }
  assert.deepEqual(Object.keys(corpus.plants.hosts).sort(), ["tsc", "tsrs"]);
  assert.ok(corpus.plants.scenarios > 0);
  for (const plant of Object.values(corpus.plants.hosts)) {
    assert.equal(plant.exact, corpus.plants.scenarios);
    assert.equal(plant.collateralAdded, 0);
    assert.equal(plant.collateralRemoved, 0);
  }
}

export function loadResults() {
  const measurement = read<Measurement>(resolve(dataRoot, "measurement.json"));
  assert.equal(measurement.schema, "vize.nativeVueChecking.v1");
  assert.equal(measurement.source, measurement.base, "this recorded run is an A/A source control");
  assert.match(measurement.source, /^[a-f0-9]{40}$/u);
  assert.equal(measurement.measurement.runner, "blacksmith-32vcpu-ubuntu-2404");
  assert.equal(measurement.runs, 7);
  assert.match(
    measurement.run,
    /^https:\/\/github\.com\/ubugeeei-prod\/vize\/actions\/runs\/\d+$/u,
  );
  for (const digest of [
    measurement.artifact.sha256,
    measurement.artifact.resultsSha256,
    measurement.artifact.mutationsSha256,
  ])
    assert.match(digest, /^[a-f0-9]{64}$/u);
  assert.deepEqual(measurement.inputs, [
    "misskey.json",
    "n8n.json",
    "nuxt-ui.json",
    "reka-ui.json",
  ]);
  const corpora = measurement.inputs.map((file) => read<Corpus>(resolve(dataRoot, file)));
  for (const corpus of corpora) validateCorpus(corpus, measurement.runs);
  return { measurement, corpora };
}

const escape = (text: string) =>
  text.replace(
    /[&<>"']/gu,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character] ??
      character,
  );
const laneFor = (corpus: Corpus, host: string) => {
  const lane = corpus.lanes.find((row) => row.host === host && row.variant === "vize-head");
  assert.ok(lane);
  return lane;
};
const milliseconds = (lane: Lane) => Math.round(median(lane.samples.map((row) => row[0])));
const code = (value: string) => "`" + value + "`";

export function renderChart(corpora: Corpus[], japanese = false, mobile = false): string {
  const width = mobile ? 480 : 960,
    step = 244,
    top = mobile ? 140 : 116;
  const height = top + corpora.length * step + 26;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${japanese ? "Vue のネイティブ型チェック" : "Native Vue type checking"}</title>`,
    `<desc id="desc">Same Vize mapper and normalized diagnostics. Seven fresh-cache runs per setting on Blacksmith. Bars normalize within each corpus. Default worker policies; CPU and memory are reported in the table.</desc>`,
    `<style>:root{--ink:#121212;--muted:#5a5750;--rule:#c6c2b6;--paper:#f4f1e9}text{font:16px 'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP',system-ui,sans-serif;fill:var(--ink)}.headline{font-size:26px;font-weight:600;letter-spacing:-.5px}.label{font-size:20px;font-weight:600}.meta{font:13px 'JetBrains Mono',ui-monospace,monospace;fill:var(--muted)}.rule{stroke:var(--rule)}.bar{fill:var(--ink)}.baseline{fill:none;stroke:var(--muted)}.middle{fill:var(--muted)}.paper{fill:var(--paper)}@media(prefers-color-scheme:dark){:root{--ink:#e8e4dc;--muted:#aba79e;--rule:#4b4942;--paper:#141414}}</style>`,
    `<rect class="paper" width="${width}" height="${height}"/>`,
    `<path class="rule" d="M24 16.5H${width - 24}"/>`,
    `<text class="headline" x="24" y="50">${japanese ? "Vue のネイティブ型チェック" : "Native Vue type checking"}</text>`,
    `<text class="meta" x="24" y="75">${mobile ? "BLACKSMITH / 7 RUNS / SAME VIZE MAPPER" : "BLACKSMITH 32 vCPU / 7 FRESH-CACHE RUNS / SAME VIZE MAPPER / 2026-12-04"}</text>`,
    `<text class="meta" x="24" y="96">SOURCE-BUILT ADDON / JS LAUNCHER / PINNED SOURCES</text>`,
  ];
  for (const [index, corpus] of corpora.entries()) {
    const y = top + index * step;
    const max = Math.max(...hosts.map((host) => milliseconds(laneFor(corpus, host))));
    lines.push(
      `<text class="label" x="24" y="${y + 12}">${escape(corpus.label)} · ${corpus.sfcs.toLocaleString("en-US")} SFC</text>`,
    );
    for (const [at, host] of hosts.entries()) {
      const lane = laneFor(corpus, host),
        ms = milliseconds(lane),
        line = y + 45 + at * 43;
      lines.push(
        `<text x="24" y="${line}">${escape(labels[host])}</text>`,
        `<text x="${width - 24}" y="${line}" text-anchor="end">${ms.toLocaleString("en-US")} ms</text>`,
        `<rect class="${at === 0 ? "baseline" : at === 3 ? "bar" : "middle"}" x="24" y="${line + 10}" width="${(((width - 48) * ms) / max).toFixed(2)}" height="5"/>`,
      );
    }
    lines.push(
      `<text class="meta" x="24" y="${y + 222}">${laneFor(corpus, "tsc").diagnostics.toLocaleString("en-US")} MATCHING NORMALIZED DIAGNOSTICS</text>`,
      `<path class="rule" d="M24 ${y + 234}.5H${width - 24}"/>`,
    );
  }
  lines.push("</svg>");
  return `${lines.join("\n")}\n`;
}

function section(measurement: Measurement, corpora: Corpus[], japanese: boolean): string {
  const language = japanese ? "ja" : "en";
  const rows = corpora.flatMap((corpus) =>
    hosts.map((host) => {
      const lane = laneFor(corpus, host);
      return `| ${corpus.label} (${corpus.sfcs}) | ${labels[host]} | ${milliseconds(lane)} ms | ${(median(lane.samples.map((sample) => sample[1])) / 1000).toFixed(2)} s | ${(median(lane.samples.map((sample) => sample[2])) / 1024).toFixed(0)} MiB |`;
    }),
  );
  const intro = japanese
    ? "同じ Vize マッパーを使い、checker と実行モードを比較しました。4 コーパスすべてで、全 7 回の正規化済み診断（ファイル・重要度・行・列・コード・メッセージ）が一致しました。"
    : "Keep the Vize mapper fixed and compare checker configurations. All seven runs in every corpus produced the same normalized diagnostics: file, severity, line, column, code, and message.";
  const scope = japanese
    ? "実プロジェクトの固定ソースとベンチマーク用依存構成を使います。未解決 import を含み、アプリ全体をインストールした結果ではありません。同じ 32-vCPU VM で各コマンドの通常の worker 方針を使い、`--fast` は別設定として全件掲載しています。worker 数を揃えた比較ではありません。各反復で checker の順番は固定し、マッパーの順番を交互に変えます。アプリのキャッシュは毎回空にし、OS キャッシュは flush していません。"
    : "These are pinned real-project source corpora with benchmark dependencies, including unresolved imports; they are not complete application installations. Each command uses its default worker policy on the same 32-vCPU VM. Every mode is shown, including `--fast`; this is not a worker-normalized comparison. Each round keeps checker order fixed and alternates mapper order. Application caches start empty; OS caches are not flushed.";
  const plants = corpora.map(
    (corpus) =>
      `| ${corpus.label} | ${corpus.plants.scenarios}/${corpus.plants.scenarios} | ${corpus.plants.scenarios}/${corpus.plants.scenarios} | 0 |`,
  );
  return [
    japanese ? "### 記録された checker 比較" : "### Recorded checker comparison",
    "",
    intro,
    "",
    scope,
    "",
    japanese
      ? "Vize はソースから release モードでビルドしたネイティブアドオンを、npm の JavaScript マッパーランチャー経由で起動しています。公開パッケージのネイティブ CLI 経路を計測した値ではありません。"
      : "Vize uses a source-built release-mode native addon through the npm JavaScript mapper launcher. This does not measure the published package's native CLI path.",
    "",
    `<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/native-vue-checking-${language}-mobile.svg"><img src="/benchmarks/native-vue-checking-${language}.svg" alt="${japanese ? "同じ Vize マッパーを使う各 checker 設定の時間。数値と CPU・メモリは下表。" : "Wall time for every checker configuration using the same Vize mapper; CPU and memory appear in the table below."}" style="width:100%;height:auto"></picture>`,
    "",
    "| Corpus (SFCs) | Checker + Vize mapper | Wall p50 | Process-tree CPU p50 | Largest-process RSS p50 |",
    "| --- | --- | ---: | ---: | ---: |",
    ...rows,
    "",
    japanese
      ? "時間・CPU・RSS はそれぞれ 7 回の中央値です。RSS は最大の単一プロセスの high-water mark で、プロセスツリーの合計ではありません。速い設定が使う CPU とメモリも比較してください。"
      : "Wall, CPU and RSS are separate medians of seven runs. RSS is the largest individual process high-water mark, not combined process-tree memory. Compare the CPU and memory cost of each latency setting too.",
    "",
    japanese
      ? "**実コードへの仕込みエラー 144 件。** TypeScript 7.1 と tsrs 0.20 `--fast` の両方で、指定位置に各診断が 1 回だけ現れ、他の診断に変化がないことを検査しました。全 Vue 機能の網羅率ではありません。tsrs 0.23 と通常モードには、この仕込み検査の結果を転用していません。"
      : "**144 planted error scenarios in real components.** TypeScript 7.1 and tsrs 0.20 `--fast` each reported every expected diagnostic exactly once at its authored position, with no collateral diagnostic changes. This is fixed-scenario coverage, not a percentage of Vue features. The planted check was not repeated for tsrs 0.23 or default mode.",
    "",
    "| Corpus | TypeScript + Vize | tsrs 0.20 --fast + Vize | Collateral changes |",
    "| --- | ---: | ---: | ---: |",
    ...plants,
    "",
    japanese
      ? "Vue マッパーと vue-tsc は参照として実行していますが、診断が異なるため速度順位に含めていません。同一ソースを 2 回配置した A/A 比較であり、Vize の変更前後の高速化を示す計測ではありません。"
      : "Vue's mapper and vue-tsc were also run as references. Their diagnostics differ, so they receive no speed ranking here. Base and head use the same source: this A/A control does not demonstrate an optimization to Vize.",
    "",
    `**${measurement.date}** · ${code(measurement.measurement.runner)} · Node ${code(measurement.measurement.node)} · Vize source [${code(measurement.source.slice(0, 12))}](https://github.com/ubugeeei-prod/vize/commit/${measurement.source})`,
    "",
    `TypeScript ${code(measurement.measurement.packages.typescript)} · tsrs ${code(measurement.measurement.packages.tsrs)} / ${code(measurement.measurement.packages["tsrs 0.23"])} · Vue ${code(measurement.measurement.packages.vue)} · @vue/content-mapper ${code(measurement.measurement.packages["@vue/content-mapper"])}.`,
    "",
    `[Actions and original artifact](${measurement.run}) · [All 336 samples and source revisions](https://github.com/ubugeeei-prod/vize/tree/main/tools/benchmarks/results/native-vue-checking) · [Reproduce the corpus comparison](https://github.com/ubugeeei-prod/vize/blob/${measurement.source}/.github/workflows/03-typecheck-compare.yml)`,
  ].join("\n");
}

export async function publishNativeChecking(check = false): Promise<void> {
  const { measurement, corpora } = loadResults();
  const products = new Map<string, string>();
  for (const [language, japanese] of [
    ["en", false],
    ["ja", true],
  ] as const) {
    for (const mobile of [false, true])
      products.set(
        `docs/public/benchmarks/native-vue-checking-${language}${mobile ? "-mobile" : ""}.svg`,
        renderChart(corpora, japanese, mobile),
      );
    const file = `docs/content/${japanese ? "ja/" : ""}guide/content-mapper.md`;
    const current = readFileSync(resolve(root, file), "utf8");
    const start = "<!-- benchmark:native-checking:start -->",
      end = "<!-- benchmark:native-checking:end -->";
    assert.equal(current.split(start).length, 2);
    assert.equal(current.split(end).length, 2);
    products.set(
      file,
      current.replace(
        new RegExp(`${start}[\\s\\S]*?${end}`, "u"),
        `${start}\n\n${section(measurement, corpora, japanese)}\n\n${end}`,
      ),
    );
  }
  const readme = "README.md",
    current = readFileSync(resolve(root, readme), "utf8");
  const start = "<!-- benchmark:native-checking:start -->",
    end = "<!-- benchmark:native-checking:end -->";
  assert.equal(current.split(start).length, 2);
  assert.equal(current.split(end).length, 2);
  const rows = corpora.map(
    (corpus) =>
      `| ${corpus.label} (${corpus.sfcs}) | ${hosts.map((host) => `${milliseconds(laneFor(corpus, host))} ms`).join(" | ")} |`,
  );
  const table = [
    "Native Vue checking on pinned real-project sources, with the **same source-built Vize mapper and matching normalized diagnostics**. Seven fresh-cache runs on Blacksmith 32 vCPU, recorded 2026-12-04:",
    "",
    "| Corpus (SFCs) | Native TS 7.1 beta | tsrs 0.20 default | tsrs 0.20 --fast | tsrs 0.23 --fast |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...rows,
    "",
    "Median elapsed time; benchmark dependency closures include unresolved imports. Commands use their default worker policies. [Charts, CPU, memory, 144 planted error scenarios, exact versions and raw evidence](https://vizejs.dev/guide/content-mapper#recorded-checker-comparison) explain the measured scope. These are checker-configuration results, not a Vize/Vue mapper speed ranking.",
  ].join("\n");
  products.set(
    readme,
    current.replace(new RegExp(`${start}[\\s\\S]*?${end}`, "u"), `${start}\n\n${table}\n\n${end}`),
  );
  for (const [file, contents] of products) {
    const path = resolve(root, file);
    const result = file.endsWith(".md")
      ? await format(file, contents)
      : { code: contents, errors: [] };
    assert.equal(result.errors.length, 0, `format ${file}`);
    if (check) assert.equal(readFileSync(path, "utf8"), result.code, `regenerate ${file}`);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, result.code);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await publishNativeChecking(process.argv.includes("--check"));
