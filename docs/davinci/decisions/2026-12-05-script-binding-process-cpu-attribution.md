# Frozen process CPU attribution

The ordinary main437353f/dc1e3e5 check-max campaign retains its +14.3008%
adverse median. A separate original-root Callgrind study measures -0.113359%
instructions versus +0.044523% same-ELF control, with all retained virtual input
candidates equal after only the observed cache-root prefix is replaced. Neither
result identifies native root-versus-child CPU or clears the elapsed-time hold.

This diagnostic fixes the same source pair, original normal ci-opt builds,
pinned physical backend and 1,000-SFC corpus. It fixes twelve four-arm blocks in
the existing position-balanced order plus one four-arm warmup. All52 task
records remain. ControlA/ControlB execute the exact same base ELF; source builds
remain independent. No result-dependent stopping, filtering or acceptance
threshold is introduced.

A separate safe Rust executable launches the original CLI with the original
quiet check-max arguments and inherited observation environment. It polls the
child's process status once per millisecond without calling wait. Once the child
is a zombie and all other threads have exited, it saves the original process
stat bytes before reaping. The CLI's stdout and exit code pass through. The
existing outer timeout still bounds the entire process group.

Linux preserves resource information until the parent reaps a terminated child;
the [wait manual](https://man7.org/linux/man-pages/man2/wait.2.html) describes
this lifetime. Fields14..17 in
[proc_pid_stat](https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html)
separate the process's user/system ticks from its waited children's user/system
ticks. The actual CLK_TCK value is recorded. Counters retain their clock-tick
resolution; no below-resolution or zero-cost conclusion follows from rounding.
Waited-child CPU is labelled as such, rather than asserted to be exclusively Go.

GNU time's existing combined CPU accounting provides an additional consistency
check. It also accounts for the timeout and Rust supervisor. The validator
allows four clock ticks of rounding and rejects a combined observer excess of
one CPU second; these are measurement-validity checks, not performance budgets.

The complete before/after check packets, four invalid/repair classes and the
full-corpus two-diagnostic plant remain. Every task starts with an independent
empty supported cache. Exact CLI, backend and supervisor executables are
retained and rehashed, along with supervisor source/compiler identity and every
original proc/GNU profile. A Linux control with own threads, a waited child and
nonzero exit runs before expensive source builds.

The supervisor's observed elapsed time includes polling and wrapper setup. This
diagnostic reports CPU scopes only; it does not qualify uninstrumented latency,
parallel occupancy, simultaneous aggregate RSS/PSS or shipping profiles. All
prior adverse campaigns remain unchanged, and native elapsed-time acceptance
requires separate evidence on the final integrated source.

## Completed observation

[Run47461581934](https://github.com/ubugeeei-prod/vize/actions/runs/47461581934)
completed on frozen driver afbb7800 with the declared main437353f/dc1e3e5 pair.
The independent audit authenticates all79 invocation receipts, all52 original
proc/GNU profiles, the four retained executables against original build/version
records, all22 complete diagnostic packets and 2,000 retained SFC input hashes
(1,000 per side). Original program metadata also matches across all ten pre-control
pairs and the post-controls. The own-thread/waited-child Linux control passes
before source compilation and again before observations.

| CPU scope | Median paired change | Same-base-ELF control |
| --- | ---: | ---: |
| Root process | -0.781250% | 0.000000% |
| Waited children | -1.999136% | -2.218995% |
| Sum | -1.420211% | -1.922831% |

CLK_TCK is100 (10ms CPU ticks). All twelve fixed blocks and four warmups remain.
The study retains no virtual-cache input snapshots, so earlier root-probe cache
equality remains separate evidence. These CPU observations do not clear the
ordinary +14.3008% native latency hold, establish a causal speedup or qualify a
later main integration. See the
[source-bound audit](../evidence/2026-12-05-script-binding-process-cpu-afbb7800.json).
