---
title: Physical layouts of Linux directories
---

# Physical layouts of Linux directories

The same 4,000-padding-file corpus occupied 124, 128 or 132 KiB of directory metadata across Blacksmith jobs. The record retains every eligible and unchanged layout.

Compare merged source [`b08b19cd`](https://github.com/ubugeeei-prod/vize/commit/b08b19cd69e641605cdd50fd4c781eb31b5b7bdf) with baseline [`1c58dd0f`](https://github.com/ubugeeei-prod/vize/commit/1c58dd0f0286738f45187a2b564ccdb78dda3044). Linux defers listing until probe 65 when metadata size is at least 128 KiB. The 128 KiB layout improves the eight-import world by about 95%; 124 KiB layouts remain nearly unchanged. Size never proves that a file exists.

| Padding files | Job | Metadata KiB | World CPU µs: base → head | CPU change |
| ------------- | --: | -----------: | ------------------------: | ---------: |
| 16            |   1 |            4 |             38.60 → 38.49 |      −0.3% |
| 16            |   2 |            4 |             38.77 → 38.65 |      −0.3% |
| 256           |   1 |           12 |             80.88 → 80.71 |      −0.8% |
| 256           |   2 |           12 |             80.06 → 80.22 |      +0.4% |
| 2,000 / 128 B |   1 |          404 |             35.64 → 35.54 |      −0.8% |
| 2,000 / 128 B |   2 |          392 |             35.02 → 34.95 |      −0.1% |
| 4,000         |   1 |          124 |           776.83 → 774.03 |      −0.5% |
| 4,000         |   2 |          124 |           753.30 → 755.69 |      −0.5% |
| 4,096         |   1 |          124 |           796.56 → 786.77 |      −1.2% |
| 4,096         |   2 |          128 |            763.58 → 36.10 |     −95.3% |
| 10,000        |   1 |          268 |             36.77 → 36.80 |      +0.1% |
| 10,000        |   2 |          288 |             36.34 → 36.17 |      −0.4% |

Padding excludes eight type modules and two SFCs. Only the 2,000-padding case uses 128-byte names. Absolute medians and median paired changes are computed separately.

### Every campaign before and after adoption

| Campaign                                                                              | Job | Padding | Metadata KiB | World CPU change |
| ------------------------------------------------------------------------------------- | --: | ------: | -----------: | ---------------: |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   1 |   4,000 |          132 |           −95.0% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   1 |   4,096 |          132 |           −95.2% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   2 |   4,000 |          128 |            −0.8% |
| [strict-prototype](https://github.com/ubugeeei-prod/vize/actions/runs/47672150721)    |   2 |   4,096 |          128 |            −1.3% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   1 |   4,000 |          132 |           −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   1 |   4,096 |          132 |           −95.2% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   2 |   4,000 |          128 |           −95.1% |
| [inclusive-candidate](https://github.com/ubugeeei-prod/vize/actions/runs/47674279911) |   2 |   4,096 |          128 |           −95.1% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   1 |   4,000 |          124 |            −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   1 |   4,096 |          124 |            −1.2% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   2 |   4,000 |          124 |            −0.5% |
| [merged-source](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629)       |   2 |   4,096 |          128 |           −95.3% |

The strict prototype used a greater-than comparison and missed the exact 128 KiB boundary. The inclusive candidate fixes that boundary. Its 4,000-padding held-snapshot control at 65 probes costs +6.9%…+9.5% more CPU. Merged-source 124 KiB layouts do not enter that grace period. All 120 cohorts and every pair remain in the JSON record.

### Every normal CLI control

| Case                           |   CPU change |  Wall change | Peak child RSS change |
| ------------------------------ | -----------: | -----------: | --------------------: |
| eight-type-imports-10000       |  −4.5%…−3.7% |  −4.6%…−3.8% |                 +0.5% |
| eight-type-imports-16          |  −0.6%…+0.6% |  −0.5%…+0.4% |                 −0.5% |
| eight-type-imports-2000        |  +0.8%…+3.4% |  +0.9%…+3.5% |                  0.0% |
| eight-type-imports-256         |  −2.2%…+1.3% |  −2.3%…+1.2% |            0.0%…+0.5% |
| eight-type-imports-4000        |  +0.2%…+1.7% |  +0.2%…+1.8% |            −0.9%…0.0% |
| eight-type-imports-4096        | −18.9%…−1.7% | −18.7%…−1.7% |           −0.9%…−0.5% |
| flat-1000                      |  −0.5%…−0.2% |  −0.5%…−0.2% |                 +0.4% |
| flat-10000                     |   −1.7%…0.0% |   −1.7%…0.0% |            −0.3%…0.0% |
| single-large-directory         |  −1.7%…+1.1% |  −1.7%…+1.1% |           −0.9%…+0.5% |
| eight-type-imports-build-10000 |  −8.8%…+0.3% |  −8.9%…+0.3% |            −0.6%…0.0% |
| eight-type-imports-build-16    |  −0.8%…+2.8% |  −0.9%…+3.0% |           −1.2%…−0.6% |
| eight-type-imports-build-2000  |  −0.4%…+0.4% |  −0.4%…+0.3% |            0.0%…+0.6% |
| eight-type-imports-build-256   |  −3.7%…+0.9% |  −3.6%…+0.9% |            −1.3%…0.0% |
| eight-type-imports-build-4000  |  −0.6%…+2.8% |  −0.6%…+3.2% |            −0.6%…0.0% |
| eight-type-imports-build-4096  |  −0.2%…+5.1% |  −0.2%…+5.1% |                 +0.6% |

The merged-source jobs retain 360 normal observations and 60 explicit warmups. All diagnostics match in nine lint cases. Six build cases prove all eight runtime props and identical emitted JavaScript bytes. Raw build stderr is retained; its comparison removes only ANSI color and the known final success-summary elapsed scalar.

### Separate libc and instruction-model observations

| Padding | Callgrind guest instructions: base → candidate |
| ------- | ---------------------------------------------: |
| 256     |                        38,669,393 → 38,680,930 |
| 4,000   |                       227,996,529 → 24,844,934 |
| 4,096   |                       231,766,852 → 24,817,082 |

A separate fifty-world observation reduces getdents64 from 250 calls to zero in the 4,000/4,096-padding layouts. Callgrind models the whole command, including Rust, libc and startup. It observes the reviewed candidate, whose Rust sources and dependencies match the merge. PMU calibration returns 37 instructions and zero cycles for both known busy and sleep controls, so it does not qualify. Models and traced time do not enter normal timings or physical-hardware speed claims.

Normal observations use Linux x64, Rust 1.100.0, ci-opt, CPU 0, Rayon 1, identical locked inputs, separate Cargo targets and disabled profiling features. Functions use thread CPU; CLI uses calibrated wait4 user+system CPU and peak child RSS. The filesystem is warm and each CLI observation starts a fresh process. Jobs are not pooled; ranges are not confidence intervals. These observations do not establish whole-application, LSP or mapper-throughput gains.

[Merged-source run and raw observations](https://github.com/ubugeeei-prod/vize/actions/runs/47676308629) · [Separate trace and models](https://github.com/ubugeeei-prod/vize/actions/runs/47674357924) · [All campaigns and paired results](https://github.com/ubugeeei-prod/vize/blob/main/.x/benchmarks/results/linux-directory-layouts.json)
