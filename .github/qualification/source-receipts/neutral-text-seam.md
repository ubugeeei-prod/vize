# Neutral cooked-text seam over L3 production

Source checkpoint reviewed: unpublished L3 production `16ef9f5c2d`.
Source only; no Rust execution or runtime dispatch is authorized by this record.

## Consumer boundary

- L0 owns `JsStringValue::{Utf8, Utf16}`.
- L2 owns the opaque complete text artifact, sparse rows, `AttributeText`, and
  rooted `AttributeRoot -> RegionRef -> OpRef -> HeaderRef -> AttributeSlot`.
  All constructors/fields that confer completeness are private to L2.
- Grammar owners below L3 supply semantic values. Original parse/source custody
  remains a separate private source-factory contract; an explicit semantic IR
  builder is not original-source authority.
- L3 imports only L0/L2 types. The current static eligibility classifier does
  not read attribute values, only names and retained binding constants, so no
  cooked-value import or special case is needed there.
- `PreparedDom` may consume the neutral rooted view and ordinary immutable
  artifact metadata. It must not infer completeness from `Lowered`, a sparse
  table, runtime-class flags, source kind, or absence of changed rows.

## Construction hook

Use a new closed semantic construction facade inside L2 over the existing
private `artifact::Builder` machinery. The existing hooks are
`Builder::children`, `Builder::close`, and `ElementAllocation::original` /
`matches_storage`. They know the actual frame, minted id, final owner and final
header allocation. Add equivalent private component/model/outlet allocation
receipts only as each family is implemented.

The facade owns its inner ordinary Builder. It exposes semantic header pushes
and child-factory callbacks, never an inner `RegionBuilder`, raw child Region,
binding Vec, ComponentDef or finished arbitrary L2Template. Header preparation
owns the raw Vec and receipt together until the actual normal close attaches
them. Semantic child scopes cannot call an ordinary raw-header constructor.

A scoped construction entry can create a fresh nonzero stack RootBrand and
lend it to every semantic scope. Header receipts borrow that brand, separately
from the facade's mutable borrow, so no per-root heap brand is necessary.
Cross-root or duplicate attachment fails. Pending headers, interrupted nested
callbacks and unclosed frames poison publication, following the existing
Builder's unwind/frame rules.

The finish operation consumes ONLY this facade's own private completed root and
ledger. There is no `finish_component(ComponentDef)`, generic root-and-rows seal,
or public complete conversion from mutable parts. This is the inductive reason
an omitted identity header cannot enter a published complete root. It requires
no second root walk, all-header membership index, or allocation for unchanged
attribute values. The ordinary Builder remains the compatibility path and
does not start tracking semantic text.

## Moving through mandatory preparation

Moving neutral completeness to L2 exposes a real transport constraint:
L1-to-L2 cannot unpack private complete parts, mutate an ordinary Lowered, and
reattach a saved receipt afterward. A callback that accepts mutable Parts and
returns another owner is not a proof-preserving transport.

Keep the L2 complete artifact opaque and owned. A lower conversion context may
hold it with allocator/policy/diagnostic channels and expose neutral immutable
views. The header-preserving `v-slot` and `v-model` implementations already read
root/tables and mutate only diagnostics/provenance; factor their existing bodies
onto those separate channels for a closed mandatory entry. Do not move optional
L3 analysis or its TransformProfile into the lower crate.

Legacy normalization genuinely rewrites bindings and rekeys projected facts.
Until it transfers every affected semantic receipt, it cannot preserve this
certificate. Report that family unavailable or explicitly discard proof into
the existing compatibility owner. Do not relabel that result complete.

## Isolated integration patch

After the closed L2 kernel is implemented and reviewed, adapt the upper emitter
core to a private borrowed neutral input view (root, immutable side tables,
source, allocator, diagnostics and genuine count). A complete constructor also
holds the L2 AttributeRoot borrow from that same opaque owner; static analysis
must refer to its exact root/count. This input view carries no raw input kind.

Both plain and complete preparation may feed the common emitter, but only the
complete branch offers authenticated AttributeSlots. Plain preparation keeps
the existing compatibility semantics and never manufactures an identity row.
This adapter is a separate reviewable patch over L3 production; the ordinary
PreparedDom boundary must not acquire an upward dependency in L3.

Both JSX bridges consume the same closed complete owner before preparation.
Neither repacks public Parts, calls from_component on a raw component, or
restores a dropped certificate. Projected outlet/model/branch/loop sites need
their own actual publication receipts. An unimplemented projected channel is
unavailable, not identity. Completed numeric-entity errors remain typed compiler
diagnostics, separate from unsupported/compatibility selection.

## Required source controls

- Complete finish cannot accept an arbitrary root or raw nested/model payload.
- An unobserved identity-only header cannot be injected before publication.
- Foreign root, equal/cloned Attribute, detached row and dropped certificate
  cannot create an authenticated value or prepared complete product.
- Owner mutation, removal and same-slot reuse fail while rooted views survive;
  releasing every view before conversion has a matching positive control.
- Empty roots are distinguished by actual nonzero owner storage and live borrow,
  never by their possibly shared empty attribute/op buffer addresses.
- A valid unchanged value and a changed UTF16 value are read through the actual
  original slot without a membership walk; projected unavailability stays exact.

Actual compiler diagnostics and physical positive/negative execution remain
qualification requirements. This record supplies no runtime/native/performance
credit and authorizes no frozen-PR mutation or dispatch.
