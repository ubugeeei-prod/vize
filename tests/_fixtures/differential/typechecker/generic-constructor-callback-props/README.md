# Inline callback props of generic constructor components

TypeScript infers from the last construct signature with its type parameters
erased, so an inline callback prop was checked against
`format: (value: unknown) => string`. vue-tsc types it from the instance that
the bound props construct.

The fixture checks callbacks of an overloaded constructor, of a lone generic
constructor, of an object item type, under `v-if` and in a `v-for`, with a
wrong member, a wrong return and a correlated return. The diagnostics are the
ones vue-tsc 3.3.14 reports on the same file.

`Factory.vue` retains the original callback-and-listener reproduction from
#14053: camel and kebab listeners keep their inferred payloads while inline
callbacks read the bound props. Both native TypeScript and vue-tsc 3.3.14
report the same eight messages, codes and authored positions across the two files.
Missing-prop diagnostics without a callback remain separate work under #14053.
