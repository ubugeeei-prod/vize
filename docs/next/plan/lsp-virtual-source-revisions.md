# Current source revisions for virtual documents

Protected queue Check [47365324550](https://github.com/ubugeeei-prod/vize/actions/runs/47365324550)
exposed a stale reply in the existing `lsp-art-shared-references` test. After an
unsaved version-2 edit inserted a line and removed a footer occurrence, the
request still returned the five version-1 reference locations rather than the
four current locations. The original request sequence and complete expectations
are retained; no diagnostic wait or retry is added.

`didChange` stores the new document and marks its production pending before
awaiting project configuration. A request can overtake that await. The old
virtual-document cache returned any existing entry before checking pending work,
so current source text could be paired with the previous revision's mappings.

Each cached snapshot now retains its producing document revision beside the
existing Arc. A short current-document guard binds the cache lookup to that
owner; an older entry is a miss. The existing pending producer can generate the
current snapshot, and a consumed or refused claim cannot authorize an old Arc.
Every SFC, art, JSX and standalone producer carries its initial source revision
through publication and removal. A stale producer cannot replace newer facts or
their import edges.

Explicit unopened source remains supported. Its short mutation holds a vacant
document-entry lease, preventing an open from racing an unowned publication or
removal. Once an owner closes, a fresh explicit unopened source can replace its
dead cache. Dependency parsing and package resolution occur before the guarded
import-index commit, so no parser, recursive document lookup or await runs while
the source guard is held.

Deterministic Rust controls retain the complete current projections for warm art
and ordinary SFCs with LF/CRLF and unsaved shared-script changes; an independent
fresh state supplies each expected projection. They also cover consumed claims
in isolated project states, foreign/reopened owners with equal version and
bytes, stale producers, and unowned sources before and after open/close. Warm
reads retain the same Arc and perform no descriptor lookup or parse. The prior
RED/BLUE lock regression retains all assertions; its simulated edit now updates
the actual document store before producing BLUE.

The shared LSP manifest also pins the original `.art` input, the unsaved edit,
and six complete ordered reference responses. Its source executor warms both
foreign and target projections, sends the edit immediately before references,
and checks declaration inclusion, shifted UTF-16 ranges, removal, and foreign
owner isolation. All eight RPC replies and the source-built raw session are
retained. The initial-document adapter reports this transition unsupported;
the fixture grants no generic native parity credit.

On 64-bit targets, the compact revision adds eight bytes per cache entry and no extra allocation.
Warm reads add one current-source lookup and an integer comparison. Functional
and comparative LSP runtime qualification is required before merge; no speed or
zero-memory-delta claim follows from source inspection.
