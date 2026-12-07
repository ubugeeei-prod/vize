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

**Measured:** 2026-12-07T04:58:47.025Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compiler, lint and format rows use the recorded single-thread configurations. Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI), with the recorded rule exclusions; rule sets and startup boundaries differ. Build rows retain the recorded benchmark configuration: the Vite row precompiles the entire input in one batch, rather than default chunks. Parallel scaling and every configuration remain in the full snapshot. Portable compilation uses a sequential single-thread loop for both tools.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-en-light.svg" alt="Vize vs. existing tools" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-en-dark.svg" alt="Vize vs. existing tools" width="720">
</p>

| Workload                                        | Files  | Existing tool          | Existing | Vize    | Comparison   |
| ----------------------------------------------- | ------ | ---------------------- | -------- | ------- | ------------ |
| SFC compile                                     | 15,000 | @vue/compiler-sfc (1T) | 15.96s   | 3.34s   | 4.8× faster  |
| Large SFC compile                               | 1      | @vue/compiler-sfc (1T) | 174.7ms  | 35.1ms  | 5.0× faster  |
| Large SFC type check                            | 1      | vue-tsc                | 2.90s    | 435.2ms | 6.7× faster  |
| Lint                                            | 15,000 | eslint-plugin-vue (1T) | 97.09s   | 6.30s   | 15.4× faster |
| Format                                          | 15,000 | Prettier CLI           | 145.89s  | 4.05s   | 36.0× faster |
| Type check (tsrs --fast + Vize Content Mapper)  | 500    | vue-tsc                | 8.08s    | 227.3ms | 35.6× faster |
| Vite build                                      | 1,000  | @vitejs/plugin-vue     | 1.33s    | 492.0ms | 2.7× faster  |
| Vite dev: server start                          | 1,000  | @vitejs/plugin-vue     | 103.7ms  | 111.8ms | 1.1× slower  |
| Vite dev: first load, client                    | 1,000  | @vitejs/plugin-vue     | 898.7ms  | 478.7ms | 1.9× faster  |
| Vite dev: first load, ssr                       | 1,000  | @vitejs/plugin-vue     | 643.1ms  | 319.7ms | 2.0× faster  |
| Vite dev: component edit, hot-update hooks      | 1,000  | @vitejs/plugin-vue     | 6.3ms    | 24.6ms  | 3.9× slower  |
| Vite dev: component edit served, client + ssr   | 1,000  | @vitejs/plugin-vue     | 3.9ms    | 2.5ms   | 1.6× faster  |
| Vite dev: shared type edit, hot-update hooks    | 1,000  | @vitejs/plugin-vue     | 3.4ms    | 26.5ms  | 7.7× slower  |
| Vite dev: shared type edit served, client + ssr | 1,000  | @vitejs/plugin-vue     | 1.00s    | 449.8ms | 2.2× faster  |
| Nuxt build                                      | 500    | Nuxt default compiler  | 3.64s    | 3.17s   | 1.1× faster  |
| Musea                                           | 240    | —                      | n/a      | 113.7ms | unavailable  |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-en-light.svg" alt="Every measured step, including slower ones. Each row is scaled to its slower tool." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-en-dark.svg" alt="Every measured step, including slower ones. Each row is scaled to its slower tool." width="720">
</p>

Each comparison is existing-tool time divided by Vize time. Every measured row is shown, including slower rows. The complete snapshot also includes rejected comparators and Musea stages, which have no equivalent incumbent.

Type-check ratios compare Vize with vue-tsc, the type checker Vue projects run today. vue-tsc drives the JavaScript TypeScript compiler while Vize drives native tsgo, so the ratio covers the whole toolchain rather than the Vue layer alone; the per-engine-class tables in the full snapshot rank same-engine tools against each other to isolate that layer. Each timed invocation passes diagnostic-work validation. Diagnostic coverage differs between tools; these ratios do not prove accuracy parity or a performance improvement over an earlier Vize version. Rejected comparators have no published timing or rank.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

## Type check · 500 SFC

