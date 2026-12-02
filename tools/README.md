# D/S/Q source-only performance driver

This is source preparation for B629/C5452 under proposal SHA256
`16aba3f7b552f08f518a31556da182ba5bb336c4c81203e819dddcd3c2fee5f4`.
No native build, performance request, Valgrind run, Actions dispatch, or product
qualification has been executed by these tools. Synthetic tests are not data.

`launcher.mts` defaults to `--verify-only`. It checks frozen physical file hashes
and the closed manifest schema, with no subprocesses or writes. That mode does
not claim to have authenticated Git ancestry, built binaries, host identity,
resolved dependency features, or measurement execution. The runtime branch
requires explicit `--execute --approval /absolute/receipt.json` and is blocked
by `ROOT_APPROVED_RUNTIME_RECEIPT_SHA256 = null` before commands or mutations.

## Deliberately unresolved activation seam

An approval receipt cannot both hash a manifest which pins this launcher and
have its own hash inserted into that same launcher without a hash cycle. The
null gate is intentional. Root directed that a separately reviewed tiny
authorization launcher, outside this frozen measured closure, will resolve
activation later. No key/signature scheme, hash normalization, omitted tool
hash, manufactured receipt or source rewrite is introduced here. The current
CLI receipt parser documents and validates the intended receipt contract but
does not authorize any runtime. A root-reviewed activation successor is needed.

## Common Rust wire

Every JSON line has schema `vize.l3-owner-perf.v1`. Each process emits one closed
header, then exactly case/sample pairs in frozen manifest order:

```text
process: schema,type='process',mode,allocator,packet,cells_count,instrumented
case:    schema,type='case',packet,cell_id,input,input_sha256,options,
         options_sha256,work,work_sha256
sample:  schema,type='sample',packet,cell_id,ordinal=0,repetitions,mode,
         wire,wire_sha256,metric
```

All input/options/work/wire hashes cover recursively key-sorted, lossless JSON.
Numbers must be safe integers. UTF8 key ordering matches Rust, including astral
keys; lone UTF16 surrogates are rejected. Arrays preserve authored order; optional fields
remain explicit. Wire schemas are closed recursive objects, tuples, typed
arrays/maps, nullable fields or tagged variants; there is no wildcard shape.
Named recursive definitions/ref leaves and closed primitive enums are supported
with bounds of 512 schema/value depth and 2,000,000 visits per validation.
Manifest schemas/assertions are owning source input, never learned from a
candidate result. Full wire equality across every side, phase and repeat is
required. The new D adapter emits full bytes and is an explicit proposal
successor to the old metadata-only example; it has no silent equivalence claim.

`work = {stable,identity_receipt}` is complete separate replay evidence. Stable
fields are compared within each source across all modes/repeats and checked
against explicit per-side assertions. Nonhost identity receipts are exactly
`{kind:'none'}`. Host receipts retain all raw snapshot revisions, versions and
source strings. Typed checks enforce first-seen revision ranks, increasing new
revisions, nondecreasing editor versions, exact version deltas, actual Arc
relations and ok/Superseded outcomes, then compare the full normalized contract.
Raw numbers are never discarded or byte-compared across independent processes.
Actual host internal pass counts remain unavailable; an independent resident
replay is labelled as such. Each cell carries separate acceptance/hold fields.
Metric validation cannot clear an observational native-participation hold.

Metric fields are exact:

```text
time:        window='<scope>-with-drop', elapsed_ns
observe:     window='<scope>-return', alloc_calls,
             peak_bytes_over_start, live_bytes_over_start
instruction: window='<scope>-return', id
```

Scopes are `whole-request` or the separately declared
`prepared-compact-lookup`. Real allocation calls/peak are nonnegative; retained
live delta is signed, including genuine releases. Lookup may allocate zero.
Time includes declared output/resource destruction; observe/Ir stop at return.
Full time wire is an untimed post-sample validation, not the destroyed returns.

## Manifest and physical custody

`manifest.mts` exports the exact typed, closed manifest parser. It requires
source/tree/patch/proposal refs, all five source lockfiles per side, owning
release profiles, actual harness/parser/SourceSnapshot owner files, all external
source/tool/manifest/lock pins, exactly D12/S20/Q50 ordered cells and twelve
separate packet/source/native-instruction recipes. Each cell pins repetitions,
scope, source/options JSON, complete wire/work shapes, semantic assertions,
normalized identity contract and acceptance hold state. Recipes pin real root
artifact features and full source-specific Cargo metadata graphs. D/S cannot
activate Q; candidate Q alone may activate the genuine old reference feature.

Baseline/candidate manifest and lock variants are explicit reviewed inputs.
The launcher stages byte-identical Rust/assets at the fixed physical package
directory `/tmp/l3-owner-build/package`, selected variants as its Cargo.toml and
Cargo.lock, and a build-only source alias to the verified immutable checkout.
It never changes a product checkout. Twelve target directories and retained
ELF64 binary hashes prevent unqualified artifact reuse. Root release opts,
Cargo JSON target/source/package identity, features and effective profile are
validated. Metadata graphs are pinned separately, not asserted equal B/C.
Only enumerated typed physical-path fields and local package IDs are projected
using recorded source/package/CargoHome/target roots and the fixed build aliases.
All other graph fields, features, versions, cfgs, edges and authored metadata
remain exact. Full raw metadata stdout, stderr (including warnings), status and
preparation receipts remain pinned. Local Darwin preparation is not Linux build
or measurement evidence; actual runtime metadata must independently match.
Cargo source/manifest realpaths, lock and source hashes are retained before and
after. Unlisted Cargo config, inherited flags/wrappers and stale output roots
are rejected. All builds finish before measurements.

