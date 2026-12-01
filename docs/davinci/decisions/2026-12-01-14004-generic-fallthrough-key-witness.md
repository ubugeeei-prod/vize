# Shared fallthrough key witness in generic component exports

Issue: [#14004](https://github.com/ubugeeei-prod/vize/issues/14004)

## Decision

A generic SFC's generated export names the keys its fallthrough surface may
add to `__vizeCheck` and `__vizeResolveProps`. That key witness used to be
spelled inline in each signature:

```ts
{ [K in keyof (F) as string extends K ? never : K]?: unknown }
```

It is now one shared helper, read through its only tuple element:

```ts
type $FallthroughKeyWitness<F> = [{ [K in keyof F as string extends K ? never : K]?: unknown }];
// … & $FallthroughKeyWitness<F>[0]
```

The batch preamble, the published SDK globals, the editor helper module and
the declaration helpers (`__vize_helpers.d.ts`) all declare the alias.

## Why

The inline mapped type sits inside the generic signature, so TypeScript
instantiated it again for every instantiation of the signature, once per
generic usage in every importing program. The shared alias depends only on the
fallthrough surface, so a program computes it once per surface. On the
62-project mapper solution (`tsrs -b`), summed instantiations fall from
12.43M to 11.99M (−3.5 %) with identical diagnostics.

## Diagnostics stay byte-identical

A type reached through an alias keeps that alias's name, and the checker would
then print `$FallthroughKeyWitness<…>` in excess-property messages where it
printed the members before. The tuple element carries no alias name, so the
printed type text is unchanged. `generic_fallthrough_key_witness.rs` pins the
TS2353 message `main` reported for an undeclared attribute on a generic child
with a native root, and `generic_inherit_attrs_open_tail.rs` pins the variant
without a fallthrough target.

## Deliberate output change

Published declaration files of generic components change text: the witness
now reads `$FallthroughKeyWitness<F>[0]`, imported from the library's own
`__vize_helpers.js` like `$ComponentGlobalHtmlAttrs`, instead of the inline
mapped type. The type is the same. Importers that read the declaration (for
example the other projects of a `tsc -b` solution) also compute the witness
once per surface. The generic declaration emit snapshot
(`generic_declaration_emit_outputs`) pins the new output.
