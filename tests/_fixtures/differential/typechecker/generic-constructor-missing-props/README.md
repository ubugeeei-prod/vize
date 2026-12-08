# Whole-props checks of generic constructor components

TypeScript infers from the last construct signature with its type parameters
erased, so the whole-props check of `<Pair value="text" />` reported the
missing `other` against `{ value: unknown; other: unknown; }`, and
`<Pair value="text" :other="1" />` passed: `other: unknown` accepts `1`.
vue-tsc checks the props against the `$props` of the instance that
`new Pair({ ... })` constructs.

The fixture covers an overloaded and a lone generic constructor, a constrained
one, a two-prop correlation under `v-if` and in a `v-for`, a non-generic
constructor and a generic SFC. Against vue-tsc 3.3.14 (TypeScript 6.0.3,
Vue 3.5.46) on the same files every diagnostic has the same code, position and
bound payload. Two differences remain, both shared with every component:

- The whole-props message names Vize's check target,
  `$ComponentCheckProps<{ value: string; other: string; }, Record<string, unknown>>`,
  where vue-tsc prints `{ value: string; other: string; } & Record<string, unknown>`,
  and an authored listener reads `never`, not `any`. A non-generic constructor
  (`<Plain />`) prints the same way. `vize check` replaces these messages with
  `Missing required prop \`other\`.`
- A listener-only usage of a generic constructor (`<Over @fooBar="..." />`)
  has no prop to infer from. vue-tsc then also reports the listener body
  against `unknown`; Vize reports only the missing prop.
