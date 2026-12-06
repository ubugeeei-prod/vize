---
title: Published CLI type-import performance
---

# Published CLI type-import performance

**Published 0.854.0 uses 21.5–22.6% less CPU than 0.853.0 to lint one SFC with eight type imports among 10,000 padding siblings.** Two independent Blacksmith jobs directly execute the shipping binaries.

Each observation starts a fresh standalone Rust CLI process on a warm filesystem, pinned to CPU 0 with one Rayon worker; build also uses `--threads 1`. The scope excludes npm-launcher startup, full application builds, LSP and checker/mapper throughput.

## All cases and controls

Small directories and build change little, with increases retained. Inline lint CPU changes +1.3%…+3.9%. All twelve cases and 960 normal observations remain; 96 warmup observations are explicitly excluded. Table ranges span the two job median paired ratios, without cross-host pooling or confidence intervals.

| Case                                   | CPU ms: job 1 |         Job 2 |    CPU change |   Wall change | Peak child RSS change |
| -------------------------------------- | ------------: | ------------: | ------------: | ------------: | --------------------: |
| lint · 8 type imports · 16             | 2.526 → 2.530 | 2.733 → 2.723 |   −1.9%…−1.4% |   −1.9%…−1.4% |            −1.1%…0.0% |
| lint · 8 type imports · 256            | 2.716 → 2.671 | 2.853 → 2.865 |   −0.8%…+0.7% |   −1.2%…+0.7% |            −0.5%…0.0% |
| lint · 8 type imports · 2,000 / 128 B  | 3.311 → 2.638 | 3.524 → 2.753 | −23.2%…−20.2% | −22.9%…−19.8% |           −2.2%…−2.1% |
| lint · 8 type imports · 4,096          | 3.332 → 3.308 | 3.464 → 3.535 |   +0.2%…+1.3% |   +0.4%…+2.1% |            −0.5%…0.0% |
| lint · 8 type imports · 10,000         | 3.333 → 2.635 | 3.641 → 2.793 | −22.6%…−21.5% | −22.0%…−21.2% |           −2.7%…−2.6% |
| lint · inline control · 10,000         | 2.413 → 2.455 | 2.598 → 2.639 |   +1.3%…+3.9% |   +1.4%…+3.8% |           −1.1%…−0.5% |
| build · 8 type imports · 16            | 1.875 → 1.873 | 2.006 → 1.975 |   −1.9%…−0.9% |   −2.2%…−1.1% |           −1.4%…−0.7% |
| build · 8 type imports · 256           | 1.871 → 1.852 | 2.015 → 2.014 |   −0.5%…+0.6% |   −0.1%…+0.5% |           −1.4%…−0.7% |
| build · 8 type imports · 2,000 / 128 B | 1.914 → 1.867 | 1.982 → 2.010 |   −1.5%…+0.2% |   −1.4%…+0.2% |            −1.4%…0.0% |
| build · 8 type imports · 4,096         | 1.872 → 1.897 | 1.960 → 1.964 |   +1.6%…+1.9% |         +1.6% |                  0.0% |
| build · 8 type imports · 10,000        | 1.890 → 1.887 | 1.980 → 1.976 |   −0.6%…+0.9% |   −0.4%…+0.4% |                  0.0% |
| build · inline control · 10,000        | 1.728 → 1.760 | 1.813 → 1.811 |   +0.4%…+1.6% |   +0.4%…+1.8% |            −1.5%…0.0% |

Padding counts exclude ten fixture files: eight type modules and two SFCs. Only the 2,000-padding case uses 128-byte padding names; others use 11 bytes. Absolute values are medians of twenty observations; changes are medians of twenty paired ratios, which may differ from ratios of absolute medians.

