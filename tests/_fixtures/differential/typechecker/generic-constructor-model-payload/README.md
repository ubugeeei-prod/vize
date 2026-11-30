# Payloads of generic constructor components

piyota ([piyota6](https://github.com/piyota6)) reported
[`update:modelValue` payloads of a generic constructor intersection typed as `unknown`](https://github.com/ubugeeei-prod/vize/issues/13856),
as Vuetify's generic components (`VChipGroup` with a `string[]` model) are typed.

TypeScript infers from the last construct signature of such a type with its
type parameters erased, so the listener read `Props<unknown>`. vue-tsc
constructs the component with the bound props instead, which infers `T` from
them. `App.vue` checks `$props` listeners for both spellings and under `v-if`,
and a non-generic constructor. `Emits.vue` checks `$emit` payloads of an
intersection, a declared listener prop that takes precedence over `$emit`, a
required listener prop, two listeners of one event, and that a lone generic
constructor (the upstream `events` shape) and its contextually typed callback
keep their own inference.

`Callbacks.vue` checks that arrow, `function`, conditional, named, asserted and
nested callback props beside the bound value leave the payload as it is: each
accepts the bound type and rejects another.

The diagnostics are the ones vue-tsc 3.3.14 reports on the same files.
