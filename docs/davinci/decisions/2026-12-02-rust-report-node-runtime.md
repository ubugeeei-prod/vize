# Run dependency-free Rust report gates with the pinned Node runtime

Related: [#6830](https://github.com/ubugeeei-prod/vize/issues/6830),
[PR Check redesign](./2026-11-19-6830-pr-check-redesign.md).

The Rust source and product report jobs install Vite+ and restore its bootstrap
cache only to execute a dependency-free TypeScript gate. Replace those two setup
steps with the already-pinned `actions/setup-node` action, reading the same
`package.json` Node version and disabling package-manager cache discovery.
Their sparse checkouts no longer need the unused bootstrap action.

The gate programs, job dependencies, event conditions, permissions, timeout,
feature selection, required status checks and test recipes retain their bytes
and behavior. Tests authenticate the new runtime recipe before restoring only
that prefix to the original complete-recipe witness. The existing sparse-closure
test executes each gate module without dependencies installed.

## Hosted measurement

[Run 46890616412](https://github.com/ubugeeei-prod/vize/actions/runs/46890616412)
compares three fresh `ubuntu-24.04` jobs per runtime. Every job checks out source
`4a5515f110d01f8a7638e657203c3e0c924112a3` and executes actual Node **24.14.0**.
The [measurement driver](https://github.com/ubugeeei-prod/vize/blob/5936499f1a/tools/benchmarks/scripts/rust-report-runtime-qualification.ts)
retains source identity, both gate hashes, elapsed bootstrap time and 42 whole
API/CLI result and refusal packets. The separate comparison job requires all six
packet sets to be byte-identical, including stdout, stderr and exit status.

The clock starts immediately before the original bootstrap-cache/setup pair or
the replacement Node setup, and ends before running the gate packets.

| Runtime setup                  | Three bootstrap samples (ms) | Median (ms) |
| ------------------------------ | ---------------------------- | ----------: |
| Vite+ with its bootstrap cache | 5146.825, 7122.778, 5181.802 |    5181.802 |
| Pinned Node directly           | 4850.274, 4254.657, 4294.720 |    4294.720 |

The measured median falls by **887 ms (17.1%)**. Every replacement sample is
below every original sample in this bounded run. These are bootstrap timings;
they do not establish whole-Check latency or the roadmap's p50/p90 target.
The report jobs and serial aggregation boundaries remain, so redesign step 3
and #6830 remain open.

[Retained sample and artifact receipt](./evidence/2026-12-02-rust-report-node-runtime.json)
records all six unrounded samples, packet and observation hashes, and the
artifact identities. The driver is measurement-only and is not merged into the
normal CI graph.
The two gate hashes are registered as record-only measurement provenance; they
do not freeze the live gate sources for future maintenance.

## Validation

The two generated workflows match their Pkl sources; the complete repository
generator checks 1020 outputs and five ush programs using the pinned ush 0.19.0.
All 95 focused workflow, report, sparse-closure, selector, runner, merge-queue
and feature-pool custody tests pass locally. The original gate packet and subprocess tests also pass.
The full local tools typecheck cannot resolve dependencies absent from the
inherited installation; fresh exact-head Actions remains required.
