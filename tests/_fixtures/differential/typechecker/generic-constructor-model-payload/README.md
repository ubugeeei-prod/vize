# Payloads of generic constructor components

piyota ([piyota6](https://github.com/piyota6)) reported
[`update:modelValue` payloads of a generic constructor intersection typed as `unknown`](https://github.com/ubugeeei-prod/vize/issues/13856),
as Vuetify's generic components (`VChipGroup` with a `string[]` model) are typed.

TypeScript infers from the last construct signature of such a type with its
type parameters erased, so the listener read `Props<unknown>`. vue-tsc
constructs the component with the bound props instead, which infers `T` from
them. `App.vue` checks `$props` listeners for both spellings and under `v-if`,
a lone generic constructor without `$emit`, and a non-generic constructor.
`Emits.vue` checks `$emit` payloads of a lone generic constructor (the upstream
`events` shape) and of both intersection orders, a declared listener prop that
takes precedence over `$emit`, a contextually typed callback prop, a required
listener prop that selects the overload, and two listeners of one event.

The diagnostics are the ones vue-tsc 3.3.14 reports on the same files.
