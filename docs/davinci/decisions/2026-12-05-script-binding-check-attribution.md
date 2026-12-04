# Frozen check-max attribution

This investigation follows the adverse ordinary dc1e3e5 check-max observation
(+14.3008% median paired elapsed) and the separately retained historical
ea036/2ea06 CPU study. Neither observation is removed or accepted by this probe.

The source pair is frozen to main 437353f1b4f454ec78d83c460d8979adddede600 and
authored head dc1e3e5350594591a5e531c29c92ccf682e21713. The CI-only branch uses
the existing independent fresh, ordinary ci-opt build recipes and the same
1,000-SFC corpus and pinned physical Go executable. It retains the exact base,
head and Go executable bytes, verifies their recorded hashes, and never changes
the source binaries, normal observer defaults or repository performance budgets.
This branch's diagnostic workflow command is not a proposed default collector.

Before observation, both sources must pass the existing complete check packet,
four invalid/repair classes and full-corpus diagnostic plant. The diagnostic
adds JSON reporting to the original check-max arguments. Every instrumented
invocation must match that complete original packet, including all 1,001 files,
diagnostic strings, errors and warnings. Full packets are checked again after
the study. Every invocation receives its own initially empty supported caches.

The fixed collection has two phases:

1. One four-arm process census uses strace process events with original complete
   argv and timestamps. Base, head and two additional executions of the exact
   same base ELF are retained. Actual Go program invocations, explicit checker
   widths, project paths and traced lifetimes are extracted. The original
   per-task traces, including threads, probes and exit events, remain available.
2. Four predeclared balanced four-arm blocks use Callgrind with
   `--trace-children=no`. Only the root Rust process's profile is admitted by its
   actual PID; child profiles are preserved rather than summed into it. All 16
   root instruction counts, all four head/base ratios and all four same-binary
   control ratios are reported without filtering.

Callgrind instruments Rust threads in the root process. An exec child runs
without instrumentation; child-side work between fork and exec is outside the
root count. This boundary follows the [Valgrind manual](https://valgrind.org/docs/manual/manual-core.html#opt.trace-children).
Ordinary libc dispatch remains enabled. Counts therefore do not substitute for
the repository's fixed-guest stage instruction ceilings.

After each diagnostic child exits, the observer captures original regular cache
files as hash-addressed blobs plus the original path/size/hash manifest. Symlink
targets and special-file metadata are recorded without following links. Flat
blob names preserve bytes through the existing artifact packager's dependency
directory exclusions. Independent auditing must establish what virtual inputs
were present and compare them before claiming input identity; successful copying
alone does not establish that every checker input was observed.

No strace or Callgrind elapsed measurement is native latency evidence. Traced
process lifetimes include observer overhead, are not CPU measurements, and the
single process-census block has no variance claim. Root instructions omit Go
work, cache effects and scheduling. This protocol introduces no acceptance
threshold and cannot clear the existing performance hold by itself. The next
change must follow the observed attribution rather than select a green retry.
