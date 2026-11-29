# Generic constructor factories and bound listeners

`cases.json` pins the diagnostics Vize reports for these files.
`tests/_fixtures/tooling/bound-constructor-factory-vue-oracle.json` keeps the
vue-tsc 3.3.14 packet for the same sources.

Every listener line with bound props reports exactly what vue-tsc reports:
known listener props, constrained literals, both emits-only intersection
orders, and generic callbacks. Three differences remain, and the published
Vize 0.812.0 reports them the same way, so they are not listener-payload
behavior:

- `Callback.vue` 12 and 13: the canonical props call still types the
  `:format` callback from the constructor's erased props, so `value` is
  `unknown` (TS18046). vue-tsc infers `T` there.
- `Intersection.vue` 25 and `Literal.vue` 15: a use without props reports
  the missing required prop against `$ComponentCheckProps`, and its listener
  has no bound props to infer a payload from. vue-tsc reports the missing prop
  against its own props type and the `unknown` or `string | number` payload.
