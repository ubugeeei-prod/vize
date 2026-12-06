---
title: Performance
---

# Performance

> **⚠️ Work in Progress:** Vize is under active development and is not yet ready for production use. Benchmark numbers are from development builds and may change.

Vize achieves significant performance improvements over the standard JavaScript-based Vue compiler by leveraging Rust's zero-cost abstractions and native multi-threading. Speed is not a nice-to-have — it is a prerequisite for developer experience.

<!-- benchmark:environment:start -->

## Benchmark Environment

One committed artifact supplies the README and every locale. File counts are stated per row.

| Runner                                   | Measured                 | Runs | Warmups |
| ---------------------------------------- | ------------------------ | ---- | ------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-02T06:51:16.091Z | 3    | 1       |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [70da12bb7dab](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

The local linter, formatter and implementation profiles below are historical measurements, not results from this snapshot. Their recorded workstation is a MacBook Pro M2 Max (12 cores, 96 GB RAM), macOS 15.3.2, Node v24.14.0, Vite v8.0.0 and Vue v3.6.0-beta.10.

## Benchmark: SFC Compile

Files: **15,000** (61,516,500 bytes).

|               | @vue/compiler-sfc | Vize    | Speedup   |
| ------------- | ----------------- | ------- | --------- |
| 1T            | 15.78s            | 3.22s   | **4.9x**  |
| workers / max | 6.00s             | 340.4ms | **17.6x** |
| 1T / max      | 15.78s            | 340.4ms | **46.3x** |

[Full methodology and evidence](./performance-blacksmith.md)

<details class="benchmark-provenance">
<summary>Tool versions and binary checksums</summary>

| Tool                     | Version                                                                                       | Binary SHA-256                                                                |
| ------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Vize                     | <code>vize 0.474.0-dev</code>                                                                 | <code>49dfbcda9705f9ae9d07641465a7643b9de0c509e5984d1e1c72aa4aa30d9344</code> |
| tsgo                     | <code>Version 7.0.2</code>                                                                    | <code>4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4</code> |
| vue-tsc                  | <code>Version 6.0.3</code>                                                                    | <code>7f45490a56e078689e0b4ff8879f109c26c41964fe4ec25850dc2e78acc84e3c</code> |
| verter-tsc               | <code>verter-tsc 0.0.1-beta.7</code>                                                          | <code>4b739e86911e95c30f248b9c49bbdabd8fef44a633cf56d4031c10b370bf706c</code> |
| Golar                    | <code>Golar version 0.1.11</code>                                                             | <code>a3c2ad9bd238c0d131b2f46826cdf50a819a25d2d9983bc9795f095112d535b7</code> |
| TypeScript (mapper host) | <code>Version 7.1.0-beta</code>                                                               | <code>2219f428a7e55aaf1f7ad85b9b0f0cf5078aeb76ccc9a7c6036c92d48f492ffd</code> |
| tsrs                     | <code>Version 7.1.0-beta (tsrs 0.20.1-ts7.1.0-beta, microsoft/TypeScript@3e9236361fa9)</code> | <code>9d7f26b2c80d4e45576f6e783675c5f624b055a15f94cb4089b9e9cc529722f3</code> |
| @vue/content-mapper      | <code>4.0.0-alpha.3</code>                                                                    | n/a                                                                           |
| TypeScript (vue-tsc)     | n/a                                                                                           | n/a                                                                           |
| Vue                      | <code>3.6.0-beta.10</code>                                                                    | n/a                                                                           |
| ESLint                   | <code>v10.4.1</code>                                                                          | <code>41dd060d45aca4a2144b94862e21e285bbb726b19e61db7a03c5b2e0b67973cc</code> |
| Prettier                 | <code>3.9.10</code>                                                                           | <code>76c9f9e82a68d0d4329e63823ee814192de154d6f0a6440b0c7df6c30c3ee816</code> |
| Node.js                  | <code>v24.14.0</code>                                                                         | n/a                                                                           |

Backend: native TypeScript engine ready at <code>/home/runner/&#95;work/vize/vize/node&#95;modules/@typescript/typescript-linux-x64/lib/tsc</code>. Planted-diagnostic gating for the type-check rows lives in tools/benchmarks/scripts/check-gate.mjs (.github/workflows/03-check-gate.yml).

</details>

<!-- benchmark:environment:end -->

<!-- benchmark:directory-worlds:start -->

<span id="linux-directory-probes"></span>

## Linux directory probes

**Linting one SFC selected from a 10,000-file directory uses 21.2–22.4% less CPU.** Two Blacksmith jobs compare source builds with identical inputs and complete diagnostic output. The 1,000-file batch varies from −2.7% to +1.3%; these results do not establish a whole-batch or whole-LSP speedup.

Linux type worlds answer their first four probes directly, then build a directory index when needed. A sparse world can finish without enumerating unrelated siblings. Canonical paths, symlinks and files created after indexing retain their existing fallbacks.

<picture class="benchmark-chart"><source media="(max-width: 1439px)" srcset="/benchmarks/linux-directory-worlds-en-mobile.svg"><img src="/benchmarks/linux-directory-worlds-en.svg" alt="CPU ratios for actual type-world construction and CLI lint, retaining eight-import and batch-control increases. Absolute values and conditions follow." style="width:100%;height:auto"></picture>

| CLI lint                 | Paired CPU change: job 1 |  Job 2 |
| ------------------------ | -----------------------: | -----: |
| CLI · one SFC, 10k files |                   −21.2% | −22.4% |
| CLI · 1,000 SFCs         |                    −2.7% |  +1.3% |
| CLI · 10,000 SFCs        |                    −1.0% |  −1.6% |

The actual function region completes `resolve_descriptor_type_world` and property resolution, constructing and dropping 50 fresh worlds per sample. Complete world and property packets match in all 12 input cohorts. Each job has three alternating process pairs and five samples per pair. Absolute CPU below is the median of pair medians; percentage change is the median of paired ratios.

| Padding siblings | Type world         |   CPU µs: job 1 |   CPU µs: job 2 | Paired CPU change |
| ---------------: | ------------------ | --------------: | --------------: | ----------------: |
|               16 | eight-type-imports |   36.95 → 39.08 |   36.92 → 38.73 |        +4.9…+5.5% |
|               16 | inline             |     8.57 → 4.04 |     8.60 → 4.01 |      −53.7…−52.8% |
|               16 | one-type-import    |    11.61 → 7.36 |    11.61 → 7.27 |      −37.8…−36.9% |
|               16 | value-import       |     9.35 → 5.19 |     9.41 → 5.12 |      −45.6…−44.5% |
|              256 | eight-type-imports |   77.54 → 80.05 |   76.88 → 78.08 |        +1.8…+3.6% |
|              256 | inline             |    48.31 → 3.99 |    47.72 → 3.95 |      −91.7…−91.7% |
|              256 | one-type-import    |    51.59 → 7.34 |    50.95 → 7.23 |      −85.8…−85.8% |
|              256 | value-import       |    48.95 → 5.17 |    48.61 → 5.08 |      −89.6…−89.4% |
|           10,000 | eight-type-imports | 898.32 → 895.23 | 893.92 → 886.66 |        −0.8…−0.5% |
|           10,000 | inline             |   867.14 → 3.99 |   859.77 → 3.99 |      −99.5…−99.5% |
|           10,000 | one-type-import    |   868.98 → 7.30 |   863.16 → 7.30 |      −99.2…−99.2% |
|           10,000 | value-import       |   868.39 → 5.21 |   860.61 → 5.14 |      −99.4…−99.4% |

Padding counts exclude ten fixed fixture files. Eight imported types in the small directory cost 4.9–5.5% more CPU; with 256 padding files they cost 1.8–3.6% more. Direct bursts that reach the fifth probe also retain the cost of four initial probes before indexing. All 36 function cohorts, including held-snapshot controls, remain in the JSON record.

Conditions: Linux x64, glibc 2.39, AMD EPYC, Rust 1.100.0, optimized `ci-opt`, CPU 0, one Rayon worker, identical dependencies and inputs, separate Cargo targets, and no profiling features. Functions use thread CPU; the calibrated CLI observer uses `wait4` user+system CPU. Every CLI observation starts a new process on a warm filesystem. Six alternating pairs follow one explicitly excluded warmup pair. Full stdout/stderr matches across versions and trials; every batch file and planted warnings in its first and last file are checked.

Jobs are not pooled and ranges are not confidence intervals. This is a source comparison, not a published-binary or whole-LSP benchmark. The JSON retains every pair, CLI elapsed time and peak child RSS, source/image/input identities, and complete artifact hashes.

[Measurement run and raw artifacts](https://github.com/ubugeeei-prod/vize/actions/runs/47643552995) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/linux-directory-worlds.json) · [Immutable driver](https://github.com/ubugeeei-prod/vize/blob/987174b3087cc44bd651e0d31984fe7be9b7c580/tools/ci/workflows/03-xray-runtime-calibration/scripts/directory-pair.py) · [PR #14530](https://github.com/ubugeeei-prod/vize/pull/14530). Artifacts are retained for 30 days. Earlier runs stopped on harness warning assumptions and remain identified in the record.

<!-- benchmark:directory-worlds:end -->

## Why Rust?

### Zero-Cost Abstractions

Rust's ownership model eliminates garbage collection pauses. Template AST nodes live in a
per-compile arena (`vize_carton`) and borrow their text from the template source, so a node is
plain data with no owned heap allocations of its own (`crates/vize_relief/src/relief/elements.rs`).
This means:

- **No GC pauses** — In V8-based compilers, garbage collection can cause unpredictable latency spikes. Vize has zero GC overhead.
- **No JIT warmup** — V8's JIT compiler needs time to optimize hot paths. Vize runs at full speed from the first instruction.
- **Predictable performance** — Rust's ahead-of-time compilation means performance is consistent across runs, not dependent on V8's optimization heuristics.

### Native Multi-Threading

Vize uses [Rayon](https://docs.rs/rayon) for data-parallel compilation. Each SFC file is compiled
independently, making the workload embarrassingly parallel, and the batch driver in
`crates/vize/src/commands/build/runner.rs` fans the planned inputs across the pool:

```rust
// crates/vize/src/commands/build/runner.rs — the batch driver
planned_inputs
    .par_iter()
    .map(|input| compile_file_with_profile(&input.source, compile_settings, &stats))
    .collect()
```

The arena is not created here. It is acquired where it is born — at the template, script, and style
entry points inside `vize_atelier_sfc` — from a per-worker pool:

```rust
// e.g. crates/vize_atelier_sfc/src/compile.rs
let allocator = vize_carton::pool::acquire();
```

The work-stealing approach means that if one file is significantly larger than others, idle threads will steal work from the busy thread's queue, maintaining near-perfect load balancing.

### Efficient Memory Layout

Rust's struct layout and enum discriminants are compact. The AST representation in `vize_relief` is cache-friendly, reducing memory bandwidth bottlenecks:

- **One-byte discriminants** — `NodeType` is `#[repr(u8)]` with 27 variants
  (`crates/vize_relief/src/relief/core.rs`), so a node's kind costs a byte, not a heap-allocated
  string.
- **Pinned node sizes** — every template node carries a `const` size assertion, so a field that
  grows a node fails the build rather than the budget. `ElementNode` is 104 bytes,
  `SimpleExpressionNode` 88, `AttributeNode` 56, `TextNode` 24, `SourceLocation` 8
  (`crates/vize_relief/src/relief/{elements,expressions,control_flow,nodes}.rs`).
- **No object headers** — Unlike JavaScript objects (which carry prototype chains, property maps, and hidden class pointers), Rust structs are pure data with zero overhead.

### No Runtime Overhead

Unlike JavaScript-based compilers that run in V8, Vize compiles directly to native code. There's no
JIT warmup, no garbage collector, and no event loop contention. The CLI ships as a self-contained
native executable per platform — fully static on the musl Linux targets, which CI verifies
(`tools/ci/commands/github/verify-musl-cli-binary.ts`), and dynamically linked against the system C library on
the glibc, macOS, and Windows targets. The Vite plugin loads the same compiler as a native Node
addon (`@vizejs/native`) rather than as a separate process.

## Architecture Choices for Performance

### Arena Allocation

`vize_carton::Allocator` is a bump allocator for AST nodes, wrapping
[`oxc_allocator`](https://docs.rs/oxc_allocator) so template nodes and retained JavaScript
expressions share one arena and one lifetime (`davinci/vize_l0/src/allocator.rs`). This means:

- **Allocation is O(1)** — Just bump a pointer forward. No free list traversal, no fragmentation management.
- **Reclamation is O(1) and reused** — At the end of a compile the arena is `reset()`, not dropped:
  the bump pointer returns to the start of the chunk and the arena goes back to a per-worker free
  list (`davinci/vize_l0/src/pool.rs`, capped at 4 idle arenas per worker). The next file reuses
  the same memory instead of asking the OS for more.
- **Memory locality is excellent** — Nodes are packed contiguously in memory, maximizing L1/L2 cache hits during tree traversal.

Arena-backed values may not outlive their compile. That contract is enforced by the compiler
(`reset` takes `&mut self`, and the pool guard owns its arena) and, in debug builds, by a
generation stamp that panics if a value is read after its arena was recycled
(`davinci/vize_l0/src/allocator/generation.rs`).

Nothing in the AST implements `Drop` — the arena container types reject payloads that need
dropping, so this is a compile error rather than a convention.

### Single-Pass Tokenizer

`vize_armature`'s tokenizer is a byte-oriented state machine over `&[u8]`
(`crates/vize_armature/src/tokenizer.rs`). It never materializes a token: there is no `Token` type
and no token vector anywhere in the compiler. Instead, `tokenize()` runs one pass to end of input
and pushes events to a `Callbacks` sink, which the parser implements — so each event is handled
synchronously as it is produced, and the intermediate array a two-phase design would need never
exists.

Note that this is push-based, not a lazy pull: the parser does not request tokens, and it cannot
stop the loop partway.

### String Interning

Names that recur within a compile — normalized directive names, asset names, camelized argument
names — are interned into arena-backed atoms by `vize_carton::interner`, with a compile-time
[`phf`](https://docs.rs/phf) set of 181 well-known names (HTML/SVG/MathML tags, Vue built-in
components, directive names, and the attributes the transforms special-case) resolving to `'static`
literals without touching the arena at all. This means:

- Repeated computed names share a single arena allocation
- Lookups for well-known names are a compile-time perfect hash, with no allocation

Interning is the fallback, not the common case. Most names are never copied at all: a tag name, an
attribute name, and most expression content are `&'a str` slices borrowed directly from the
template source, so the common path allocates nothing (`davinci/vize_l0/src/interner.rs`
documents the per-field policy).

Atoms are ordinary `&'a str`, so name comparisons are content comparisons, not pointer identity.
Interning buys allocation savings and cache locality — it is not a fast-path for `==`.

### Incremental Compilation

The Vite plugin (`@vizejs/vite-plugin`) caches at file level, in two layers with different keys:

- **In-memory, for dev and HMR** — keyed by resolved file path
  (`npm/builder/vite/src/plugin/compiled-module-cache.ts`). Entries are evicted explicitly on hot
  update rather than re-keyed, so a changed file is recompiled and its neighbours are not.
- **Pre-compile change detection** — keyed by `mtime` + size, compared in Rust
  (`crates/vize_atelier_sfc/src/vite_plugin/precompile.rs`). This is the gate that decides which
  files a batch re-compiles.
- **On disk, across processes** — `node_modules/.vize/vite-precompile`, keyed by a SHA-256 hash of
  the source plus a manifest key covering the compiler binary's identity and the resolved options
  (`npm/builder/vite/src/plugin/precompile-cache-key.ts`). Content hashing is used here precisely
  because `mtime` is not trustworthy across machines and checkouts.

## Measured: Arena and Expression Work

The compiler-internals work described above is measured by a per-crate microbench harness
(`cargo bench --bench davinci`) over a fixed six-fixture ladder,
`tools/benchmarks/crates/davinci_harness/fixtures/{small,medium,large,stress-deep,stress-wide,stress-interp}.vue`.

**How to read these numbers.** Allocation counts are deterministic and machine-independent, so they
are exact facts and are used as the regression ratchet. Wall times were taken on a shared
development machine with `--quick` sampling and are **directional only** — wall-time recordings on the reference runner (Blacksmith) are still
pending. In `docs/davinci/plan/budgets.toml`, `wall_p50_ns` and `allocs` have different meanings:
`0` means an unrecorded baseline for wall time, but a measured zero for allocation calls.
Allocation baselines are already recorded and enforced independently of wall-time baselines.
Per-run result files land in `tools/benchmarks/results/davinci/` and are local artifacts, not committed baselines.

Allocation calls per compile, before and after the string-and-arena work (exact, same fixtures):

| Fixture         | Parse     | DOM compile | SSR compile   | Vapor compile |
| --------------- | --------- | ----------- | ------------- | ------------- |
| `small`         | 21 → 9    | 52 → 39     | 73 → 60       | 90 → 73       |
| `medium`        | 171 → 107 | 329 → 264   | 1,099 → 1,030 | 588 → 515     |
| `large`         | 350 → 272 | 656 → 573   | 1,106 → 983   | 1,136 → 1,003 |
| `stress-deep`   | 397 → 155 | 669 → 426   | 612 → 369     | 764 → 514     |
| `stress-wide`   | 213 → 204 | 255 → 245   | 416 → 405     | 280 → 261     |
| `stress-interp` | 616 → 105 | 1,048 → 536 | 3,149 → 2,637 | 1,495 → 974   |

Node sizes shrank with them, and the new sizes are pinned by `const` assertions: `RootNode`
296 → 224 bytes, `DirectiveNode` 208 → 176, `ElementNode` 128 → 104, `SimpleExpressionNode`
120 → 88, `AttributeNode` 80 → 56, `TextNode` 32 → 24.

**Peak resident memory.** Arena reuse across files is the largest single win, and it is a memory
result rather than a speed one. Compiling all 36,541 committed corpus SFCs
(`vize build "tests/_fixtures/_git/**/*.vue" --format stats`, `ci-opt` binaries, maximum resident
set size from `/usr/bin/time -l`, same machine before and after):

| Workers | Before   | After    | Change     | Runs each |
| ------- | -------- | -------- | ---------- | --------- |
| 12      | 766.5 MB | 171.1 MB | **−77.7%** | 5         |
| 1       | 717.0 MB | 88.2 MB  | **−87.7%** | 3         |

The single-worker figure is the accumulation signal: it is scheduling-free, so it shows the old
peak was per-file leakage rather than per-worker arenas. Wall time was unchanged within noise, and
all 36,541 emitted files were byte-identical (SHA-256 manifests compared).

**Expression re-parsing.** Template expressions are now parsed once, during template parse, and
retained on the node. Consumers read the retained AST instead of re-parsing the text. On the SSR
lane the `stress-interp` fixture went from 500 redundant expression re-parses per compile to zero,
and that fused lane is a net **−13.6%** wall against the pre-retention tree (346.8µs → 299.8µs) —
the parse now costs more and the consumers cost much less. The DOM and Vapor lanes had no
re-parses to delete on that fixture, so they still carry the added parse cost; closing that is
tracked as remaining phase work, not a shipped win.

## Benchmark: Linter — patina vs eslint-plugin-vue

Linting **15,000 Vue SFC files**, local workstation:

|          | eslint-plugin-vue (ST) | Vize patina (ST) | Speedup   | eslint-plugin-vue (MT) | Vize patina (MT) | Speedup   | **eslint ST vs Vize MT** |
| -------- | ---------------------- | ---------------- | --------- | ---------------------- | ---------------- | --------- | ------------------------ |
| **Time** | 45.08s                 | 4.02s            | **11.2x** | 16.38s                 | 784ms            | **20.9x** | **57.5x**                |

Run `vp run --workspace-root bench:lint` to reproduce.

### Type-aware lint profile

Type-aware linting is intentionally profiled at the phases where cost tends to cluster: SFC parsing,
Croquis analysis, virtual TypeScript generation, template query collection, and Corsa probes. When
multiple template-backed type-aware rules are enabled, Patina collects template expression and
template Promise queries in one AST walk before the Corsa probe phase. Query collection also shares
the OXC expression parse for unsafe-template and floating-Promise checks, so one template expression
does not pay duplicate parse cost when both rules are enabled.

Run `vize lint --profile --preset opinionated src` to see these rows in a local project. The
profile report also includes a strict audit section that checks wall-time coverage, cumulative
worker time, slow-threshold hits, and captured internal spans before listing hot files and internal
operations. Hot-file rows show per-stage share and throughput, and operation rows flag dominant
spans or max/avg spikes.

## Benchmark: Formatter — glyph vs Prettier

Formatting **15,000 Vue SFC files**, local workstation:

|          | Prettier (CLI) | Vize glyph (ST) | Speedup   | Vize glyph (MT) | **Prettier CLI vs Vize MT** |
| -------- | -------------- | --------------- | --------- | --------------- | --------------------------- |
| **Time** | 101.20s        | 2.97s           | **34.1x** | 835ms           | **121.2x**                  |

Run `vp run --workspace-root bench:fmt` to reproduce.

<!-- benchmark:typecheck:start -->

## Benchmark: Type Checker

One committed artifact supplies the README and every locale. File counts are stated per row.

| Runner                                   | Measured                 | Runs | Warmups |
| ---------------------------------------- | ------------------------ | ---- | ------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-02T06:51:16.091Z | 3    | 1       |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [70da12bb7dab](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

| Surface              | Files | Existing tool | Existing median | Vize 1T | Vize max | Speedup                                                    |
| -------------------- | ----- | ------------- | --------------- | ------- | -------- | ---------------------------------------------------------- |
| Type check           | 500   | vue-tsc       | 7.20s           | 626.6ms | 498.5ms  | Diagnostic mismatch; not comparable (450 vs 0 diagnostics) |
| Large SFC type check | 1     | vue-tsc       | 2.75s           | 422.6ms | 429.1ms  | **6.4x**                                                   |

**Type check: Diagnostic mismatch; not comparable.** Counts below are diagnostics / exit status. Timings are retained as observations; no speedup or engine ranking is published because these rows checked different diagnostic results, including within the same engine. Passing planted-error tests does not establish equivalent checking.

vue-tsc: 450 / 2; verter-tsc: 200 / 1; Golar typecheck: 450 / 1; Golar (lint+check): 450 / 1; Vize check (1T): 0 / 0; Vize check (max): 0 / 0; Vize check (--checkers 4): 0 / 0; Vize check (--checkers 8): 0 / 0; Vize check (--checkers 16): 0 / 0; Vize check (--checkers 32): 0 / 0; tsc + Vize mapper: 0 / 0; tsc + Vize mapper (--checkers 4): 0 / 0; tsc + Vize mapper (--checkers 8): 0 / 0; tsc + Vize mapper (--checkers 16): 0 / 0; tsc + Vize mapper (--checkers 32): 0 / 0; tsc + Vue mapper: 450 / 2; tsc + Vue mapper (--checkers 4): 450 / 2; tsc + Vue mapper (--checkers 8): 450 / 2; tsc + Vue mapper (--checkers 16): 450 / 2; tsc + Vue mapper (--checkers 32): 450 / 2; tsrs + Vize mapper: 0 / 0; tsrs + Vize mapper (--fast): 0 / 0; tsrs + Vue mapper: 450 / 2; tsrs + Vue mapper (--fast): 450 / 2.

Type-check ratios compare Vize with vue-tsc, the type checker Vue projects run today. vue-tsc drives the JavaScript TypeScript compiler while Vize drives native tsgo, so the ratio covers the whole toolchain rather than the Vue layer alone; the per-engine-class tables in the full snapshot rank same-engine tools against each other to isolate that layer. Each timed invocation passes diagnostic-work validation. Diagnostic coverage differs between tools; these ratios do not prove accuracy parity or a performance improvement over an earlier Vize version. Rejected comparators have no published timing or rank.

[Full methodology and evidence](./performance-blacksmith.md)

The profiles below are historical local measurements and are not part of this reference-runner comparison.

<!-- benchmark:typecheck:end -->

### Type checker profile

The 500-SFC profile fixture keeps most wall time inside the Corsa CLI command, while the import rewrite fast path removes the previous OXC parse cost for files without Vue specifiers:

| Metric                       | Before  | Current |
| ---------------------------- | ------- | ------- |
| `canon.import.rewrite.vue`   | 26.77ms | 2.45ms  |
| Largest generated Virtual TS | 15,401B | 14,414B |
| Total profile wall time      | 1.88s   | 668ms   |
| Corsa diagnostics phase      | 1.67s   | 482ms   |
| Corsa CLI parse              | n/a     | 10.41ms |

The Rust-side `virtual project` phase — per-file SFC parse, Croquis analysis,
Virtual TS generation, and import rewriting — is fanned across rayon's thread
pool inside `VirtualProject::register_paths`. Each `.vue` file is independent
once the workspace options are resolved, so a single batch parallelizes
cleanly. On a 1,000-SFC fixture the phase drops from ~71 ms to ~25 ms before
Corsa is even invoked.

### Diagnostics-heavy e2e fixture

`tools/benchmarks/scripts/check.ts` also measures the `tests/_fixtures/_git/npmx.dev` app when the fixture is present. This catches the diagnostics mapping path on a real application fixture:

| Fixture      | Source SFC files | Virtual files | Diagnostics | Vize canon |
| ------------ | ---------------- | ------------- | ----------- | ---------- |
| npmx.dev app | 134              | 226           | 1,053       | 1.94s      |

The current profile for this fixture keeps CLI diagnostic parsing at ~7ms. Most time is now in the Corsa CLI command itself. Hoisting framework auto-import stubs into one ambient file also reduced the largest generated Virtual TS file from about 275KB to 144KB.

<!-- benchmark:vite:start -->

## Benchmark: Vite Plugin

One committed artifact supplies the README and every locale. File counts are stated per row.

| Runner                                   | Measured                 | Runs | Warmups |
| ---------------------------------------- | ------------------------ | ---- | ------- |
| `blacksmith-32vcpu-ubuntu-2404` (32 CPU) | 2026-12-02T06:51:16.091Z | 3    | 1       |

[Actions](https://github.com/ubugeeei-prod/vize/actions/runs/46826004440) · [70da12bb7dab](https://github.com/ubugeeei-prod/vize/commit/70da12bb7dab271730fe5bc73c29bcc37d0edbc7) · [JSON](https://github.com/ubugeeei-prod/vize/blob/main/tools/benchmarks/results/tool-benchmark-latest.json)

Files: **1,000**.

|                                                 | @vitejs/plugin-vue | @vizejs/vite-plugin | Speedup  |
| ----------------------------------------------- | ------------------ | ------------------- | -------- |
| Vite build                                      | 1.27s              | 473.3ms             | **2.7x** |
| Vite dev: server start                          | 115.4ms            | 101.6ms             | 1.1x     |
| Vite dev: first load, client                    | 879.4ms            | 438.2ms             | 2.0x     |
| Vite dev: first load, ssr                       | 619.1ms            | 317.4ms             | 2.0x     |
| Vite dev: component edit, hot-update hooks      | 6.5ms              | 33.3ms              | 0.20x    |
| Vite dev: component edit served, client + ssr   | 4.3ms              | 2.7ms               | 1.6x     |
| Vite dev: shared type edit, hot-update hooks    | 3.5ms              | 26.0ms              | 0.14x    |
| Vite dev: shared type edit served, client + ssr | 977.7ms            | 444.9ms             | 2.2x     |

[Full methodology and evidence](./performance-blacksmith.md)

<!-- benchmark:vite:end -->

The figure published here until then — `957ms` / `479ms` / `2.0x` — came from `tools/benchmarks/scripts/vite.ts` before #3392, which timed Vize with a warm persistent pre-compile cache left behind by its own warmup while `@vitejs/plugin-vue` compiled from scratch. That harness now reports separate cold and warm rows on the machine it runs on, so it produces a local diagnostic, not a publishable speedup; use `vp run --workspace-root bench:vite` to compare a change against itself, not to source a number for this page.
