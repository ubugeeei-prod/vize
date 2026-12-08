# CSS v-bind target history

The original CSS v-bind fix, `e9586daff99ae43ff1e3621829f63e647181a3f1`
(#583), requires generated CSS custom properties to agree with the properties
injected into the component's setup code. The authored expression `height +
'px'` must preserve its inner quotes; the second expression is `color`.

The current compiler-history cohort already pins the complete DOM development,
DOM production and SSR development Results for that same source. Those three
fixtures and their raw expected packets remain unchanged. This slice adds the
missing complete public Results for Vapor development, Vapor production and
SSR production, using the original source, filename and options. Only the target
changes. The existing SSR development registration is also checked to differ
from the DOM development registration only in target and its case ID.

Each of the six target/mode combinations requires two exactly equal complete
observations. Independent assertions check the two CSS property references,
their corresponding setup expressions, the selected backend's CSS hook and
rendering entry, SSR's matching style-property keys, and both literal setup
bindings. The module facts come from the existing OXC parser, with complete
ordered property/expression vectors and explicit refusal controls for decoys,
duplicate hooks, computed/spread properties and unsupported module shapes. Empty errors and warnings are required before comparing the complete
packet. All output fields remain in the oracle, including nullable map,
CSS, bindings, macro artifacts and dependencies.

The three new packets were captured from unchanged legacy production source at
`36c9568ff177aa4862ac02fb8e77774f1b9f402c`, using a fresh isolated local Cargo
target, Rust 1.100.0 and its ordinary test profile on aarch64 macOS. The entire
existing 1,810-case compiler-history cohort, the merged wildcard-target checks
and the new six-combination check pass locally. Hosted exact-head CI and the
protected merge queue remain required for publication.

This is bounded legacy regression evidence for #6880. It does not complete the
whole-fix review, verify bundler behavior or mounted updates, or grant native
compiler acceptance. No production source, original snapshot, history status,
output budget or performance measurement window changes.