Raw per-process receipt files are authoritative and indexed with byte lengths
and hashes. The pure validator consumes them lazily and retains complete wire/
stable-work hashes plus metrics, avoiding a giant aggregate stdout JSON string.

`prepare-manifest.mts --draft /abs/draft.json --driver /abs/capsule --index
/abs/index.json` is a file-only merger, with no process launches. Its index is
`{schema:'vize.l3-owner-perf-metadata-inputs.v1',preparations:[relative paths]}`.
It independently reads all three frozen literal cell catalogues and their
source-derived policy files; it never learns a schema from output. Every
metadata input must have exit0, the exact offline metadata argv, complete raw
receipts, matching source/feature/root-node identities and the exact selected
external lock hash. `--partial` emits a different preparation-only schema with
missing metadata and runtime-tool-identity lists. Honest unavailable Linux
binary identities are preserved as `{kind:'unavailable',reason:...}` and cannot
pass the strict executable manifest parser. No zero hashes or Darwin binary
identities stand in for missing Linux receipts. Final recipe/source/identity
review remains required even if all preparation graphs are present.

Runtime records actual Rust/Cargo/Valgrind binaries/versions, kernel/libc,
CPU/affinity, complete tracked source inventories and pre/post physical file
hashes. It saves command intent, raw stdout/stderr bytes and status before
parsing, including failed prefixes. Raw buffers and structured OS completion/
hash/length receipts are saved before all UTF8 conversion. Decoded streams have
a frozen 16MiB cap; child buffers have a 64MiB cap. Invalid UTF8, oversize,
buffer-limit and timeout outcomes remain refusals with their raw prefixes and
original OS status retained. Replacement text cannot become an accepted row.
Measurement receipts retain complete raw
Callgrind dumps before validation. Nonzero exit/signal/unknown cause cannot
become an accepted partial sample. No in-place retry or stale-directory cleanup
exists. Fixed guest path is `/tmp/l3-owner-perf/probe`; argv is `probe D|S|Q mode`.
The guest environment is closed and ordered; labels and binary choice remain
outside it. The existing actual repository Callgrind parsers are imported only
after physical hash verification. Each instrumented process needs one real
64MiB preinit marker, exact unique named positive-Ir dumps and exactly one
zero-Ir termination dump. System allocator observations do not borrow the
repository's separate mimalloc registry budgets or allocator setup validator.

Evidence schema `vize.l3-owner-perf-evidence.v2` explicitly indexes raw dumps by
storage kind, relative path, SHA256 and byte length. Real runtime receipts use
`storage:'indexed'`; inline text is supported for self-contained synthetic
controls. Each complete raw dump is copied and streaming-hashed before any
decode; the authenticated reader verifies one file at a time, bounded at16MiB,
then passes its exact text to the existing parser. Dump bodies are never
aggregated in a receipt JSON string. An actual cap overflow remains a failed
qualification with raw files retained; there is no automatic cap raise/retry.
Every child invocation has a frozen900,000ms timeout, fixed shell-free argv,
and the closed environment. The measured command is taskset's exact CPU pin
followed by `probe <D|S|Q> <time|observe|instruction>` (or the fixed Valgrind
prefix for instruction mode). Timeout/buffer outcomes preserve their original
OS status alongside any independent capture refusal.

## Frozen statistics

Each packet has 31 adjacent B/C pairs and 31 adjacent same-B A1/A2 pairs, 124
time processes plus six allocation and six instruction processes. Across three
packets this is exactly 408 raw process receipts and 82 cells. Seed and frozen
schedule hashes are checked eagerly by pure code; B-first/group-first controls
are balanced 16/15. Every allocation/live/peak and Ir repeat must agree exactly
within source; C must not increase any metric in any cell.

Timing retains all 31 integer batch pairs and unreduced rational C/B values.
The joint82 upper bound is ordered rank25 with tail 942649/2147483648. A positive
median and exact slower sign tail <=1/1640 flags regression. Separate A/A uses
[6th,26th] with two-sided error 412736/2147483648 per cell. A/A may hold support,
never offset, adjust, excuse or set a tolerance for B/C. No outlier removal,
selected retry, baseline subtraction or inter-cell compensation exists.

## Permitted pure checks

```text
VIZE_PERF_PARSER_ROOT=/absolute/reviewed/source node --test tools/controls.test.mts
node <typescript/lib/tsc.js> --noEmit --strict --noUncheckedIndexedAccess \
  --exactOptionalPropertyTypes --allowImportingTsExtensions --noUnusedLocals \
  --noUnusedParameters --target esnext --module nodenext \
  --moduleResolution nodenext --skipLibCheck --types node tools/controls.test.mts
```

These checks execute no Cargo/native request, Callgrind process or measurement.
Final frozen case schemas, source/feature/lock graphs, driver review, explicit
authorization and fresh real execution remain required. This is neither broad
query/native acceptance nor merge readiness.