The same generated SFCs, strict templates, and planted-error gates apply to every row. Each setting uses its recorded worker policy; widths and --fast are separate rows. CPU includes reaped descendants; RSS is the largest individual process, not total process-tree memory. Each Vize check invocation starts with an empty application cache; OS caches are not flushed. Diagnostics differ between some rows; a speed ratio is published only between rows that report the same diagnostics.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-en-light.svg" alt="Type check · 500 SFCs" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-en-dark.svg" alt="Type check · 500 SFCs" width="720">
</p>

| Command / mapper                   | Setting                          | Elapsed p50 | CPU p50 | Peak RSS p50 | Diagnostics |
| ---------------------------------- | -------------------------------- | ----------- | ------- | ------------ | ----------- |
| vue-tsc                            | default                          | 8.08s       | 12.33s  | 1372 MiB     | 0           |
| Vize check (1T)                    | --servers 1, RAYON_NUM_THREADS=1 | 649.5ms     | 3.36s   | 627 MiB      | 0           |
| Vize check (max)                   | auto servers                     | 528.6ms     | 4.46s   | 152 MiB      | 0           |
| Vize check (--checkers 4)          | --checkers 4                     | 492.5ms     | 6.82s   | 199 MiB      | 0           |
| Vize check (--checkers 8)          | --checkers 8                     | 495.7ms     | 6.83s   | 311 MiB      | 0           |
| Vize check (--checkers 16)         | --checkers 16                    | 508.3ms     | 6.92s   | 551 MiB      | 0           |
| Vize check (--checkers 32)         | --checkers 32                    | 520.4ms     | 7.07s   | 997 MiB      | 0           |
| tsgo + Vize mapper                 | default                          | 271.1ms     | 1.86s   | 227 MiB      | 0           |
| tsgo + Vize mapper (--checkers 4)  | --checkers 4                     | 273.1ms     | 1.85s   | 237 MiB      | 0           |
| tsgo + Vize mapper (--checkers 8)  | --checkers 8                     | 255.5ms     | 1.80s   | 237 MiB      | 0           |
| tsgo + Vize mapper (--checkers 16) | --checkers 16                    | 253.7ms     | 2.04s   | 253 MiB      | 0           |
| tsgo + Vize mapper (--checkers 32) | --checkers 32                    | 251.5ms     | 2.09s   | 273 MiB      | 0           |
| tsgo + Vue mapper                  | default                          | 3.07s       | 6.89s   | 557 MiB      | 55          |
| tsgo + Vue mapper (--checkers 4)   | --checkers 4                     | 3.09s       | 6.88s   | 559 MiB      | 55          |
| tsgo + Vue mapper (--checkers 8)   | --checkers 8                     | 2.95s       | 7.13s   | 561 MiB      | 55          |
| tsgo + Vue mapper (--checkers 16)  | --checkers 16                    | 2.95s       | 7.75s   | 557 MiB      | 55          |
| tsgo + Vue mapper (--checkers 32)  | --checkers 32                    | 2.91s       | 9.15s   | 603 MiB      | 55          |
| tsrs + Vize mapper                 | default                          | 239.9ms     | 750.0ms | 172 MiB      | 0           |
| tsrs + Vize mapper (--fast)        | --fast                           | 227.3ms     | 800.0ms | 177 MiB      | 0           |
| tsrs + Vue mapper                  | default                          | 2.94s       | 4.73s   | 558 MiB      | 55          |
| tsrs + Vue mapper (--fast)         | --fast                           | 2.86s       | 5.06s   | 564 MiB      | 55          |

tsgo: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Exact package versions](https://github.com/ubugeeei-prod/vize/tree/65fe556597cd4335c6e915e5daa1b80f52632edf/tools/benchmarks) · [Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

## Public npm release: portable workloads: Linux · 0.857.0

**Measured:** 2026-12-07T04:47:44.234Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux.json)

