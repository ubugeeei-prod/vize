# Verify native region chains without repeated ancestor walks

The L3 verifier checked each region for a parent cycle by walking its entire
ancestor chain. A valid chain of `n` nested native regions therefore required
`n * (n - 1) / 2` parent links even though lowering mints each parent before
its children.

The existing region-density scan now also checks that every parent id is
strictly less than its child's id. If both properties hold, integer ordering
proves that every parent chain terminates. Per-region cycle checks can return
immediately. The proof uses no new allocation and no extra traversal.

A sparse, duplicated, reordered or non-decreasing table keeps the original
bounded parent walk. Missing parents, invalid owners, span escapes, effects,
edges and operands still go through their existing checks. This does not
change the L3 format, output code or diagnostic ordering.

## Semantic checks

The differential enumerates all `6^4` parent assignments for four id layouts:
dense, sparse, reordered and duplicated. Each parent can be absent, any real
id or an unresolved id. It compares five start ids per graph with an
independent first-row lookup and bounded ancestor walk: 25,920 comparisons,
including self-cycles and paths into detached cycles. A separate 65,536-region
chain exercises the common acyclic path.

## Performance measurement

Base: `1bd426dbe71df9df53a268ed7b497c1ac6bef799`. Both binaries use the same
new example, Rust 1.100.0 and the optimized `ci-opt` profile on macOS arm64.
The base uses the original verifier. Only the candidate verifier differs.
Eleven fresh process pairs alternate base/head order for each workload.
The timed window includes verification and result destruction, excluding graph
construction. The shared host had other active workloads; these wall times
are observations, not reference-runner budgets or whole-product speed claims.

The [raw samples](../evidence/2026-12-02-l3-region-validation.json) retain every
process result. The median deep-chain observations were 2.25 ms versus 7.20 µs
at 1,024 regions and 73.86 ms versus 30.11 µs at 4,096. Wide and small controls
also remain in the report. Every measured verification window on both sides
has zero allocation calls and zero additional live peak bytes. This does not
measure process RSS.

An initial candidate used a separate parent-order scan and regressed the wide
control. The final implementation folds the proof into the density scan.
No instruction, allocation, wall-time or resource budget is loosened.

To reproduce, build base and candidate separately with the same example:

```sh
cargo build --locked --profile ci-opt -p vize_l3 --example verify_regions
target/ci-opt/examples/verify_regions deep 4096 30
target/ci-opt/examples/verify_regions wide 4096 1000
target/ci-opt/examples/verify_regions wide 16 100000
```

The example accepts `deep` or `wide`, the region count and the iteration count.
The native L3 migration and full compiler performance acceptance remain under
[#6839](https://github.com/ubugeeei-prod/vize/issues/6839).
