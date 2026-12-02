# Compose Rust and source acceptance in the final Check report

Related: [#6830](https://github.com/ubugeeei-prod/vize/issues/6830),
[PR Check redesign](./2026-11-19-6830-pr-check-redesign.md),
[dependency-free report runtime](./2026-12-02-rust-report-node-runtime.md).

Rust source and product acceptance previously required two report jobs, then
the PR source report, then the required `test-report`. Keep their existing
authorities and execute them in `test-report`, removing the three inner report
jobs and two serial runner pickups. Producer recipes, affected-tooling acceptance,
required contexts, outer dependencies, permissions, cancellation condition and
the advisory test-result reporter retain their complete contracts.

The reusable workflows forward fixed result fields instead of moving or copying
their producer jobs. Rust source publishes three fields, Rust products four;
the PR source workflow forwards exactly nineteen fields. Results come from
[GitHub's `jobs` context](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#jobs-context),
which supplies the aggregate job result. A successful last matrix cell is never
accepted as the result of the whole matrix.

`composed-check-packet.ts` requires every own field, literal Boolean string and
closed result value; missing, malformed and unexpected fields are refused.
`composed-check-report.ts` invokes the unchanged `requireRustTier` twice,
`canonicalSourceReport`, and `aggregateCheckReportResults`. All four must pass.
Exceptions retain the original cause and gain scope; an unavailable packet also
retains the outer failure or cancellation. No absent packet gets a success default.

## Real result transport and docs-only acceptance

[Experiment 46894068518](https://github.com/ubugeeei-prod/vize/actions/runs/46894068518)
crosses two reusable-workflow boundaries. A two-cell matrix with one failed cell
and a later successful cell reports `failure`, while its last-cell output says
`success`. Fail-fast genuinely cancels its peer. All-skipped and skipped-call
controls remain refused, and twenty-six missing or corrupt output mutations fail.
Its observe job passes; the whole experiment is deliberately red because its
failure and cancellation controls are real.

A legitimate docs-only PR still runs the required Relief compiler baseline.
[Actual Check 46887775172](https://github.com/ubugeeei-prod/vize/actions/runs/46887775172)
ran successful Clippy, source contracts and Compiler tests while the PR-only
differential and unselected feature lane skipped. Its four complete gate-input
packets and messages are frozen in the test fixture, and the new composer replays
them exactly. A healthy source plan with all mandatory Rust leaves skipped fails
both old authorities and the composer; disabled Rust is never normalized to success.

[Hosted proof 46904451714](https://github.com/ubugeeei-prod/vize/actions/runs/46904451714)
replays that actual docs packet and the current mandatory planner floor with a
bounded Cargo inventory fixture on Node 24.14.0. Both tests pass without skips. It also calls the actual candidate Rust
workflows with disabled Rust and checks literal skipped results and `false`
outputs; a typed Boolean control checks `true`. This verifies GitHub's real
serialization before the strict packet parser consumes it.

## Same-source report critical path

[Run 46901692175](https://github.com/ubugeeei-prod/vize/actions/runs/46901692175)
passes all nineteen jobs. Three paired graphs use implementation source
`c3eceb4341c5d9984ddf3afbd7ee801978537033`, the same five provider hashes and
Node 24.14.0 on fresh `ubuntu-24.04` runners. Each pair begins after one shared
**mock producer completion**, then executes the actual gate entrypoints. All
three composed CLI packets exactly equal their four original gate packets.

| Pair | Original report chain | Composed report | Saved |
| ---- | --------------------: | --------------: | ----: |
| 1    |                  66 s |            18 s |  48 s |
| 2    |                  66 s |            25 s |  41 s |
| 3    |                  59 s |            18 s |  41 s |

Median report-path wall time is **66 s → 18 s**. These measurements include
runner pickup after the common mock producer; they establish component savings,
not whole-Check p50/p90 or product runtime performance. The full gate remains
unmet. The affected-tooling report, reusable producer boundaries, prebuilt
artifacts and self-planning work retain their separate scope.

[Timestamp and artifact receipt](./evidence/2026-12-02-composed-report-chain.json)
retains all sample job identities/times and provider hashes.
[Transport observations](./evidence/2026-12-02-composed-report-output.observation.json)
retain the actual nested matrix, skipped-call and typed Boolean results. Source
hashes are record-only measurement provenance; the programs remain maintainable.

## Validation

The unchanged producer jobs and workflow inputs retain frozen complete-body
hashes, as does the outer report after authenticating only its new gate command
and sparse runtime closure. Historical report recipes remain immutable fixtures;
current acceptance tests check the real result expressions and composer.
The policy comparison covers 768 original-chain cases, plus missing fields,
disabled Rust, cancelled plans, all-skipped children, genuine docs-only inputs,
failure attribution and actual CLI exits. Exact-head Actions and a fresh protected
merge candidate remain required for delivery.
