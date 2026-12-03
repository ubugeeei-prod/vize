# Supported-root JSX witness source contract

This is an observation/retention API, not an admission API. No campaign, native
load, Rust build or performance observation has executed. Final source/locks,
supplier, actual public packets, cache policy and root execution review remain
HOLD. The separate 17-endpoint proposal does not become executable through this
filesystem adapter.

## Existing owners, unchanged

`cache-witness.ts` consumes `RetentionStore.output`, `RetentionStore.put` and
`BlobReference` from the existing `../cache-campaign-retention.ts`. That store
hashes and retains the same supplied buffer, accepts 0B data, and preserves new
bytes under a refusal path if an existing content-addressed slot is corrupt.
`verifyBlob` remains available for the caller's retained-data validation. The
old `retainWitnessManifest` is specific to the old `CacheWitness` type; this
adapter does not cast its new manifest into that type or change the kernel.

The old `cacheWitness` filters `.tsbuildinfo` names and skips other files;
`stableReceipts` requires nonempty typechecker receipts/build info. Neither is
JSX admission. All 75 kernel files and six common supplier files remain pinned
by the existing source inventory controls.

At `f1ca9a681503face108cc984af92d300e19bfd84`, the owning
`crates/vize_vitrine/src/napi/jsx.rs::compile_jsx_impl` creates a fresh allocator,
calls the JSX compiler, and materializes code/maps/styles/diagnostics. That API
exposes no cache/session option. The parent's bounded JSX/frontend search found
no persistent-filesystem API there. These are limited source facts: they do not
prove no transitive backend, L0, profiler, native-loader, HOME, OS or other I/O.
Only the declared physical supported roots are witnessed here. No synthetic
native/compiler cache receipt is created, inside or outside those roots.

## API and extent

`observeJsxCacheRoot(cache: ObservationCache, store: RetentionStore, phase)`
requires an existing physical root and cwd plus the exact lifecycle environment:
`VIZE_CANON_CACHE_ROOT=root/canon`, `XDG_CACHE_HOME=root/xdg` and all three
temporary variables pointing at `root/tmp`. The root must be physically outside
the invocation cwd. The retention owner must exist physically outside the root;
any existing blob/refusal parent must be physical and free of symlinks, and its
planned storage subtree must stay outside the observed root. These are current-data checks, not an
original-allocation, native-origin or group-closure certificate.

The API returns a `RetainedJsxCacheObservation` only for a complete current read
and retention. The typed manifest has observer provenance, exact root/env/phase,
all entries, raw byte-name segments encoded as base64, filesystem metadata and
retained blob references. Its encoded Buffer is retained through the existing
store outside the root. It does not supply native calls, loader identity,
semantic packets, timing, cache-hit evidence or a qualification verdict.

Invalidity throws `InvalidJsxCacheWitness` **after attempted retention**, carrying
the explicit invalid observation and actual manifest reference. A failed
manifest write has `manifest: null` and an explicit error, never an invented
reference. Final manifest-retention failures live in a separate
`manifestRetentionErrors` field outside the already serialized filesystem
witness. A retained manifest and `observation.witness` describe the same read
snapshot; a later storage error cannot rewrite either byte object. There is no
retry or re-encoding to disguise the failure. An unsafe retention owner is
rejected before writing into it. The
caller must not catch invalidity and return success to a lifecycle callback.
The API has no cleanup operation.

## Full-root traversal

The single iterative traversal uses `lstat` on every observed directory/file/link
and does not skip names, extensions, hidden entries or unknown files. `readdir`
and `readlink` use `encoding: "buffer"`; child filesystem paths concatenate the
actual parent/name Buffers. No UTF-8 decode/re-encode constructs those paths.
Each regular file's actual read Buffer goes unchanged through `store.put` before
its validity is decided, including unknown and 0B files. Link text is retained
the same way, without following the link. The outside observer manifest retains
directory and special-entry metadata; it is not a compiler-created cache file.

Regular files open with `O_NOFOLLOW` and `O_NONBLOCK`, verify the opened object is
a regular file before reading, and compare before/after path and descriptor
device/inode/mode/link-count/size/mtime/ctime plus observed byte length. Hardlink
`nlink > 1` retains actual file bytes and invalidates the observation because an
external alias cannot be excluded. Directories compare their before/after
metadata and byte-name lists. Links, special files, missing entries, read/race
or retention failures invalidate the observation; special devices/sockets/FIFOs
are not read. There is no favorable rescan, retry or type-specific exemption.

This is not an atomic filesystem snapshot or a security-isolation proof.
The future caller must establish actual pre-launch quiescence and owned-group
closure before post-payload traversal. Observed race detection does not establish
that no unobserved writer exists. Invalid roots stay preserved by the existing
failure-aware lifecycle and original failure archive.

## Empty roots and caller obligations

A genuinely existing root containing only its observed directories can have a
complete no-file manifest. A missing root cannot. An empty after-manifest is an
observed result, never inferred statelessness or an absent-evidence success.
Unexpected regular bytes remain fully retained; no typechecker-format parser or
stable-receipt rule substitutes for them.

Even after this API returns a complete read, the future caller must finish full
native/packet/call-count admission and actual group closure **before** returning
success from `withRetainedObservationCache` and permitting deletion. Require
the nonzero 15 rows × 1551 real calls, complete expected public packets, actual
normal-wrapper loaded path/hash/build token, and final owned-group evidence.
Bind the witnessed root/environment to the actual recorded child environment;
an unused observer-created root is not compiler cache evidence.
Source snapshot validity supplies none of those. Async phases use the existing
persistent-cache ledger rather than a Promise callback in the synchronous
lifecycle. No cache-root cleanup, timing or observer framework is added here.

The finite filesystem controls exercise real temporary roots/files plus explicit
virtual read-failure/special-entry/undecodable-name responses. The byte-name
control is virtual because APFS rejects undecodable filename bytes. These are
source controls, not actual Linux-native or performance qualification.
