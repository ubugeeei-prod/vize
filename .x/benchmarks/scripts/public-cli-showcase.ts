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
