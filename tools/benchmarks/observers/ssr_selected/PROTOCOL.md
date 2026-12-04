# Authored selected SSR reproduction

This dispatch-only scratch driver observes the unchanged production source at
`437353f1b4f454ec78d83c460d8979adddede600`. Its ten declared extra paths contain
only the observer, original cases/reference data and this driver. It does not
change a compiler route, output golden, historical status or performance gate.
No product PR is created by this reproduction.

The existing registered `shipped-profile-measure.yml` path is replaced only on
the source-validation branch. The job runs on Ubuntu 24.04 with Rust 1.100.0,
Cargo's original `ci` profile and one fresh source-owned target. No cache,
latency sample, instruction window or memory counter is introduced. Source
files, Git blobs, original three SSR select history snapshots and the complete
tracked-file manifest are checked before and in `finally`; failures retain raw
evidence and fail closed.

The driver builds the public `on_both_lanes` observer with the existing
`legacy-differential` feature. Actual Cargo JSON must select exactly its fresh
ELF, matching package/manifest/target/features/profile. It also builds and runs
the unchanged `full_current_compile_results` test, preserving all 1,810 existing
cases, including the three original SSR select history cases. Both selected
native executables are retained with hashes and their original Cargo receipts.
The original Cargo JSON executable paths are executed; both original paths and
immutable evidence copies are authenticated before each native execution and in
`finally`, preserving original argv[0] and loader-relative-path semantics.

The public two-lane observer runs twice on the same 14 authored inputs. Each
whole packet contains source, options, the actual recorded production lane verdicts, and complete
`code`, `preamble`, nullable `map` and ordered diagnostics from each lane. Each complete case is emitted immediately as JSONL, so a later failure keeps
earlier completed rows. Both complete stdout observations must match. A legacy production verdict is retained
as such; it is not credited as an L4 execution. Observing the existing defect is
not a successful semantic-regression test or native acceptance.

The pinned Vue 3.5.35 and 3.6.0-rc.17 references preserve every own public
compiler Result field, including the AST. Their tagged encoding preserves
undefined, symbols and aliases, ordered Sets/Maps and own property descriptors;
it rejects unsupported functions/accessors rather than dropping them. Both
fresh reference compiles were exactly equal. The portable reference producer
and compressed complete packets are source-bound here; CI expands the packets
into its artifact. These are reference captures, not Vize execution evidence.

Every command has a durable start before spawn, complete stdout/stderr and a
real exit. A 30-minute shared allowance reserves two minutes for final custody;
the workflow leaves additional time for setup and always-upload. An incomplete
build or process receives no complete-observation credit. There is one approved
first dispatch, with no automatic retry or fallback recipe. The scratch
workflow and observer are removed before any later product PR.
