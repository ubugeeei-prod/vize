# Native checker recovery: original-work attribution

The production candidate36ad has exactly the Git tree of85a. Its unchanged
resource test passed recovery hot/cold, then failed broken-sibling hot at +1.157%
versus0.392% A/A spread in the reverse128 calibration. A subsequent inline hint
failed recovery at +2.302% versus0.261% and was removed. Every cohort remains.
The candidate has no native performance acceptance.

This CI-only diagnostic branch preserves all production Rust bytes, Cargo
manifests/lock, the original resource gate and its original script against85a.
The resource-test source gains only a separate ignored instruction-test module.
The existing workflow still executes all original gates. An additional diagnostic
step runs with `always()` and keeps any preceding gate failure in the job result.
This branch and its workflow additions must remain outside shipping main.

The probe calls the real original unshared and native query APIs with the exact
recovery and broken-sibling source bytes and original Resources.vue URI. It checks
complete products/diagnostic parity before profiling and the original allocation
call counts (11/21), matching native peak bytes and actual native inventories (1/0).
Both inputs are `.vue.txt` files so the original tracked-Vue corpus stays unchanged.

Three fixed Valgrind processes each retain four position-balanced four-arm blocks
per input:96 named windows in total. All arm labels have equal length. The original
query and returned-packet destruction stay inside each client window. Source
construction, semantic checks and observer labels stay outside. The source is hot,
as in the failed resource cases. All unshared/control arms use the same executable.
No filtering, adaptive stopping or instruction budget is introduced.

The existing client-request harness and strict named-dump parser are reused.
This libtest uses CountingAllocator over ProfilingAllocator over System; it does
not adopt the historical mimalloc budget protocol. The standard64MiB initialization
and fixed libc dispatch remain, with a16MiB test-worker stack. The observer enables
the existing instruction-count feature, keeps symbols for call graphs, and records
the complete build flags, ELF bytes/hash, every raw dump, annotation and process
receipt. The normal elapsed step retains its original build recipe.

The two observer unit controls reject omitted/duplicate/zero-work windows and retain
all twelve ratios per input, including an adverse tail. Hosted Rust compilation and
Valgrind execution are still required. These instruction counts and call graphs
guide the next production change; this diagnostic build and its timings do not
clear any native elapsed, memory, final-source latency or whole-Davinci gate.

## Small descriptor return follow-up

Production source `525fe84acafe570089e891ea25fe8da974304f00` changes the descriptor guard to return only `Option<SharedDescriptor>` while retaining pure empty products in a local filled under the original guard. Its original source-only resource run `47477353257` passes all 20 controls and the tracked Vue corpus, then refuses recovery hot at +0.537%/A-A 0.439% and +0.510%/A-A 0.502%. It remains unadopted.

This follow-up keeps the same 96-window instruction protocol and original queries, but authenticates production bytes against `525fe84a`. It diagnoses the remaining work after the return representation changed; no native elapsed acceptance follows from the instrumented ELF. The earlier `8e536401` study and all its adverse and first-window control ratios remain separate. The original resource script and paired gates are unchanged. A repeated const source-type accessor is not a repeated language conversion, so no speculative grammar-selection rewrite is included.
