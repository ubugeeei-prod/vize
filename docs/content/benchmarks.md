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

## Type check · 500 SFC

The same generated SFCs, strict templates, and planted-error gates apply to every row. Each setting uses its recorded worker policy; widths and --fast are separate rows. Diagnostics differ across mappers, so these timings do not establish a speed ranking. CPU includes reaped descendants; RSS is the largest individual process, not total process-tree memory. Each Vize check invocation starts with an empty application cache; OS caches are not flushed.

| Command / mapper                   | Setting                          | Elapsed p50 | CPU p50 | Peak RSS p50 | Diagnostics |
| ---------------------------------- | -------------------------------- | ----------- | ------- | ------------ | ----------- |
| vue-tsc                            | default                          | 7.20s       | 11.15s  | 1245 MiB     | 450         |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 626.6ms     | 3.01s   | 540 MiB      | 0           |
| Vize check (max)                   | auto servers                     | 498.5ms     | 4.18s   | 151 MiB      | 0           |
| Vize check (--checkers 4)          | --checkers 4                     | 442.7ms     | 5.46s   | 175 MiB      | 0           |
| Vize check (--checkers 8)          | --checkers 8                     | 435.4ms     | 5.23s   | 261 MiB      | 0           |
| Vize check (--checkers 16)         | --checkers 16                    | 447.1ms     | 5.09s   | 444 MiB      | 0           |
| Vize check (--checkers 32)         | --checkers 32                    | 470.9ms     | 5.34s   | 822 MiB      | 0           |
| tsgo + Vize mapper                 | default                          | 259.3ms     | 1.92s   | 245 MiB      | 0           |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 257.5ms     | 1.95s   | 243 MiB      | 0           |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 254.3ms     | 1.93s   | 252 MiB      | 0           |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 255.0ms     | 2.13s   | 271 MiB      | 0           |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 268.4ms     | 2.45s   | 313 MiB      | 0           |
| tsgo + Vue mapper                  | default                          | 2.83s       | 6.53s   | 533 MiB      | 450         |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 2.86s       | 6.52s   | 530 MiB      | 450         |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.75s       | 7.15s   | 527 MiB      | 450         |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.69s       | 7.62s   | 542 MiB      | 450         |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.70s       | 9.75s   | 694 MiB      | 450         |
| tsrs + Vize mapper                 | default                          | 217.1ms     | 680.0ms | 191 MiB      | 0           |
| tsrs + Vize mapper (--fast)        | --fast                           | 211.9ms     | 760.0ms | 201 MiB      | 0           |
| tsrs + Vue mapper                  | default                          | 2.68s       | 4.40s   | 523 MiB      | 450         |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.55s       | 4.73s   | 527 MiB      | 450         |

tsgo: `Version 7.1.0-beta` · tsrs: `Version 7.1.0-beta (tsrs 0.20.1-ts7.1.0-beta, microsoft/TypeScript@3e9236361fa9)` · @vue/content-mapper: `4.0.0-alpha.3` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Exact package versions](https://github.com/ubugeeei-prod/vize/tree/70da12bb7dab271730fe5bc73c29bcc37d0edbc7/tools/benchmarks) · [Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

## Public npm release: portable workloads: Linux · 0.853.0

**Measured:** 2026-12-06T14:16:52.760Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Exact package versions:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 59.2ms   | 21.7ms  | 2.7× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 291.2ms  | 153.8ms | 1.9× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 100.3ms  | 108.5ms | 1.1× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 847.1ms  | 434.2ms | 2.0× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 583.0ms  | 286.9ms | 2.0× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 8.5ms    | 10.0ms  | 1.2× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 3.4ms    | 2.2ms   | 1.6× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.6ms    | 23.4ms  | 6.4× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 969.9ms  | 418.1ms | 2.3× faster |

## Public npm release: portable workloads: macOS · 0.853.0

**Measured:** 2026-12-06T14:16:54.452Z · **Runner:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Exact package versions:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 42.8ms   | 18.0ms  | 2.4× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 216.1ms  | 170.6ms | 1.3× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 61.9ms   | 69.6ms  | 1.1× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 612.1ms  | 411.0ms | 1.5× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 400.9ms  | 281.3ms | 1.4× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 0.7ms    | 3.9ms   | 5.8× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 10.1ms   | 6.4ms   | 1.6× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 9.4ms    | 50.6ms  | 5.4× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 618.2ms  | 428.8ms | 1.4× faster |

## Public npm release: portable workloads: Windows · 0.853.0

**Measured:** 2026-12-06T14:17:37.813Z · **Runner:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47659673556) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/6e3d8d46bf0ea754bdca725b06b12c4be942c9d6) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Exact package versions:** `@vizejs/native@0.853.0` · `@vizejs/vite-plugin@0.853.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `cff1d1210fa70578f3be75f0f135cf930c3cadcb86b890107a00e8e1156efe44`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 139.8ms  | 29.4ms  | 4.8× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 648.4ms  | 343.1ms | 1.9× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 107.1ms  | 92.1ms  | 1.2× faster |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 1.21s    | 664.5ms | 1.8× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 863.9ms  | 388.1ms | 2.2× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 26.0ms   | 29.2ms  | 1.1× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 5.1ms    | 2.8ms   | 1.8× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.7ms    | 28.9ms  | 7.9× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 1.39s    | 553.4ms | 2.5× faster |

## How to read these results

The full suite runs on Linux. macOS and Windows run only portable compile, Vite build and dev-server workloads, using packages installed from the public npm registry at the named release. Compare tools within a row; do not compare timings across runners, versions or workloads.

Dev servers start with fresh caches in separate processes. Requests follow the transformed SFC imports, including Vize's ?vue&vize URLs. Component edits, shared-type edits and restorations must produce current client and SSR output before their timings are accepted. Hook time and output-serving time measure separate parts of an edit, not browser-visible HMR latency.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)
