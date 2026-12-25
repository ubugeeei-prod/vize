# XRay runtime calibration

Run the `Calibrate Rust function tracing` Actions workflow on Blacksmith before
using XRay for a product call census. It also runs for pull requests changing its
controls. Dispatch with `gh workflow run 03-xray-runtime-calibration.yml --ref main`.

The Rust 1.100 control has two named functions called exactly 10,000 times each.
Three balanced rounds execute a normal binary, an instrumented binary with
patching disabled, and the same instrumented binary with patching enabled.
Every output must match the independently calculated checksum. Every enabled
trace must decode successfully and contain exactly 10,000 entries and 10,000
exits for each named function. Inactive controls must have no canary records.
LLVM 18 rejects a header-only basic trace during byte-order detection; only the
inactive control may instead validate the exact 32-byte little-endian v3 header.
Nonempty traces and every enabled run still require the actual LLVM decoder.

The artifact retains both binaries, their hashes, the source and driver hashes,
Rust/LLVM/runtime package identities, CPU/kernel facts, the instrumentation map,
raw and decoded traces, process wall/CPU time, per-child peak RSS, page faults and context switches.
The build uses `-Zinstrument-xray=always` with a separate Clang 18 runtime.
`RUSTC_BOOTSTRAP` applies only to this diagnostic build.

This qualifies known call counts, not product coverage or a speedup. Rust's
prebuilt standard library and libc are outside the instrumentation. The observed
Blacksmith runtime could not determine TSC frequency; a trace frequency field
therefore does not qualify function latency or physical hardware counters.
Process timings include startup and the binaries have different link layouts;
they are retained calibration observations, not a product performance ranking.
