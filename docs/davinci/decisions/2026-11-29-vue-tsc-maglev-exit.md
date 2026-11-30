# Pinned Vue oracle process shutdown

The independent `vue-tsc` oracle keeps its complete diagnostic comparison and
60-second process deadline. On Node **24.14.0** only, it passes
`--no-maglev-build-code-on-background` to its child process. This selects
main-thread construction of Maglev code objects. Product executables and their
benchmark commands receive no runtime flags from this helper.

The observed failure is a process-exit wait cycle. The main thread is in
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

The narrower code-allocation flag then passed all 90 exact packet comparisons
on each runner, including Blacksmith 4 CPU: **180/180**. See
[run 46264236564](https://github.com/ubugeeei-prod/vize/actions/runs/46264236564).
The observed failing path calls `BuildCodeObject` on the background thread;
the flag moves that call to the main thread in the
[pinned V8 source](https://github.com/nodejs/node/blob/v24.14.0/deps/v8/src/maglev/maglev-code-generator.cc#L1587).

`vue-tsc-oracle-shutdown.test.ts` exercises the helper against the same real
valid, invalid and repaired type-proof programs without a native CLI dependency.
The full admission tests still compare CLI and LSP packets with the independent
reference. The flag is guarded by the exact pinned Node version so other
supported runtimes keep their own argument contract.
