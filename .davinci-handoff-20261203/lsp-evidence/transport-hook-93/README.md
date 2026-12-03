# Isolated byte copies and precise spawn intent

Source-only child `93b52c6641d0b9589621a71ba61d0df3ecfe5a11`, tree
`44cfc91235ebb29af43a50f22ec9d882fdc7b887`, directly on held/unrun
`a95ba15433179195eda7cffe67012011c7212158`. Local branch:
`test/lsp-private-buffer-spawn-clock-20261203`. Neither source was published,
built or applied to any runtime. No product, native backend or LSP was launched.
Git metadata composition used a separate index; the old own worktree remains clean.

The patch is `5a975b8fde0ff6768b3c90dce2e1cfa48c4c8457a15d9c185d9cd67dba340e27`;
inverse `8fc606d9e38ae7e583f8de7fb0ee117cf5eae89862fd72aac2f63ac1d6158aa2`
restores the complete a95 parent tree. The complete847→93 patch still touches
only the same3 TypeScript paths and no Rust, compiler configuration or lock.
The frozen33 production source and first144-row LSP assignment are untouched.

Every exposed Buffer now owns a brand-new exact-size ArrayBuffer. A callback can
mutate its entire backing storage without touching original pooled buffers or
another observed chunk. Controls check byteOffset0/backing-length equality before
mutating the entire backing buffer, and assert original listeners' bytes and empty
fault state. The previous view-only Buffer.fill control was insufficient.

The original runtime provider/env/options evaluation now happens before the
observation callback. A separate `spawnIntentNs` is captured after that callback,
immediately before `spawn(command,args,options)`, with only already evaluated
identifiers as arguments. The later spawned callback receives that exact value
plus a separate delivery clock. Use `spawned.spawnIntentNs→closed.ns` for the
prospective Node-before-spawn-invocation→actual-stdio-close metric. The earlier
beforeSpawn callback timestamp is pre-hook setup evidence and is excluded.
This is not a kernel-exclusive process lifetime. Client clock scope remains
attempted-frame dispatch, including observation/original capture work before the
real write; it is not a write syscall/completion clock. No already measured data
was relabeled: neither source has any product measurements.

All17 local simulated controls pass with zero skipped tests; strict TypeScript7
and deny-warning lint pass. They include native ChildProcess/all-pipe spawn
**type** compatibility without calling spawn, whole-backing mutation, distinct
stores per chunk, precise intent propagation, missing/future clock refusal, original
event continuation, error identity, bounded faults and async-observer refusal.
Local execution is Node25.8.1/macOS and grants no hostedNode24/Linux/native proof.
The actual session-process dependency-graph typecheck remains pending.

The optional hook still receives only readonly identity/exit snapshots and private
bytes. It adds no requests/retries/waits/child-handle/stdin/kill capability. Full FD
logging, request-outcome and original polling reconciliation, semantic comparator,
physical cache/source/link readers, runtime overlay custody and workflow are not
implemented by this helper. The future runtime must keep descriptors open until
the original audit settles and reject all hook faults. It must refuse the existing
VIZE_LSP_CURRENT_BASELINE observer so its330s default sampler cannot interfere.

Any common test overlay must be applied only after genuine production builds,
with actual tracked/untracked diff bytes and full inverse retained; it must never
be described as a clean production tree. Final merged central14322 source-pair
admission and root's whole executable review remain required. No Rust build,
network, push, Actions dispatch, runtime overlay or performance credit is granted.
`rootGO=false`, `performanceQualified=false`; all9 old holds remain unchanged.
