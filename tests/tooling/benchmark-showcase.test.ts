import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { PortableSnapshot } from "../../tools/benchmarks/scripts/benchmark-types.ts";
import { mismatchCell } from "../../tools/benchmarks/scripts/benchmark-comparability.ts";
import {
  comparison,
  pairMismatch,
  showcasePage,
  showcasePair,
} from "../../tools/benchmarks/scripts/benchmark-showcase.ts";
import { chartPath } from "../../tools/benchmarks/scripts/benchmark-charts.ts";
import {
  SHOWCASE_LOCALES,
  type ShowcaseLocale,
} from "../../tools/benchmarks/scripts/benchmark-showcase-locales.ts";
import { surfaceLabel } from "../../tools/benchmarks/scripts/published-snapshot-locales.mjs";

const data = JSON.parse(
  readFileSync(
    new URL("../../tools/benchmarks/results/tool-benchmark-latest.json", import.meta.url),
    "utf8",
  ),
);
const portable = ["linux", "darwin", "win32"].map(
  (platform) =>
    JSON.parse(
      readFileSync(
        new URL(`../../tools/benchmarks/results/portable-public-${platform}.json`, import.meta.url),
        "utf8",
      ),
    ) as PortableSnapshot,
);

test("every locale publishes every measured workload and its exact source identity", () => {
  for (const locale of Object.keys(SHOWCASE_LOCALES) as ShowcaseLocale[]) {
    const page = showcasePage(data, portable, locale);
    for (const surface of data.surfaces) {
      assert.ok(page.includes(`| ${surfaceLabel(surface, locale)}`), `${locale}/${surface.id}`);
    }
    assert.ok(page.includes(data.commit.sha));
    assert.ok(page.includes(data.commit.runUrl));
    assert.ok(page.includes(data.versions.vize));
    assert.ok(page.includes(SHOWCASE_LOCALES[locale].scope));
    const check = data.surfaces.find((surface: { id: string }) => surface.id === "check");
    assert.ok(
      page.includes(
        pairMismatch(check)
          ? mismatchCell(check, locale, showcasePair(check).vize?.id ?? null)
          : comparison(showcasePair(check).ratio, locale),
      ),
    );
    for (const name of ["overview", "typecheck", "vite-dev"])
      for (const theme of ["light", "dark"] as const)
        assert.ok(
          page.includes(chartPath(name, locale, theme).replace(/^docs\/public/u, "")),
          `${locale}/${name}-${theme}`,
        );
    assert.doesNotMatch(page, /<picture/u);
    for (const result of portable) {
      const section = page
        .split(
          `## ${SHOWCASE_LOCALES[locale].portable}: ${{ linux: "Linux", darwin: "macOS", win32: "Windows" }[result.runner.platform]}`,
        )[1]
        ?.split("\n## ")[0];
      assert.ok(section);
      assert.ok(section.includes(result.release));
      assert.ok(section.includes(result.packageLockSha256));
      assert.ok(section.includes(result.commit.runUrl));
      for (const surface of result.surfaces)
        assert.ok(section.includes(`| ${surfaceLabel(surface, locale)} |`));
      for (const [name, version] of Object.entries(result.versions))
        assert.ok(section.includes(`${name}@${version}`));
    }
  }
});

test("near-parity slowdowns retain their direction and zero timings have no ratio", () => {
  for (const [locale, strings] of Object.entries(SHOWCASE_LOCALES) as Array<
    [ShowcaseLocale, typeof SHOWCASE_LOCALES.en]
  >) {
    for (const ratio of [0.98, 0.99999, 0.000001]) {
      assert.ok(comparison(ratio, locale).includes(strings.slower));
      assert.notEqual(comparison(ratio, locale), strings.even);
    }
    assert.equal(comparison(1, locale), strings.even);
    for (const ratio of [0, null, Infinity, NaN])
      assert.equal(comparison(ratio, locale), strings.unavailable);
  }
});
