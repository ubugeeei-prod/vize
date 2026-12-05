/** Render the recorded shipping-CLI observations; never collect timing while rendering. */
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const measurement = JSON.parse(
  readFileSync(
    resolve(root, "tools/benchmarks/results/public-cli-scoped-css-0.846.0.json"),
    "utf8",
  ),
) as {
  runs: unknown[];
  measurement: { normalSamples: number; warmups: number; sameJobObserverControls: number };
  rows: { case: string; cpuRatios: number[]; wallRatios: number[]; rssRatios: number[] }[];
};
assert.equal(measurement.runs.length, 3);
assert.equal(measurement.measurement.normalSamples, 486);
assert.equal(measurement.measurement.warmups, 54);
assert.equal(measurement.measurement.sameJobObserverControls, 51);
assert.equal(measurement.rows.length, 9);
for (const row of measurement.rows)
  for (const metric of [row.cpuRatios, row.wallRatios, row.rssRatios]) {
    assert.equal(metric.length, 3);
    assert(metric.every((value) => Number.isFinite(value) && value > 0));
  }
const names = {
  en: [
    "Plain scoped CSS",
    "Unicode selector",
    "@media",
    "@keyframes",
    "Vendor keyframes",
    "Quoted / commented markers",
    "128 selectors",
    "Lint · control",
    "Format · control",
  ],
  ja: [
    "通常の scoped CSS",
    "Unicode セレクター",
    "@media",
    "@keyframes",
    "ベンダー付き keyframes",
    "文字列・コメント内の記号",
    "128 セレクター",
    "Lint · 対照",
    "Format · 対照",
  ],
};
const percentage = (ratio: number) =>
  `${ratio < 1 ? "−" : "+"}${Math.abs((ratio - 1) * 100).toFixed(1)}`;
