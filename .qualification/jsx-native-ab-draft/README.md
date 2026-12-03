# JSX normal-native A/B source draft

Execution is **HOLD**. This adds source registration, historical custody, and an
opt-in normal release-build observation hook. It does not execute a compiler,
load an addon, qualify functionality, or establish a performance result. Final
base/head commits, trees, four lock hashes, public preflight packets, cache
witness policy, and statistical registration remain unfilled in `protocol.ts`.
The actual central merged source and `.19` dependency composition must be frozen
by the root reviewer first. The inspected `84748875` source is not a substitute
for that freeze.

## Existing lifecycle, unchanged

`kernel-inventory.json` pins all 75 original `.qualification` files from
`3feac3de4fd045eb1d2427fccdd0b8aa730547fa`. The six supplier files in
`../observer-composition.json` are also unchanged. Reuse their actual code:

| Contract | Existing owner |
| --- | --- |
| FD-backed stdout/stderr and direct outcome before decoding | `../raw-command.ts`, `../retained-process-capture.ts` |
| Owned group, original direct-child deadline, bounded finalization | `../owned-process-group.ts`, `../retained-process-guardian.ts`, `../process-retention-policy.json` |
| One work deadline, no reset at later phases | `../work-budget.ts` |
| New physical cache roots, pending registration, failure preservation and complete archive | `../retained-cache-lifecycle.ts` |
| Same-buffer content custody and blob verification | `../cache-campaign-retention.ts` |

The direct-child wall clock begins immediately before spawn and ends at the
first direct-child-close callback. PID custody fsync overlaps that interval and
is included. Guardian startup, outcome persistence after close, raw reads and
cache snapshots are outside it. No subtraction or alternate favorable timing
is introduced here. Source/build commands also use that kernel when execution
is eventually authorized; this draft does not supply a competing guardian.

`../build-normal.ts` is a CLI-specific `ci-opt` builder, not the normal NAPI
release builder. `../cache-campaign-cache.ts` observes actual `.tsbuildinfo`
bytes; its nonempty typechecker receipt acceptance is not JSX cache evidence.
`verifyNormalBinaries` has a three-image CLI-specific schema, not a NAPI loader
certificate. Those modules stay byte-identical; their unrelated acceptance
rules are not relabeled. Unknown/empty JSX cache bytes and final native supplier
identity still require a reviewed endpoint-specific contract before execution.

`withRetainedObservationCache` requires a synchronous callback and rejects a
Promise. Use it with the existing synchronous native guardian capture; do not
wrap asynchronous `runRawCommand` in that API. An asynchronous build phase can
use the existing `registerPersistentCache` / `finishPersistentCache` ledger with
a physical owned `cache/<role>-build` root registered before work. Its never-
created Cargo target can be a child of that root. Keep it pending/preserved on
failure so `archivePreservedCaches` retains the original full root. No success
cleanup or empty-witness admission is specified until the endpoint-specific
bytes/copy contract is reviewed. This draft makes no kernel changes to bridge
that API distinction.

The 1888-call run `46997111847` established lifecycle evidence but failed the
zero-margin statistical gate. It supplies no performance credit here.

## Original workloads and packets

All source bytes are copied from the original fixture, not reconstructed from
a similar runtime corpus. `workloads.json` retains the exact three sources and
their hashes in original order (`plain`, `mixed`, `slots`), each across
`native-vdom`, `babel-vdom`, `vapor`, `vdom-ssr`, `vapor-ssr`: 15 rows.

The historical files are immutable copies:

| File | Original SHA-256 |
| --- | --- |
| `historical/child-value-profile.rs` | `17af4279aaf194226325c7268def05e67a5f2d545bb5dfde9b160113a641b8c7` |
| `historical/F4.raw.json` | `bce6813137fd397511a9d4b925b06a69b872b805a00ab32736b0aa6b3a874886` |
| `historical/combined-plan.755.json` | `868f2dcf96dfbadf6ca7a23a5f7de5f872e4ed3b9b4be0b45e9b4d162ce7a20f` |
| `historical/two-source-plan.original.json` | `0e26bed80ae86410ea98a1478609e9fb9444d72532956c5c450207f976b27e57` |
| `historical/head-code-packet.json` | `49d1c6f96ede0a7d81f69985f91bf9a9efe4f37cb8ff3ebfac897d455cd24f51` |

F4 retains 15 historical base/head **code hashes**, not full base code bytes.
The located complete historical head packet matches all 15 F4 head hashes.
The complete historical base module packet remains unlocated and unclaimed.
No rebuild has been used to invent it. The only historical approved code deltas
were the mixed and slots VDOM rows in both Native and Babel modes; those are
historical facts, not permission for new packet changes.

The old Rust timed closure created an allocator, called `compile_jsx`, checked
diagnostics and consumed `components.len()`. `module_code()` and packet copying
were outside its timed loop. The prospective normal public NAPI endpoint also
includes code cloning/string conversion, diagnostics/styles conversion and FFI
serialization into JavaScript. It is a **new endpoint**. Historical Rust and
macOS F4 timings will not be pooled with it. The installed CLI build collector
accepts `.vue`/`.tsrx`, not these JSX modules, so translating the sources to force
a CLI workload would change the experiment and is not proposed.

