# Quiescent worker search experiment

This is rayon-core 1.13.0 from the crates.io archive, whose SHA-256 is
`22e18b0f0062d30d4230b2e85ff77fdfe4326feb054b9783a3460d8435c8ab91`.
`UPSTREAM-CHECKSUMS.json` retains the original 42-file inventory. The original
MIT and Apache licenses are preserved. Versions and dependency edges are unchanged.

The only production scheduling change is in `src/sleep/mod.rs`: when a relaxed
counter snapshot reports every worker inactive, skip the remaining initial
search rounds and enter the existing sleepy announcement. The worker still
returns to its search loop before attempting sleep. The job-event counter,
latch transitions, sleeping-state mutex, fences, final injected-queue check and
wakeup logic retain their original code. The counter snapshot is a hint; a new
producer can race it, so the existing sleep protocol remains authoritative.
An observed active producer retains the original search budget.

`src/sleep/quiescent_tests.rs` checks hint transitions, late injection, the final
queue guard, wakeup races, and pool progress/shutdown at 1, 2 and 16 workers.
The original library tests remain intact. `Cargo.toml` only disables publication
and gives this excluded fork its own workspace. The benchmark audit authenticates
the original file hashes after inverting these exact changes. Its lock audit
permits only removal of the pinned rayon-core registry source/checksum, rejecting
all package, version, edge and unrelated-source changes.

This experiment is not qualified by source review or unit tests. Adoption needs
exact-source A/B and A/A wall, CPU and memory results, complete compiler products,
freshness controls, and published-product packaging verification. A root Cargo
patch applies to repository builds; downstream crates.io builds do not inherit it.
