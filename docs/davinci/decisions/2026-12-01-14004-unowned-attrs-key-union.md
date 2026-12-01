# Unowned fallthrough attributes keep a plain key union

Issue: [#14004](https://github.com/ubugeeei-prod/vize/issues/14004)

## Decision

A non-generic component's generated export types its forwarded fallthrough
surface as `$UnownedComponentAttrs<F, Props, Emits>`: the root's attributes
minus the keys the component owns (its props, emit props and Vue's public
input props). The kept keys used to be selected by a key-remapping clause:

```ts
{ [K in keyof F as K extends __O ? never : K]: F[K] }
```

When the surface has no string, number or symbol index signature, the kept
keys are now a plain union, read through the only element of a tuple:

```ts
type $UnownedAttrKept<F, K extends keyof F> = [{ [P in K]: F[P] }];
// … [Extract<string | number | symbol, keyof F>] extends [never]
//   ? $UnownedAttrKept<F, Exclude<keyof F, __O>>[0]
//   : { [K in keyof F as K extends __O ? never : K]: F[K] }
```

A surface with an index signature keeps the remapping clause, because
`Exclude` over a key union that contains `string` or `number` would absorb the
surface's literal keys. The component prop helpers (inlined into each
generated file and emitted as the declaration helpers, `__vize_helpers.d.ts`)
and the published SDK globals declare the same body.

## Why

`keyof` of a mapped type with a key-remapping clause is not stored: the checker
walks the clause again for every `keyof` it is asked for. Every consumer of a
component's fallthrough surface (`$FallthroughProps`, the extra-key and
required-key checks, the native fallthrough box) asks for it, once per usage,
over a native root's several hundred attributes. A mapped type over a key
union answers `keyof` with that union. On the 62-project mapper solution
(`tsrs -b`), summed instantiations fall from 11.85M to 11.12M (−6.2 %) with
byte-identical diagnostics.

## Diagnostics stay byte-identical

The constraint `K extends keyof F` makes the mapped type homomorphic in `F`,
so optional and readonly modifiers carry over exactly as through the remapping
clause. A type reached through an alias keeps that alias's name in messages;
the tuple element carries none, so printed types keep their member lists.
`tests/tooling/unowned-attrs-key-union.test.ts` checks exact type identity
with the previous body for native and partial native surfaces, `Record`,
template-pattern, string, number and symbol index signatures, unions, optional
and readonly members, and `any`, `unknown`, `null` and `{}` surfaces, and
compares the assignment messages of both forms.

## Deliberate output change

Published declaration helpers (`__vize_helpers.d.ts`) change text: they gain
`$UnownedAttrKept` and the new `$UnownedComponentAttrs` body. The type of
every published component is unchanged, and an importing program also reads
the kept keys as a plain union. The declaration emit snapshots pin the new
output.
