import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { BenchmarkSnapshot } from "../../tools/benchmarks/scripts/benchmark-types.ts";
import {
  homeBenchmarkAction,
  heroBenchmarkSummary,
  shortReadmeBenchmark,
} from "../../tools/benchmarks/scripts/benchmark-frontpage.ts";
import {
  SHOWCASE_LOCALES,
  type ShowcaseLocale,
} from "../../tools/benchmarks/scripts/benchmark-showcase-locales.ts";
import { showcasePair } from "../../tools/benchmarks/scripts/benchmark-showcase.ts";

const data = JSON.parse(
  readFileSync(
    new URL("../../tools/benchmarks/results/tool-benchmark-latest.json", import.meta.url),
    "utf8",
  ),
) as BenchmarkSnapshot;

test("every home refresh preserves existing content and links a scoped recorded workload", () => {
  for (const locale of Object.keys(SHOWCASE_LOCALES) as ShowcaseLocale[]) {
    const prefix = locale === "en" ? "" : locale + "/";
    const source = readFileSync(
      new URL(`../../docs/content/${prefix}index.md`, import.meta.url),
      "utf8",
    );
    const refreshed = homeBenchmarkAction(source, locale, data);
    assert.equal(homeBenchmarkAction(refreshed, locale, data), refreshed);
    assert.ok(refreshed.includes(`link: /${prefix}benchmarks.md#sfc-compile`));
    assert.ok(refreshed.includes(heroBenchmarkSummary(data, locale)));
    assert.equal(refreshed.split("\nfeatures:\n")[1], source.split("\nfeatures:\n")[1]);
  }
  // The type-check claim comes from the recorded medians, never from the
  // surface's primary ratio; a slower primary ratio is still disclosed.
  const changed = structuredClone(data);
  const withoutSlower = (text: string) => text.replace(/^Slower in this run: .*\n\n/mu, "");
  for (const ratio of [999999, 0.000001]) {
    changed.surfaces.find((row) => row.id === "check")!.primarySpeedup = ratio;
    assert.equal(heroBenchmarkSummary(changed, "en"), heroBenchmarkSummary(data, "en"));
    assert.equal(
      withoutSlower(shortReadmeBenchmark(changed)),
      withoutSlower(shortReadmeBenchmark(data)),
    );
  }
});

test("one-thread claims cannot gain speedup from a max-thread measurement", () => {
  const changed = structuredClone(data);
  for (const id of ["compile", "lint", "fmt"]) {
    const surface = changed.surfaces.find((row) => row.id === id)!;
    surface.variants.find((row) => row.id === surface.vizeMaxId)!.medianMs = 0.00001;
    surface.primarySpeedup = 9999999;
  }
  // Only the separately labelled all-cores claims may change.
  const oneThread = (text: string) => text.replace(/, \*\*[^*]+\*\* on all \d+ cores/gu, "");
  assert.equal(oneThread(shortReadmeBenchmark(changed)), oneThread(shortReadmeBenchmark(data)));
  assert.notEqual(shortReadmeBenchmark(changed), shortReadmeBenchmark(data));
  assert.equal(heroBenchmarkSummary(changed, "en"), heroBenchmarkSummary(data, "en"));
  assert.match(shortReadmeBenchmark(data), /one thread each/u);
  for (const id of ["compile", "lint", "fmt"]) {
    const missing = structuredClone(data.surfaces.find((row) => row.id === id)!);
    missing.vizeSingleId = null;
    assert.throws(() => showcasePair(missing), /missing single-thread pair/u);
  }
});