**Exact package versions:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-linux/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison   |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ------------ |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 58.0ms   | 22.1ms  | 2.6× faster  |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 295.3ms  | 162.0ms | 1.8× faster  |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 106.9ms  | 110.4ms | 1.03× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 860.0ms  | 425.1ms | 2.0× faster  |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 590.4ms  | 283.7ms | 2.1× faster  |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 9.2ms    | 9.9ms   | 1.1× slower  |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 3.6ms    | 2.2ms   | 1.7× faster  |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.5ms    | 22.9ms  | 6.5× slower  |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 978.4ms  | 423.7ms | 2.3× faster  |

## Public npm release: portable workloads: macOS · 0.857.0

**Measured:** 2026-12-07T04:48:17.612Z · **Runner:** `blacksmith-12vcpu-macos-15` (12 CPU, arm64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin.json)

**Exact package versions:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-darwin/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 41.5ms   | 17.4ms  | 2.4× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 208.3ms  | 175.9ms | 1.2× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 61.1ms   | 68.2ms  | 1.1× slower |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 602.9ms  | 397.3ms | 1.5× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 383.2ms  | 275.4ms | 1.4× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 0.8ms    | 3.8ms   | 4.6× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 9.8ms    | 6.1ms   | 1.6× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 9.3ms    | 49.0ms  | 5.3× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 600.7ms  | 416.2ms | 1.4× faster |

## Public npm release: portable workloads: Windows · 0.857.0

**Measured:** 2026-12-07T04:48:55.514Z · **Runner:** `blacksmith-32vcpu-windows-2025` (32 CPU, x64) · **Measured runs / warmups:** 3 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47751565763) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/65fe556597cd4335c6e915e5daa1b80f52632edf) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32.json)

**Exact package versions:** `@vizejs/native@0.857.0` · `@vizejs/vite-plugin@0.857.0` · `@vitejs/plugin-vue@6.0.10` · `vite@8.0.0` · `vue@3.5.46` · `typescript@6.0.3`.

[npm lock](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/portable-public-win32/package-lock.json) · SHA-256: `7793e1277fcfe5da4617b0b14f68a2955ddd88182080766d7b9eb1ac73d4af54`

| Workload                                        | Files | Existing tool          | Existing | Vize    | Comparison  |
| ----------------------------------------------- | ----- | ---------------------- | -------- | ------- | ----------- |
| SFC compile                                     | 1,000 | @vue/compiler-sfc (1T) | 139.8ms  | 25.9ms  | 5.4× faster |
| Vite build                                      | 1,000 | @vitejs/plugin-vue     | 620.9ms  | 352.4ms | 1.8× faster |
| Vite dev: server start                          | 1,000 | @vitejs/plugin-vue     | 105.7ms  | 90.1ms  | 1.2× faster |
| Vite dev: first load, client                    | 1,000 | @vitejs/plugin-vue     | 1.21s    | 677.4ms | 1.8× faster |
| Vite dev: first load, ssr                       | 1,000 | @vitejs/plugin-vue     | 839.0ms  | 386.2ms | 2.2× faster |
| Vite dev: component edit, hot-update hooks      | 1,000 | @vitejs/plugin-vue     | 17.9ms   | 23.5ms  | 1.3× slower |
| Vite dev: component edit served, client + ssr   | 1,000 | @vitejs/plugin-vue     | 5.3ms    | 2.7ms   | 1.9× faster |
| Vite dev: shared type edit, hot-update hooks    | 1,000 | @vitejs/plugin-vue     | 3.6ms    | 30.5ms  | 8.5× slower |
| Vite dev: shared type edit served, client + ssr | 1,000 | @vitejs/plugin-vue     | 1.35s    | 536.0ms | 2.5× faster |

## How to read these results

The full suite runs on Linux. macOS and Windows run only portable compile, Vite build and dev-server workloads, using packages installed from the public npm registry at the named release. Compare tools within a row; do not compare timings across runners, versions or workloads.

Dev servers start with fresh caches in separate processes. Requests follow the transformed SFC imports, including Vize's ?vue&vize URLs. Component edits, shared-type edits and restorations must produce current client and SSR output before their timings are accepted. Hook time and output-serving time measure separate parts of an edit, not browser-visible HMR latency.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)
