# Generic constructor factories and bound listeners

`cases.json` requires the complete thirteen-diagnostic Vize packet: eleven
wrong-listener payload errors and both primary missing-required-prop errors,
with their full messages and authored starts. All valid callbacks must be
clean. `stock-vue-tsc-cases.json` retains the original pinned Vue-TSC 3.3.14 /
TypeScript 6.0.3 / Vue 3.5.46 fifteen-diagnostic oracle byte for byte.

The two extra stock diagnostics are secondary listener-body cascades on the
already-invalid missing-required tags at `Intersection.vue` 25 and
`Literal.vue` 15. Vize reports the primary errors through its existing
`$ComponentCheckProps` contract, with its own complete messages. The no-valued
prop inference branch and shared listener helpers are unchanged from before
13954. The source proof and actual old-source packet are separate evidence;
this does not assert an observed pre-13954 native run or a published-package
replay. No runtime diagnostic filter or general missing-prop waiver is used.

`Multiline.vue` is a positive two-listener control: every listener of one
usage must agree on whether the shared inference value is a scalar or a pair.

The candidate separately repairs the canonical callback context that caused
`Callback.vue` 12/13 to report TS18046. Fresh native execution must prove these
positives remain clean. Historical old-runtime snapshots and foreign oracle
records remain historical; they do not qualify the new constructor witness.

An otherwise-valid listener-only constrained constructor with an optional
value still has a separate unresolved inference gap. It is not waived or
claimed fixed here. No full C4, alpha, default-path, performance or release
qualification follows from this fixture alone.