function figure(language: "en" | "ja", mobile: boolean): string {
  const ja = language === "ja";
  const width = mobile ? 560 : 960;
  const height = mobile ? 1010 : 738;
  const start = mobile ? 186 : 176;
  const step = mobile ? 78 : 54;
  const left = mobile ? 24 : 290;
  const right = mobile ? width - 24 : 774;
  const x = (ratio: number) => left + ((ratio - 0.6) / 0.5) * (right - left);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">`,
    `<title id="title">${ja ? "公開 CLI の単一 SFC ビルドと対照ケース" : "Public CLI single-SFC builds and controls"}</title>`,
    `<desc id="desc">${ja ? "Vize 0.845.0 と 0.846.0 の CPU 時間。3 回の Blacksmith 実行それぞれの 9 ペアの中央値を表示。ビルド 7 ケースは減少、lint 対照は増加。アプリ全体のビルド時間や信頼区間ではありません。" : "CPU time for Vize 0.845.0 versus 0.846.0. Three Blacksmith runs, each with nine alternating pairs per case. Seven build cases decrease; lint control increases. Ranges are run medians, not confidence intervals or whole-application build results."}</desc>`,
    `<style>:root{--ink:#121212;--muted:#5a5750;--rule:#c6c2b6;--paper:#f4f1e9}text{font:18px 'Helvetica Neue',Helvetica,Arial,'Noto Sans CJK JP',system-ui,sans-serif;fill:var(--ink)}.headline{font-size:26px;font-weight:600;letter-spacing:-.5px}.meta{font:13px 'JetBrains Mono',ui-monospace,monospace;fill:var(--muted)}.rule{stroke:var(--rule)}.range{stroke:var(--ink);stroke-width:3;stroke-linecap:round}.dot{fill:var(--ink)}.paper{fill:var(--paper)}@media(prefers-color-scheme:dark){:root{--ink:#e8e4dc;--muted:#aba79e;--rule:#4b4942;--paper:#141414}}</style>`,
    `<rect class="paper" width="${width}" height="${height}"/><path class="rule" d="M24 16.5H${width - 24}"/>`,
    `<text class="headline" x="24" y="54">${ja ? "単一 SFC ビルドの CPU を削減" : "Scoped builds, less CPU"}</text>`,
    `<text class="meta" x="24" y="82">0.845.0 → 0.846.0 / PUBLIC LINUX GNU CLI / 1 CPU</text>`,
    `<text class="meta" x="24" y="104">3 BLACKSMITH RUNS / 9 PAIRS PER CASE PER RUN</text>`,
    `<text class="meta" x="24" y="130">${ja ? "CPU 比 / 0.845.0 = 1.0× / 小さいほど高速" : "CPU RATIO / 0.845.0 = 1.0× / LOWER IS BETTER"}</text>`,
  ];
  for (const [index, row] of measurement.rows.entries()) {
    const y = start + index * step;
    const low = Math.min(...row.cpuRatios),
      high = Math.max(...row.cpuRatios);
    const plotY = mobile ? y + 24 : y - 5;
    lines.push(`<text x="24" y="${y}">${names[language][index]}</text>`);
    lines.push(
      `<text x="${width - 24}" y="${y}" text-anchor="end">${percentage(low)}…${percentage(high)}%</text>`,
    );
    lines.push(`<path class="rule" d="M${x(1).toFixed(2)} ${plotY - 12}v24"/>`);
    lines.push(`<path class="range" d="M${x(low).toFixed(2)} ${plotY}H${x(high).toFixed(2)}"/>`);
    for (const ratio of row.cpuRatios)
      lines.push(`<circle class="dot" cx="${x(ratio).toFixed(2)}" cy="${plotY}" r="3.5"/>`);
  }
  const bottom = mobile ? 910 : 678;
  lines.push(`<path class="rule" d="M24 ${bottom - 22}.5H${width - 24}"/>`);
  lines.push(
    `<text class="meta" x="24" y="${bottom}">${ja ? "範囲は 3 実行の中央値 / 信頼区間ではありません" : "RANGE OF THREE RUN MEDIANS / NOT A CONFIDENCE INTERVAL"}</text>`,
  );
  lines.push(
    `<text class="meta" x="24" y="${bottom + 22}">FRESH PROCESS / WARM FILESYSTEM / IDENTICAL PRODUCTS</text>`,
  );
  lines.push(
    `<text class="meta" x="24" y="${bottom + 44}">486 OBSERVATIONS / 54 WARMUPS / 2026-12-05 UTC</text></svg>`,
  );
  return lines.join("\n") + "\n";
}
for (const language of ["en", "ja"] as const)
  for (const mobile of [false, true])
    writeFileSync(
      resolve(
        root,
        `docs/public/benchmarks/public-cli-scoped-css-${language}${mobile ? "-mobile" : ""}.svg`,
      ),
      figure(language, mobile),
    );

const range = (ratios: number[]) => {
  const low = Math.min(...ratios),
    high = Math.max(...ratios);
  return low === 1 && high === 1 ? "0.0%" : `${percentage(low)}…${percentage(high)}%`;
};
for (const language of ["en", "ja"] as const) {
  const page = resolve(
    root,
    `docs/content/${language === "ja" ? "ja/" : ""}guide/standalone-cli-performance.md`,
  );
  const source = readFileSync(page, "utf8");
  const table = [
    language === "ja"
      ? "| ケース | CPU 時間の変化 | 経過時間の変化 | 子プロセスのピーク RSS の変化 |"
      : "| Case | CPU change | Wall-time change | Peak child RSS change |",
    "| --- | ---: | ---: | ---: |",
    ...measurement.rows.map(
      (row, index) =>
        `| ${names[language][index]} | ${range(row.cpuRatios)} | ${range(row.wallRatios)} | ${range(row.rssRatios)} |`,
    ),
  ].join("\n");
  const marker = /<!-- benchmark:public-cli:start -->[\s\S]*?<!-- benchmark:public-cli:end -->/u;
  assert(marker.test(source));
  writeFileSync(
    page,
    source.replace(
      marker,
      `<!-- benchmark:public-cli:start -->\n\n${table}\n\n<!-- benchmark:public-cli:end -->`,
    ),
  );
}