| Case                                   | Job | Wall ms: base → head | Peak child RSS MiB: base → head |
| -------------------------------------- | --: | -------------------: | ------------------------------: |
| lint · 8 type imports · 16             |   1 |        2.571 → 2.574 |                 23.000 → 22.750 |
| lint · 8 type imports · 16             |   2 |        2.783 → 2.773 |                 23.000 → 23.000 |
| lint · 8 type imports · 256            |   1 |        2.767 → 2.718 |                 23.000 → 23.000 |
| lint · 8 type imports · 256            |   2 |        2.906 → 2.921 |                 22.875 → 23.000 |
| lint · 8 type imports · 2,000 / 128 B  |   1 |        3.360 → 2.686 |                 23.500 → 23.000 |
| lint · 8 type imports · 2,000 / 128 B  |   2 |        3.579 → 2.805 |                 23.500 → 23.000 |
| lint · 8 type imports · 4,096          |   1 |        3.382 → 3.354 |                 23.375 → 23.500 |
| lint · 8 type imports · 4,096          |   2 |        3.512 → 3.587 |                 23.500 → 23.500 |
| lint · 8 type imports · 10,000         |   1 |        3.381 → 2.684 |                 23.500 → 23.000 |
| lint · 8 type imports · 10,000         |   2 |        3.693 → 2.853 |                 23.250 → 23.000 |
| lint · inline control · 10,000         |   1 |        2.463 → 2.501 |                 22.750 → 22.750 |
| lint · inline control · 10,000         |   2 |        2.653 → 2.694 |                 22.750 → 22.625 |
| build · 8 type imports · 16            |   1 |        1.923 → 1.921 |                 17.750 → 17.500 |
| build · 8 type imports · 16            |   2 |        2.060 → 2.022 |                 17.750 → 17.500 |
| build · 8 type imports · 256           |   1 |        1.916 → 1.896 |                 17.625 → 17.500 |
| build · 8 type imports · 256           |   2 |        2.064 → 2.064 |                 17.750 → 17.500 |
| build · 8 type imports · 2,000 / 128 B |   1 |        1.964 → 1.917 |                 17.625 → 17.500 |
| build · 8 type imports · 2,000 / 128 B |   2 |        2.037 → 2.065 |                 17.625 → 17.500 |
| build · 8 type imports · 4,096         |   1 |        1.923 → 1.944 |                 17.625 → 17.500 |
| build · 8 type imports · 4,096         |   2 |        2.009 → 2.012 |                 17.750 → 17.500 |
| build · 8 type imports · 10,000        |   1 |        1.937 → 1.934 |                 17.750 → 17.500 |
| build · 8 type imports · 10,000        |   2 |        2.026 → 2.021 |                 17.500 → 17.500 |
| build · inline control · 10,000        |   1 |        1.776 → 1.809 |                 17.000 → 17.000 |
| build · inline control · 10,000        |   2 |        1.862 → 1.860 |                 17.000 → 16.750 |

## Product and measurement verification

Build proves that all eight runtime props are emitted and compares every generated JavaScript byte across versions and trials. Lint matches all stdout/stderr and checks the planted undefined-reference diagnostic. Raw build logs are also retained; diagnostic comparison removes only ANSI color and the known final success-summary elapsed scalar. Generated JavaScript is compared without normalization.

CPU is calibrated C-observer `wait4` user+system time; wall time uses `CLOCK_MONOTONIC_RAW` around fork/exec/wait. RSS is the child's peak. Busy, sleep and touched-memory controls run first, with exit and signal checks. Each cohort contains twenty alternating pairs after two warmup pairs. Hardware counters and traced time do not contribute to this comparison.

Both public archive digests and executed ELF hashes are recorded; ELF identity is checked before every invocation. Both candidate commits are audited as version-only changes. Their Rust source delta contains only the directory-probe implementation and its regression test; dependency locks and release workflows match. Normal version metadata and shipping-build differences remain part of this released-binary comparison.

[Blacksmith run and raw observations](https://github.com/ubugeeei-prod/vize/actions/runs/47669686589) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/public-directory-cli.json) · [Immutable driver](https://github.com/ubugeeei-prod/vize/blob/08cbd8c5f65ed70cdef18774473451fe746ec43d/tools/ci/workflows/03-xray-runtime-calibration/scripts/public-directory-pair.py) · [Full-function, syscall and dense-probe controls](../architecture/performance.md#type-imports-in-large-linux-directories).

Raw artifacts retain 90 days. The twelve-case preliminary validation qualifies inputs and products only and contributes no performance samples.
