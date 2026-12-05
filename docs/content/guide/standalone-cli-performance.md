---
title: Standalone CLI performance
---

# Standalone CLI performance

**The Vize 0.846.0 standalone Rust CLI uses 17.5–31.4% less CPU in seven scoped-CSS single-file build cases than 0.845.0.** These measurements directly execute the published Linux GNU `vize` binaries on Blacksmith, with identical compiled output. Peak child RSS decreases by 3.7–12.0% across the build cases.

Each observation starts a new process and writes one compiled SFC to disk. This measures the short standalone `vize build` path with a warm filesystem, one CPU and `--threads 1`. It does not measure an entire Vite/Nuxt application build or an already-running compiler.

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/public-cli-scoped-css-en-mobile.svg"><img src="/benchmarks/public-cli-scoped-css-en.svg" alt="CPU ratios for seven scoped-CSS builds plus lint and format controls. Three independent Blacksmith runs; lint increases slightly. Exact ranges are in the table." style="width:100%;height:auto"></picture>

The markers show three independent runs. Each marker is the median of nine alternating baseline/head pairs for that case. The displayed range spans those three medians; it is not a confidence interval. No observations are pooled across runners.

<!-- benchmark:public-cli:start -->

| Case                       |   CPU change | Wall-time change | Peak child RSS change |
| -------------------------- | -----------: | ---------------: | --------------------: |
| Plain scoped CSS           | −29.5…−25.0% |     −29.7…−24.4% |            −9.8…−9.6% |
| Unicode selector           | −29.3…−27.0% |     −28.6…−26.8% |           −10.7…−9.6% |
| @media                     | −31.4…−27.8% |     −30.6…−24.7% |           −10.8…−9.8% |
| @keyframes                 | −20.2…−17.5% |     −18.9…−12.5% |            −6.0…−4.8% |
| Vendor keyframes           | −20.4…−19.8% |     −20.6…−19.3% |            −6.0…−3.7% |
| Quoted / commented markers | −29.2…−28.1% |     −30.2…−27.8% |          −11.9…−10.6% |
| 128 selectors              | −29.8…−26.8% |     −29.3…−24.4% |           −12.0…−8.5% |
| Lint · control             |   +1.1…+2.5% |       +1.2…+2.8% |            +2.3…+3.4% |
| Format · control           |   −1.3…−0.3% |       −2.1…−0.6% |                  0.0% |

<!-- benchmark:public-cli:end -->

Negative values mean less resource use. The unchanged lint control becomes slightly more expensive in these runs; format changes little. These controls remain in the results. This is evidence for the measured build path, not a toolchain-wide speedup.

## What changed

Scoped CSS no longer initializes Unicode-aware keyframe patterns when its byte-preserving mask is ASCII. It also avoids keyframe work when the source has no relevant markers, and defers animation matching until keyframe names exist. Comments, quoted text, Unicode selectors and vendor-prefixed keywords retain the same output.

The benefit depends on process lifetime. Separate warm in-process microbenchmarks recorded small increases for actual keyframe cases, and a 3,000-SFC in-process comparison did not establish a whole-compiler speedup. See the [optimization and its full tradeoffs](https://github.com/ubugeeei-prod/vize/pull/14505). These standalone results include the initialization work repeated by each new CLI process.

## Conditions and verification

- Three `blacksmith-32vcpu-ubuntu-2404` runs, pinned to CPU 0; Linux x64 GNU shipping executables, without tracing instrumentation.
- Seven single-SFC build shapes and two controls; 486 normal observations, 54 warmups, and 51 same-job observer controls. Every invocation restores the input first.
- CPU is the child's `wait4` user+system time in microseconds. Wall time uses `CLOCK_MONOTONIC_RAW` around fork/exec/wait. RSS is the child's reported peak, not a simultaneous process-tree peak. Hardware performance counters are not used for these claims.
- The observer first distinguishes a real 20 ms CPU workload from 20 ms sleep, measures touched memory, preserves exit/signal status, and refuses to overwrite its raw reports.
- Every compiled JavaScript byte, full ordered lint diagnostic packet and formatted Vue file matches across versions. The public archives, executed ELF images, measurement driver and all raw observation hashes are retained.

For scale, the first run's plain-SFC CPU medians were 2.982 ms and 2.335 ms. Relative changes above use the median of the nine paired ratios, which can differ from the ratio of those two medians. Small standalone commands are not representative of application build duration.

## Evidence and reproduction

[Run 1](https://github.com/ubugeeei-prod/vize/actions/runs/47562219015), [run 2](https://github.com/ubugeeei-prod/vize/actions/runs/47562552261), [run 3](https://github.com/ubugeeei-prod/vize/actions/runs/47562687702) retain the raw observations and the two executed binaries. Artifacts have a 90-day retention period.

The [checked-in measurement record](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-cli-scoped-css-0.846.0.json) includes all 81 case/metric/run ratios, source revisions, ELF hashes and complete artifact SHA-256 hashes. The [immutable measurement driver](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/tools/benchmarks/scripts/public-cli-resource-paired.ts) and [C observer](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/tools/benchmarks/observers/command-rusage.c) describe the original commands and acceptance gates.

To reproduce the original campaign, use the [workflow at that same driver revision](https://github.com/ubugeeei-prod/vize/blob/08c6f418db486c68bd44927aa4983967ec87cf13/.github/workflows/03-xray-runtime-calibration.yml). Its diagnostic branch uses that registered workflow filename; the measurements themselves run untraced public binaries. The source comparison admits only the scoped-CSS implementation and its regression tests as production differences.
