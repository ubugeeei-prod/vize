# Pinned Vue oracle process shutdown

The independent `vue-tsc` oracle keeps its complete diagnostic comparison and
60-second process deadline. On Node **24.14.0** only, it passes
`--single-threaded` to its child process. This disables V8 background tasks for
the reference process. Product executables and their
benchmark commands receive no runtime flags from this helper.

The original observed failure was a process-exit wait cycle. The main thread was in
`node::WorkerThreadsTaskRunner::Shutdown()` joining a Maglev worker. That worker
is constructing a code object and waits in
`v8::internal::CollectionBarrier::AwaitCollectionBackground()` for main-thread
GC. Two backtraces from the unchanged admission tests show the same cycle in
[run 46261321444](https://github.com/ubugeeei-prod/vize/actions/runs/46261321444),
artifact `15311201345`.

A separate replay starts only Python and the pinned Node/Vue reference, without
running a Vize executable. It copies the original CustomFunction input packets
and compares the complete stdout, stderr and exit status for valid, invalid and
repaired stages. The default Blacksmith 4-CPU run timed out once in 90 calls;
its backtrace shows the same Maglev allocation/exit cycle. Both GitHub-hosted
default and single-threaded controls passed 90 calls each; a Blacksmith
single-threaded control also passed 90. These are finite observations, not a
universal runtime-stability claim. See
[run 46262973456](https://github.com/ubugeeei-prod/vize/actions/runs/46262973456),
default failure artifact `15311381663`.

The earlier, narrower `--no-maglev-build-code-on-background` flag passed all 90 exact packet comparisons
on each runner, including Blacksmith 4 CPU: **180/180**. See
[run 46264236564](https://github.com/ubugeeei-prod/vize/actions/runs/46264236564).
The observed failing path calls `BuildCodeObject` on the background thread;
the flag moves that call to the main thread in the
[pinned V8 source](https://github.com/nodejs/node/blob/v24.14.0/deps/v8/src/maglev/maglev-code-generator.cc#L1587).

`vue-tsc-oracle-shutdown.test.ts` exercises the helper against the same real
valid, invalid and repaired type-proof programs without a native CLI dependency.
The full admission tests still compare CLI and LSP packets with the independent
reference. The runtime control is guarded by the exact pinned Node version so other
supported runtimes keep their own argument contract.

## 2026-12-02: broader isolated runtime control

The allocation-only flag subsequently timed out in independent source and
merge-group checks. Two retained examples are
[run 46837893813](https://github.com/ubugeeei-prod/vize/actions/runs/46837893813)
(`CustomUnknown`, valid, 60,460 ms; artifact `15582574001`) and
[run 46838506897](https://github.com/ubugeeei-prod/vize/actions/runs/46838506897)
(`VueGlobalKey`, repaired, 62,384 ms; artifact `15582104878`). Their captured argv
already includes the allocation-only flag and resolves pinned vue-tsc **3.3.14**
with TypeScript **6.0.3** directly. Neither call downloads a provider. Both
reference processes were terminated at the unchanged 60-second deadline. These
captures do not contain thread stacks, so they do not prove the original
`BuildCodeObject` wait cycle caused these later failures.

The isolated replay now includes the exact captured CustomUnknown and
VueGlobalKey programs alongside the historical CustomFunction programs. Input
SHA-256 manifests retain the capture authority. Every sample compares complete
stdout, empty stderr, and exit status 0/2/0 for valid/invalid/repaired programs;
the invalid samples retain their actual missing-property diagnostics. A slow
child is sampled with gdb before the 60-second deadline. No Vize executable or
native checker runs in this replay.

[Run 46841461208](https://github.com/ubugeeei-prod/vize/actions/runs/46841461208)
compared 270 calls per runtime control on each of GitHub Ubuntu 24.04 and
Blacksmith 4 CPU, using exact Node **24.14.0**: **1,080/1,080** packets and exits
matched. Each job includes 90 calls per authored program, covering all three
stages. The allocation-only control did not reproduce a stall in these samples.
On Blacksmith its median/max were **0.489/0.574 seconds**, compared with
**0.806/0.998 seconds** for `--single-threaded`. This is a measured cost for the
independent correctness reference, not a product performance measurement or a
universal stability guarantee.

A further current-flag sample in
[run 46842669364](https://github.com/ubugeeei-prod/vize/actions/runs/46842669364)
passed **1,800/1,800** calls across three separate Blacksmith hosts (600 each),
without a timeout or a slow-process backtrace. Together, these replays did not
reproduce the later failure mechanism in 2,340 current-flag calls. The retained
CI timeout captures remain evidence that successful finite samples do not
establish universal stability.

The pinned V8 source still permits background
[`GenerateDeoptimizationData` after disabling background code construction](https://github.com/nodejs/node/blob/v24.14.0/deps/v8/src/maglev/maglev-code-generator.cc#L1604).
That is a possible remaining allocation path, not an observed stack for the
later failures. The broader
[`single_threaded` control](https://github.com/nodejs/node/blob/v24.14.0/deps/v8/src/flags/flag-definitions.h#L3184)
disables background tasks, including both Maglev allocation flags and
concurrent compilation/GC. It is scoped to the oracle child on the exact pinned
version. Tests cover all three current programs and ensure other Node versions
receive no added arguments. The dedicated generated workflow defaults to the
actual helper arguments and retains manual controls for further investigation.
