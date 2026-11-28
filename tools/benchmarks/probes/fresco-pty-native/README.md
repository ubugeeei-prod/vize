# Fresco native PTY supplemental qualification

This private diagnostic measures the real public `vize_fresco` terminal API in
fresh Linux x86_64 processes attached to a native 80 by 24 PTY. It supplements
the unchanged four-marker instruction client and shipped-profile 110-row gate.
It neither replaces their evidence nor qualifies unrelated CLI/N-API consumers.

## Frozen input and identities

The compiler is Rust 1.100.0, the source release profile is fat LTO with one
codegen unit, the target CPU is x86-64, and the guest environment and source date
are inherited from the existing instruction client. Instruction instrumentation
is disabled. Each product image uses the same counting mimalloc allocator.
The same package/target path is cleared for four independent A, B, A', B' builds;
twins must have identical bytes. Actual retained ELF hashes, sizes, source SHAs,
full Cargo metadata, lock files, all existing dependency identities, source
bundle digests, compiler, flags, profile and environment are retained. A single
separately bound Rust observer image is built from the base lock and fixed source.

Each observation copies the selected ELF to one invocation path outside timing.
Each of six scenarios (`restore`, `close`, simple callback, SA_SIGINFO callback,
ignore, native default SIGHUP) starts a fresh observer and a fresh native client.
There are four retained warmups per image, then 32 retained observations in the
fixed A B B' A' B' A' A B schedule repeated four times. No observation is omitted.

## Actual behavior and timer windows

The client retains setup, first hook installation, 16,384 already-installed
calls, the active lifecycle batch, teardown, and an empty timer calibration.
Every normal batch iteration creates a real backend, enables all owned modes,
sets a cursor shape, flushes, verifies actual raw termios and mode ownership,
then restores/closes and verifies native termios. Signal scenarios deliver once
per iteration while the backend is active. C callbacks only use atomics, errno
and async-signal-safe mask queries. Every delivery checks callback count, ABI,
siginfo, entry errno, inherited mask, restored outside mask, and errors. Explicit
PTY delimiters require the exact reset sequence before ordinary cleanup for
each delivery and for each close, and whole transcripts must match every image.

The default scenario installs the real default SIGHUP action and terminates by
that signal after active backend setup. Its parent retains the actual native
wait status, termios after termination and complete PTY transcript. There is no
invented client timer after death and no teardown phase fabricated for this case.

Client phase windows use monotonic nanoseconds and process CPU clocks, with the
clock resolutions recorded. The cold process wall window starts before spawn
and ends after its exact native wait; it includes fork/exec and startup. The
fresh observer has exactly one child and starts with zero child rusage. After
that child's exact wait, raw Linux child user/system CPU and maximum RSS cover
that child and waited descendants. The client creates no descendants. RSS is
the maximum individual process value in KiB, never a simultaneous sum or a
subtracted peak; it can include inherited pre-exec pages. The observer-prefix
request window includes draining but ends before receipt emission. Completed
controller wall also includes receipt emission and observer exit; both windows
are compared. Observer/controller CPU are retained separately. The reader threads
block on I/O; there is no polling spin or inserted waiting in the product batch.

Counting-allocator calls, live bytes before/after and peak bytes over the window
start are retained separately from RSS. The retained generation storage is
reported for review; an instruction improvement grants no RSS credit. A 64 MiB
allocator-only reservation before the first product call matches the existing
client setup and is itself retained in setup and cold observations.

## Comparison fixed before observations

All eight A/B, A/A and B/B deltas per metric remain in the report. A positive
A/B median with at least seven of eight positive pairs is HOLD for cold wall,
total CPU, RSS, whole-request wall, and each non-calibration phase's wall, CPU,
allocation calls and peak bytes. Reproducible same-source control drift (a
nonzero median and at least seven of eight deltas with the same sign) is also
HOLD. No A/A outlier is used as a tolerance that can erase a repeatable A/B loss.
Observer/controller CPU, user/system CPU components and empty timer calibration remain
diagnostic raw metrics; total target CPU is compared directly. Retained live
storage differences require explicit review and cannot become RSS claims.

A run without HOLD remains `review-required`, never automatic acceptance.
First-install, teardown and default paths may be too short to resolve a small
change despite nanosecond timestamp fields. The empty calibration, declared
clock resolution and all cold/phase/control data stay visible; quantized/noisy
readings do not establish equivalence. Any repeatable degradation is held for
investigation. Source CI and all existing gates remain mandatory.

## Failure custody

Launch identity is saved before spawn. PTY and stderr are streamed to files.
The observer uses a native pidfd deadline, kills only its owned target on timeout,
reaps its exact PID, reads final termios, closes the retained slave and attempts
bounded completion/join of both readers. A reader timeout leaves a partial failed
receipt. Controller cancellation first closes a pipe monitored alongside the
owned pidfd, so the normal cleanup path runs. An outer process-group deadline is
last-resort failed-run containment; its numeric PGID is not claimed as race-free
identity after observer death. Exit cancels both deadlines. Partial output and
failure receipts cannot be accepted as completed observations.
