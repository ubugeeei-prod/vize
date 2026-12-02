# Build and correctness preflight successor

Source preparation only. The old performance source remains unchanged. This
controller adds no performance authority, measurement request or regression
claim. Local checks are TypeScript and pure synthetic/source checks only.

`build-preflight.mts` CLI defaults to read/hash verification. It accepts only
`--manifest`, `--B`, `--C`, `--driver` and optional `--verify-only`; execution
and measurement flags are refused. A separately reviewed external published
entry pins exact manifest/tool hashes and, after root go, calls
`executeBuildPreflight({manifest,B,C,driver,output,rustc,cargo,cargo_home,packet,side})`.
There is no fabricated approval JSON, root-approved boolean or authority file.

Six independent Ubuntu24.04 jobs use packet D/S/Q × source B/C. Each lane builds
exactly its native and instruction-feature recipes with fixed release options,
independent target directories and `CARGO_BUILD_JOBS=2`. Cargo metadata, effective
features/profile, source/manifest paths and copied ELF64 bytes are authenticated
against the same full manifest. The instruction-feature build is proven by real
Cargo graph/artifact data; the Rust validation header makes no root cfg claim.
The lane budget is2,100,000ms (35min), each subprocess at most900,000ms and the
remaining budget, with shell disabled and SIGKILL. Raw buffers and OS outcomes
are saved before bounded UTF8 conversion (16MiB text/64MiB buffers). No automatic
retry, host reroute, cap increase or failed-target cleanup exists.

The real binary runs only `probe D|S|Q validate`, under a closed native
environment, without instruction/allocator/Valgrind variables. The Rust branch
returns before every performance helper. Each process emits one
`vize.l3-owner-preflight.v1` header with measurement_windows0 and one actual full
response per cell. Full input/options/wire/work hashes, closed source-derived
schemas, positive production-route assertions, owner/cache/provenance and raw
host identity relationships are checked. Typed unavailable internal host counts
remain observational holds. Product-profiler clocks in the separately labelled
route witness are ordinary correctness observations, not benchmark windows.

Every lane retains all binaries and raw compiler/metadata/validation receipts.
Only an exact completed disposable target is deleted after its actual copied
ELF, full Cargo/metadata proof and positive validation receipt are durable. A
failed current target is retained. Once the second recipe is present, its
native/instruction wire/work equality is checked before that target's cleanup.
Source trees, all five lockfiles, pinned tool/assets and retained binaries are
verified before/after. Before each completed-target deletion, the controller
also saves and checks fresh B/C source and full pin inventories; cleanup receipts
bind those files, the actual validation receipt and retained ELF. Regular file
and symlink payloads must reproduce their exact Git blob SHA1 (including the
Git blob header), in addition to retained SHA256, so a stale stat cache cannot
stand in for actual byte equality. The source index records files, symlinks and mode
160000 Gitlinks explicitly. Empty/absent uninitialized Gitlinks retain their
declared commit; initialized Gitlinks require exact HEAD and clean state.

Each lane's result is partial-only (2 builds,24/40/100 rows), never all12 credit.
The read-only `combineBuildPreflight({manifest,lanes:[six absolute output dirs]})`
checks all6 distinct lane bindings, raw source snapshots, actual compiler and
metadata buffers, copied ELF hashes and public-request outputs. Indexed receipts
are consumed in manifest order. Only the join can report12 builds,328 validation
rows,82 full-wire equalities and164 per-source work witnesses. The ten host scope
holds survive. No wall-time samples, allocation observations, Ir dumps,
Valgrind invocation, paired schedule or performance acceptance is produced.
