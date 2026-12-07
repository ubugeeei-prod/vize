# Performance delivery checkpoint — 2026-12-07

Stopped at the user's machine-change request. Do not resume profiling, merging or publishing until asked to continue. No local automatic dispatcher remains. All source and diagnostic branches listed below are pushed; the owned worktrees are clean. The user's shared `perf` checkout was not changed.

## Delivered

- [PR #14543](https://github.com/ubugeeei-prod/vize/pull/14543): physical-directory listing cost hint, released as 0.855.0. Every physical layout, including unchanged 124 KiB cases, remains documented. [Published evidence](https://vizejs.dev/architecture/linux-directory-layouts/).
- [PR #14545](https://github.com/ubugeeei-prod/vize/pull/14545): cyclic dependency caches now release with their snapshot. Source `92da5c1d80e89db62306f1a28fd1da2fec650d6e`; its entire tree equals measured/reviewed head `03b2e11bd547b14c7a75c51ad3cdf0cbb2c3af65`.
- [0.856.0](https://github.com/ubugeeei-prod/vize/releases/tag/v0.856.0): official run [47688098694](https://github.com/ubugeeei-prod/vize/actions/runs/47688098694), 58 successful jobs. Candidate/tag `66f554279958c5482ca338a63a434ddeb842a2be`; independently verified 51 version-only metadata files / 125 changed lines, with the qualified source as sole parent. All 158 release assets, 27 public crates and four primary npm packages verified.
- Exact-source [qualification](https://github.com/ubugeeei-prod/vize/actions/runs/47686000942): 101 success / three intended skips. [Fresh public consumers](https://github.com/ubugeeei-prod/vize/actions/runs/47692212370): 19 success / one intended skip. [JSR](https://github.com/ubugeeei-prod/vize/actions/runs/47692845615): 24 success.
- [Beta mapper consumers](https://github.com/ubugeeei-prod/vize/actions/runs/47692624349): 15 clean/broken/repaired packets. [RC mapper consumers](https://github.com/ubugeeei-prod/vize/actions/runs/47692627083): nine packets. Every raw diagnostic packet matches public 0.855.0; lock integrity and error positions were independently checked.
- [Published 0.855 → 0.856 CLI pair](https://github.com/ubugeeei-prod/vize/actions/runs/47693107222): two independent Blacksmith jobs, 960 normal observations / 96 explicit warmups, all 12 full lint/build products identical. No speedup is claimed for the memory fix.
- [PR #14546](https://github.com/ubugeeei-prod/vize/pull/14546): README and English/Japanese guides promote the exact beta/RC public-package results. Merge `837e69ba9070a54eeb95477bd323ba31cb27131b`; [build](https://github.com/ubugeeei-prod/vize/actions/runs/47686709150) and [deployment](https://github.com/ubugeeei-prod/vize/actions/runs/47687806723) succeeded. Both public locales, exact anchors and mobile/desktop tables were verified in a real browser.

A separate lane has since published 0.857.0. Current main was freshly fetched as `f1e985c9f0ab9d7afee6bd9b077423ee3a46b959` (Vite owner-src fix #14548). Do not describe 0.856.0 as the latest release or attribute that separate lane here.

## Unadopted directory prototype

Source branch: `perf/linux-directory-owned-names-control-20261207`.
Final candidate: `1bdae18d5bf1a90e1c8e1395743765e11e45eb12`.
Baseline: `03b2e11bd547b14c7a75c51ad3cdf0cbb2c3af65`.
No prototype PR was created by this lane and this candidate is not an ancestor of current main. Do not merge or release it based only on a green benchmark job.

The candidate stages `readdir` names, reserves the bounded hash set once, preserves `OsString` keys, handles DT_UNKNOWN with fstatat without following links, counts all non-dot entries toward the cap, and falls back on errors. The earlier shared-Arc pool variant remains unadopted.

Important finding: the original FFI prototype formed a reference to the declared 256-byte d_name array. A real dirent may be shorter. All measurements of the old `c40a42f…`, `8d9342ff…` and `41398fd5…` prototypes are historical and **inadmissible for adoption** after this finding. The fixed source uses raw field projection and a minimal short-allocation regression. Earlier sanitizer success does not waive this finding. No directory FFI prototype entered the delivered releases.

- [Miri 47689675945](https://github.com/ubugeeei-prod/vize/actions/runs/47689675945), driver `1b63f4647a`: actual source helper and pinned libc types, one short-record test, default and tree-borrows settings. Both old-reference negative controls detect Undefined Behavior; both corrected-source cases pass. Source bytes and all raw logs independently verified; see `dirent-miri-audit.json`. This is an isolated interpreter check, not whole-workspace Miri.
- [Corrected-source sanitizer 47689876252](https://github.com/ubugeeei-prod/vize/actions/runs/47689876252), driver `b742e620b82797a0fbc15038cb19052df3fbe2c5`: succeeded. Raw artifact still needs independent archival/audit on the next machine.
- [Corrected-source GNU release comparison 47689792034](https://github.com/ubugeeei-prod/vize/actions/runs/47689792034), driver `2c95e3f3f399c687ba97967c308b335907103489`: both jobs succeeded. Uses Cargo release / fat LTO / one codegen unit, exact GNU CLI Zig/glibc-floor recipe, separate targets, identical inputs, CPU 0 / Rayon 1, 160 function cohorts, full world/props packets, 19 full lint/build products, and help/version startup controls. Raw artifacts and statistics **still need independent audit and an adoption decision**. Each job has 4,800 function samples, 760 normal product samples, 80 normal startup samples and 84 warmups.
- Host-linker release run 47688292558 and pre-correction GNU run 47688605711 were cancelled after finding the invalid borrow. Retain that history; do not substitute their timings for the corrected source.
- PMU calibration returned implausible results, so hardware counters are unqualified. Earlier Callgrind observations are instruction/branch models, not physical hardware counters or normal timing samples. New corrected source has no independently admitted instruction-model campaign yet.

## Resume on another machine

Fetch this handoff branch and the candidate/diagnostic branches. Use isolated worktrees, preserve dirty or active checkouts, and re-query main/PR/release state. Merge commits only; keep squash and merge queue disabled, preserving required checks. New PR titles/bodies must be conventional and must not say the assistant name. Prefer Actions for Rust/build validation; no local Cargo run was used here.

From the repository root, archive and independently audit the corrected GNU pair:

```sh
H=tools/benchmarks/handoffs/2026-12-07
mkdir -p evidence/directory-gnu
python3 "$H/archive-run-evidence.py" 47689792034 directory-pair evidence/directory-gnu > evidence/directory-gnu/download.log
for archive in evidence/directory-gnu/*.zip; do
  python3 "$H/audit-native-gnu-pair.py" "$archive" > "$archive.audit.log"
done
```

The archive helper verifies GitHub artifact digest/size, ZIP CRC and every member hash. The native auditor is pinned to the final corrected source and checks every raw function packet, diagnostic, emitted JS byte, clock/CPU/RSS control and startup packet. It writes a separate audit receipt beside each ZIP. Keep per-job results, all regressions and warmups; do not pool machines or transfer ci-opt / host-linker results to the official GNU recipe.

Next, archive/audit sanitizer run 47689876252, inspect every whole-CLI control and decide whether the added FFI complexity is justified. If continuing, update the baseline against current main before opening a PR; current main has advanced. If adopted, follow exact-head CI, review, ordinary merge, immutable full qualification, release and fresh public acceptance. Do not dismiss review threads or bypass checks.

Local historical receipts were under `/tmp/vize-perf-20261207-type-world-cycle`, `/tmp/vize-perf-20261207-shared-directory-names` and `/tmp/vize-perf-20261207-medium-directory`; they are not required to recover the evidence because all Actions runs and source branches are remote. This directory includes portable archival/audit scripts and terminal state snapshots. Some historic `directory-staging.json` fields describe superseded hypotheses; the safety correction and this checkpoint take precedence.