Per row, preserve one initial untimed call, 50 warmups, and three timed batches
of 500: 1551 total calls. Every process performs all 15 rows, or fails with its
partial original packets/status retained. `protocol.ts` proposes six ABBA blocks
with interleaved AA and HH descriptions: 12 AB pairs, six AA, six HH, 48 process
observations. That is 1,080,000 timed and 1,116,720 total workload calls.
The separately registered 20 untimed public correctness calls **per image**
(40 total) are not folded into those counts. `preflight-source.json` pins the
original exact 20 input/options rows and complete original packets/receipt from
the `d8440544139` source. Base must equal all 20 original packets; head uses the
existing 14 exact / 4 Native fatal-suppressed / 2 Native promoted comparator.
Record every complete actual public object, own-key order, and syntax outcome;
preserve raw syntax streams separately. Actual final-image packets remain
pending. Any upstream base difference requires refusal and review, never rebless.

No retry, favorable order choice, dropped row, post hoc control adjustment,
timeout increase, regression margin, or snapshot update is admitted. All code,
maps, diagnostics and scoped styles are retained as full public packets, not
hash-only substitutes. Raw failure packets stay retained before aggregate fail.

The existing statistics module uses per-endpoint alpha `1/240` for a 12-endpoint
family; inheriting it for 15 rows would be invalid. The proposed familywise
alpha is `1/20`: `1/300` per row if there are exactly 15 primary endpoints, or
`1/340` if process wall and RSS also become primary. The root reviewer must
choose the endpoint family and valid fixed-sample test **before any data**.
No inferential acceptance is implemented here. AA/HH remain descriptive and
cannot loosen the zero-regression ratio limit of 1.

## Source-owned normal optimized build observation

Owning recipe: `npm/native/package.json#build` invokes exactly
`node ./scripts/build-local.mts --release`. That owner retains its original
features (`napi,legacy`, with source-default glyph), environment construction,
fresh build token, normal `release` profile and installation. The original
owner bytes are pinned in the custody fixture. No `--locked`, custom profile,
compiler flag, minimal feature build, or CI opt0 substitution is introduced.

The hook is selected only by an explicit source-bound release capture request.
Without that request it returns null and the old `spawnSync` branch receives
its exact original argv/environment/options. The request path is a sibling of
`.artifacts/native`, so the normal owner's output-directory cleanup cannot
delete it. Requests and retained files cannot be overwritten or silently reused.

For the explicitly selected child only, root approved the normal NAPI CLI
`Option.Rest` reporting extension `-- --message-format=json-render-diagnostics`.
`inspected-provider.json` pins the actual installed 3.10.12 CLI, command and
builder source. That owner appends `cargoOptions`, selects normal release and
target, and inherits Cargo stdout/stderr. The exact outer owner argv and derived
argv, reporting rationale and observed outer compiler environment are recorded
separately. The hook does not claim it observed otherwise-hidden inner compiler
environment; the retained pinned provider source owns that derivation. Final
installed supplier hashes and Node 24.14.0 / Rust 1.100.0 toolchain image/version
custody still need review. The actual local invocation wrapper is also copied;
it is not inferred from the package version or aliased command name.

Use distinct immutable physical source checkouts and separate never-created
absolute Cargo targets for A and B. The normal build is invoked once per role
under the original lifecycle/deadline kernel. The hook
uses raw file descriptors, persists direct status/signal/error, and copies both
the attempted target shared library and platform `.node` **before Cargo JSON
decoding or refusal**. It also retains before/after source, all four Cargo locks,
the pnpm lock, owning build source and normal package wrapper closure. A nonzero
child, malformed JSON, image mismatch or changed source preserves attempted
bytes and never yields build admission. Only actual non-fresh Cargo events with
the normal features/profile and equal copied native bytes can yield an
observational build receipt. Raw stream hashing is incremental; JSON decode
keeps the owner's existing 64 MiB bound and any oversized raw files remain
retained for the failure archive.

After the owner performs its unchanged normal installation, the hook copies the
installed `.node` and wrapper again. The prospective campaign must copy the
entire receipt/native/wrapper directory outside the source **before switching
heads**. A separate fresh subprocess then loads that copied normal wrapper and
must prove actual loaded-image path/hash and runtime token equal the retained
Cargo and `.node` images. No optional-package fallback, unverified receipt,
merely matching image name, or borrowed old CI receipt suffices. The source hook
does not load an addon, run public preflights, or claim performance admission.

The finite source tests create explicit fake Git sources/provider files and
fake never-loaded ELF/token buffers. They exercise raw-FD order, direct failure,
malformed output, changed sources/providers and image mismatch. They do not run
Rust, invoke Cargo/NAPI, or validate an actual compiled image. Actual root source
freeze and whole-owner peer review remain required before any build execution.
