---
title: Benchmarks
description: "See where Vize saves time, and where it still takes longer. These are measured synthetic workloads; your app may behave differently."
---

# Benchmarks

<!-- Generated from benchmark JSON. Do not edit numbers by hand. -->

See where Vize saves time, and where it still takes longer. These are measured synthetic workloads; your app may behave differently.

## Linux: full toolchain

<a id="sfc-compile"></a>

Built from source at the recorded commit. The build's own version string is `vize 0.474.0-dev`.

**Measured:** 2026-12-02T06:51:16.091Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compiler, lint and format rows use the recorded single-thread configurations. Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI), with the recorded rule exclusions; rule sets and startup boundaries differ. Build rows retain the recorded benchmark configuration: the Vite row precompiles the entire input in one batch, rather than default chunks. Parallel scaling and every configuration remain in the full snapshot. Portable compilation uses a sequential single-thread loop for both tools.

Time within each workload; shorter is faster. Bar widths are normalized separately for each row.

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/tool-comparison-en-mobile.svg"><img src="/benchmarks/tool-comparison-en.svg" alt="Time within each workload; shorter is faster. Bar widths are normalized separately for each row." style="width:100%;height:auto"></picture>

| Workload                                        | Files  | Existing tool          | Existing | Vize    | Comparison                                                 |
| ----------------------------------------------- | ------ | ---------------------- | -------- | ------- | ---------------------------------------------------------- |
| SFC compile                                     | 15,000 | @vue/compiler-sfc (1T) | 15.78s   | 3.22s   | 4.9× faster                                                |
| Large SFC compile                               | 1      | @vue/compiler-sfc (1T) | 173.8ms  | 34.0ms  | 5.1× faster                                                |
| Large SFC type check                            | 1      | vue-tsc                | 2.75s    | 429.1ms | 6.4× faster                                                |
| Lint                                            | 15,000 | eslint-plugin-vue (1T) | 96.52s   | 6.17s   | 15.6× faster                                               |
| Format                                          | 15,000 | Prettier CLI           | 140.11s  | 3.94s   | 35.6× faster                                               |
| Type check                                      | 500    | vue-tsc                | 7.20s    | 498.5ms | Diagnostic mismatch; not comparable (450 vs 0 diagnostics) |
| Vite build                                      | 1,000  | @vitejs/plugin-vue     | 1.27s    | 473.3ms | 2.7× faster                                                |
| Vite dev: server start                          | 1,000  | @vitejs/plugin-vue     | 115.4ms  | 101.6ms | 1.1× faster                                                |
| Vite dev: first load, client                    | 1,000  | @vitejs/plugin-vue     | 879.4ms  | 438.2ms | 2.0× faster                                                |
| Vite dev: first load, ssr                       | 1,000  | @vitejs/plugin-vue     | 619.1ms  | 317.4ms | 2.0× faster                                                |
| Vite dev: component edit, hot-update hooks      | 1,000  | @vitejs/plugin-vue     | 6.5ms    | 33.3ms  | 5.1× slower                                                |
| Vite dev: component edit served, client + ssr   | 1,000  | @vitejs/plugin-vue     | 4.3ms    | 2.7ms   | 1.6× faster                                                |
| Vite dev: shared type edit, hot-update hooks    | 1,000  | @vitejs/plugin-vue     | 3.5ms    | 26.0ms  | 7.4× slower                                                |
| Vite dev: shared type edit served, client + ssr | 1,000  | @vitejs/plugin-vue     | 977.7ms  | 444.9ms | 2.2× faster                                                |
| Nuxt build                                      | 500    | Nuxt default compiler  | 3.54s    | 3.11s   | 1.1× faster                                                |
| Musea                                           | 240    | —                      | n/a      | 119.8ms | unavailable                                                |

**Type check: Diagnostic mismatch; not comparable.** Counts below are diagnostics / exit status. Timings are retained as observations; no speedup or engine ranking is published because these rows checked different diagnostic results, including within the same engine. Passing planted-error tests does not establish equivalent checking.

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

Each comparison is existing-tool time divided by Vize time. Every measured row is shown, including slower rows. The complete snapshot also includes rejected comparators and Musea stages, which have no equivalent incumbent.

Type-check ratios compare Vize with vue-tsc, the type checker Vue projects run today. vue-tsc drives the JavaScript TypeScript compiler while Vize drives native tsgo, so the ratio covers the whole toolchain rather than the Vue layer alone; the per-engine-class tables in the full snapshot rank same-engine tools against each other to isolate that layer. Each timed invocation passes diagnostic-work validation. Diagnostic coverage differs between tools; these ratios do not prove accuracy parity or a performance improvement over an earlier Vize version. Rejected comparators have no published timing or rank.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

## Public npm release: portable workloads: Linux · 0.830.0

**Measured:** 2026-12-02T07:53:43.344Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46835569125) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/8fee73b203d1d5f3ccead6890d1eff13bbb376a2) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Exact package versions:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 56.3ms   | 21.3ms  | 2.6× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 297.1ms  | 156.2ms | 1.9× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 93.1ms   | 114.3ms | 1.2× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 837.6ms  | 433.6ms | 1.9× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 589.2ms  | 286.2ms | 2.1× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 8.4ms    | 13.8ms  | 1.6× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 3.4ms    | 2.2ms   | 1.6× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.6ms    | 24.0ms  | 6.6× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 964.7ms  | 421.4ms | 2.3× faster |

## Public npm release: portable workloads: macOS · 0.830.0

**Measured:** 2026-12-02T06:57:24.292Z · **Runner:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Exact package versions:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 41.7ms   | 16.9ms  | 2.5× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 205.7ms  | 173.4ms | 1.2× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 62.2ms   | 67.0ms  | 1.1× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 604.9ms  | 387.2ms | 1.6× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 380.2ms  | 275.1ms | 1.4× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 0.7ms    | 4.2ms   | 6.1× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 10.1ms   | 6.1ms   | 1.7× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 9.2ms    | 49.1ms  | 5.3× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 608.1ms  | 425.1ms | 1.4× faster |

## Public npm release: portable workloads: Windows · 0.830.0

**Measured:** 2026-12-02T06:58:10.308Z · **Runner:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46828422000) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Exact package versions:** `@vizejs/native@0.830.0` · `@vizejs/vite-plugin@0.830.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `eda026de5cfabf5c0517910fb13122da88f1dfe790d7fe2b1b25c5816d2c2e20`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 157.1ms  | 24.7ms  | 6.4× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 615.0ms  | 353.3ms | 1.7× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 105.6ms  | 86.0ms  | 1.2× faster |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 1.26s    | 631.1ms | 2.0× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 838.1ms  | 399.2ms | 2.1× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 21.4ms   | 27.5ms  | 1.3× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 4.9ms    | 3.3ms   | 1.5× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.6ms    | 29.3ms  | 8.3× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 1.40s    | 547.5ms | 2.6× faster |

## How to read these results

The full suite runs on Linux. macOS and Windows run only portable compile, Vite build and dev-server workloads, using packages installed from the public npm registry at the named release. Compare tools within a row; do not compare timings across runners, versions or workloads.

Dev servers start with fresh caches in separate processes. Requests follow the transformed SFC imports, including Vize's ?vue&vize URLs. Component edits, shared-type edits and restorations must produce current client and SSR output before their timings are accepted. Hook time and output-serving time measure separate parts of an edit, not browser-visible HMR latency.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)
