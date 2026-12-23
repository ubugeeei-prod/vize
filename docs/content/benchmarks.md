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

**Measured:** 2026-12-07T11:12:50.137Z · **Runner:** `blacksmith-32vcpu-ubuntu-2404` (32 CPU, x64) · **Measured runs / warmups:** 5 / 1.

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/47804899213) · [Source commit](https://github.com/ubugeeei-prod/vize/commit/f69a5d5a14e232e424ed53f7dfe470403a3ccbda) · [Raw JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Compiler, lint and format rows use the recorded single-thread configurations. Lint compares ESLint Vue recommended (API) with Vize ecosystem (CLI), with the recorded rule exclusions; rule sets and startup boundaries differ. Build rows retain the recorded benchmark configuration: the Vite row precompiles the entire input in one batch, rather than default chunks. Parallel scaling and every configuration remain in the full snapshot. Portable compilation uses a sequential single-thread loop for both tools.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/overview-en-light.svg" alt="Vize vs. existing tools" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/overview-en-dark.svg" alt="Vize vs. existing tools" width="720">
</p>

| Workload                                        | Files  | Existing tool          | Existing | Vize    | Comparison    |
| ----------------------------------------------- | ------ | ---------------------- | -------- | ------- | ------------- |
| SFC compile                                     | 15,000 | @vue/compiler-sfc (1T) | 15.87s   | 3.30s   | 4.8× faster   |
| Large SFC compile                               | 1      | @vue/compiler-sfc (1T) | 172.3ms  | 33.5ms  | 5.1× faster   |
| Large SFC type check                            | 1      | vue-tsc                | 2.83s    | 424.1ms | 6.7× faster   |
| Lint                                            | 15,000 | eslint-plugin-vue (1T) | 94.53s   | 6.19s   | 15.3× faster  |
| Format                                          | 15,000 | Prettier CLI           | 142.99s  | 4.04s   | 35.4× faster  |
| Type check (tsc 7 + Vize mapper)                | 15,000 | vue-tsc                | 259.76s  | 2.52s   | 103.0× faster |
| Vite build                                      | 5,000  | @vitejs/plugin-vue     | 6.79s    | 3.16s   | 2.1× faster   |
| Vite dev: server start                          | 1,000  | @vitejs/plugin-vue     | 98.9ms   | 110.8ms | 1.1× slower   |
| Vite dev: first load, client                    | 1,000  | @vitejs/plugin-vue     | 893.4ms  | 466.4ms | 1.9× faster   |
| Vite dev: first load, ssr                       | 1,000  | @vitejs/plugin-vue     | 609.6ms  | 317.7ms | 1.9× faster   |
| Vite dev: component edit, hot-update hooks      | 1,000  | @vitejs/plugin-vue     | 6.3ms    | 24.3ms  | 3.9× slower   |
| Vite dev: component edit served, client + ssr   | 1,000  | @vitejs/plugin-vue     | 4.1ms    | 2.4ms   | 1.7× faster   |
| Vite dev: shared type edit, hot-update hooks    | 1,000  | @vitejs/plugin-vue     | 3.5ms    | 25.5ms  | 7.4× slower   |
| Vite dev: shared type edit served, client + ssr | 1,000  | @vitejs/plugin-vue     | 997.6ms  | 447.2ms | 2.2× faster   |
| Nuxt build                                      | 2,000  | Nuxt default compiler  | 7.80s    | 6.75s   | 1.2× faster   |
| Musea                                           | 240    | —                      | n/a      | 110.9ms | unavailable   |

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/vite-dev-en-light.svg" alt="Time taken, shorter is faster. Every measured step is shown, including the slower ones." width="720">
<img class="benchmark-chart-dark" src="/benchmarks/vite-dev-en-dark.svg" alt="Time taken, shorter is faster. Every measured step is shown, including the slower ones." width="720">
</p>

Each comparison is existing-tool time divided by Vize time. Every measured row is shown, including slower rows. The complete snapshot also includes rejected comparators and Musea stages, which have no equivalent incumbent.

Type-check ratios compare Vize with vue-tsc, the type checker Vue projects run today. vue-tsc drives the JavaScript TypeScript compiler while Vize drives native tsgo, so the ratio covers the whole toolchain rather than the Vue layer alone; the per-engine-class tables in the full snapshot rank same-engine tools against each other to isolate that layer. Each timed invocation passes diagnostic-work validation. Diagnostic coverage differs between tools; these ratios do not prove accuracy parity or a performance improvement over an earlier Vize version. Rejected comparators have no published timing or rank.

[Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

## Type check · 15,000 SFC

The same generated SFCs, strict templates, and planted-error gates apply to every row. Each setting uses its recorded worker policy; widths and --fast are separate rows. CPU includes reaped descendants; RSS is the largest individual process, not total process-tree memory. Each Vize check invocation starts with an empty application cache; OS caches are not flushed. Every row reports the same 0 diagnostics with the same exit status, so the timings compare the same checked work. vue-tsc exhausts Node's default heap on this corpus, so every Node process in the type-check job ran with `NODE_OPTIONS=--max-old-space-size=65536`; native checkers are unaffected.

<p class="benchmark-chart">
<img class="benchmark-chart-light" src="/benchmarks/typecheck-en-light.svg" alt="Type check · 15,000 SFCs" width="720">
<img class="benchmark-chart-dark" src="/benchmarks/typecheck-en-dark.svg" alt="Type check · 15,000 SFCs" width="720">
</p>

| Command / mapper            | Setting                          | Elapsed p50 | CPU p50 | Peak RSS p50 | Diagnostics |
| --------------------------- | -------------------------------- | ----------- | ------- | ------------ | ----------- |
| vue-tsc                     | default                          | 259.76s     | 375.11s | 29349 MiB    | 0           |
| Vize check (1T)             | --servers 1, RAYON_NUM_THREADS=1 | 12.56s      | 87.08s  | 12589 MiB    | 0           |
| Vize check (max)            | auto servers                     | 7.26s       | 83.51s  | 1685 MiB     | 0           |
| tsc 7 + Vize mapper         | default                          | 2.52s       | 44.35s  | 4710 MiB     | 0           |
| tsc 7 + Vue mapper          | default                          | 87.21s      | 215.85s | 9845 MiB     | 0           |
| tsrs + Vize mapper          | default                          | 1.83s       | 15.82s  | 2503 MiB     | 0           |
| tsrs + Vize mapper (--fast) | --fast                           | 1.86s       | 15.96s  | 2523 MiB     | 0           |
| tsrs + Vue mapper           | default                          | 81.01s      | 152.15s | 9417 MiB     | 0           |
| tsrs + Vue mapper (--fast)  | --fast                           | 78.90s      | 155.15s | 9428 MiB     | 0           |

tsc 7: `Version 7.1.1-rc` · tsrs: `Version 7.1.1-rc (tsrs 7.1.0-rc.1, microsoft/TypeScript@752806420946)` · @vue/content-mapper: `4.0.0-alpha.8` · Vize check backend: `Version 7.0.2` · Vue: `3.6.0-beta.10`.

[Exact package versions](https://github.com/ubugeeei-prod/vize/tree/f69a5d5a14e232e424ed53f7dfe470403a3ccbda/tools/benchmarks) · [Full methodology, variants and raw samples](./architecture/performance-blacksmith.md)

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
