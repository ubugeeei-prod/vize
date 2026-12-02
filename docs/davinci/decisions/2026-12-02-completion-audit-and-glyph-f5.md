# Completion audit and Glyph F5 retirement

Audited source: `4a5515f110d01f8a7638e657203c3e0c924112a3` on 2026-12-02.
The scope remains every gate in [completion-gates.md](../completion-gates.md).
This record establishes a starting point and retires one unused formatter
route. It does not establish completion of the formatter or the program.

## Starting evidence

`node tools/commands/davinci/completion-gates.ts --issues --json` reports
**19 of 45 gates passing**, with 26 failing. Measured structural debt is:

| Measurement                            | At audited source |
| -------------------------------------- | ----------------: |
| Legacy edges in level crates           |                 0 |
| Product legacy edges                   |                36 |
| Canon / Glyph / Maestro / Patina edges |   6 / 0 / 19 / 11 |
| Owed input placements                  |                78 |
| Remaining legacy crates                |                10 |
| Codename paths / lines                 |    3,454 / 11,126 |

The issue gates still include compiler/LSP fix-history coverage, the common
query and script paths, JSX equivalence, shared L3 decisions, L4 emission,
product migration, supported input qualification, and TSRX. Closing one
implementation slice does not close those aggregate gates.

### The stability policy is not elapsed stability

The completion tool's `legacy.stability` measurement checks that the policy
contains `minimumStableDays: 30` and `maximumGapDays: 7`. It does not read
passing observations. Actual deletion is separately guarded by
`tests/differential/check-deletion-readiness.mjs` and
`tests/differential/deletion-readiness.mjs`.

At the audited source, `deletion-readiness-adapters.ts` registers only the
formatter adapter. Compiler, linter, typechecker and LSP verifiers are absent.
The `Level deletion readiness` workflow has no recorded runs. Invoking the
checker without a fabricated evidence bundle, with the audited candidate SHA,
fails with nine blockers: four missing product verifiers, missing candidate
T1/T2 evidence, the candidate SHA mismatch, two stability-history requirements,
and missing observations. No successful 30-day zero-fallback history is
established by this audit.

The real condition needs exact-candidate T1 merge-group and on-demand T2
evidence, scheduled T2 observations spanning at least 30 days, no gap over
seven days, unchanged policy/project registry digests, all five native product
verifiers, and verified equivalent native results for every required target,
dialect and pinned project. A configured policy, record-only acceptance file,
or legacy-backed output grants no deletion credit.

The latest inspected full
[Real Project Matrix run 46777307163](https://github.com/ubugeeei-prod/vize/actions/runs/46777307163)
is red at source `ded1aecebc85f42324aa5e742116e8b3bc825bc7`. Three shards fail
their final surface verdict. In shard 4, the failure is typecheck divergence:
two false positives for reka-ui exceed the 0.05 ratio budget after the baseline
loaded the same 729 Vue files. That run is evidence of a remaining failure,
not zero-fallback stability or evidence for a newer source.

## F5 decision and implementation

The maintainer's [F5 decision in #6847](https://github.com/ubugeeei-prod/vize/issues/6847#issuecomment-7007413822)
directs deletion of the alternate `native_doc` template/SFC route rather than
promotion. Its prior measured output agrees with the default on only 19 of
217 formatter fixtures; script/style blocks cause most repository SFCs to be
refused. These are historical measurements at `ce0ade9f87`, not measurements
of the audited source. The decision expressly allows deletion before F4.

The implementation removes the alternate source-to-document consumers and
their Rust tests, capture actions and capture-specific workflow contract test.
It preserves the syntax-independent `Doc`, `Line`, `PrintOptions` and iterative
printer, including their layout laws. It also preserves the independent pinned
Vue 1/Vue 2 reference oracles and their reference fixtures. Formatter
differential packs, fix-history fixtures, options, CLI/API entry points and
instruction ceilings are preserved.

The first retirement candidate `ed529488e2fb690aa406ead639583d0e29b5a1bc`
in [instruction run 46891712192](https://github.com/ubugeeei-prod/vize/actions/runs/46891712192)
passes the absolute ceilings but increases the complex-template routine by
25 instructions against frozen `c773ec34518e1eb325a48efa28cb49c8394ec1e9`
(243,774 to 243,799, identical across three samples). This does not qualify
under the no-regression rule. The default closing-tag helper now borrows its
original source name, preserving the exact existing scalar read and recovery
while removing the temporary name copy. That optimization needs its own paired
qualification. F4 subsequently moves the syntax owner to L1.

F4 remains the route to `products.formatter`: replace the default formatter's
scanner families with one L1 formatter surface per template while preserving
its bytes and reducing or maintaining measured instructions. Adding a complete
retained compiler tree before the existing scanner would duplicate parsing
and does not satisfy that contract.

## Qualification route

The retirement requires Glyph tests, the document layout laws, dependency and
workflow/tooling-plan controls, and exact-head Actions. Existing instruction
and performance workflows remain unchanged. No budget increase, fallback
relabeling, default-route switch or broad issue closure accompanies F5.

Useful exact-source Actions dispatches for subsequent implementation slices:

- `Check`: full qualification at the candidate branch.
- `level-instruction-counts.yml`: unchanged absolute instruction ceilings.
- `pr-performance-observation.yml`: explicit `base_sha` and `head_sha` for
  alternating latency, memory and binary-size observations.
- `03-source-comparison.yml`: explicit `base_sha` and `head_sha`, dispatched
  on a ref pointing to the head commit.
- `03-criterion.yml`: explicit paired sources; `vapor_only` and
  `production_only` select the dedicated native/production workloads.
- `real-project-matrix.yml`: all modes default to `enforce`; a scoped project
  diagnostic does not establish whole-matrix qualification.
- `level-deletion-readiness.yml`: an actual exact-SHA evidence run ID; it
  cannot supply the missing native results or manufacture elapsed time.
