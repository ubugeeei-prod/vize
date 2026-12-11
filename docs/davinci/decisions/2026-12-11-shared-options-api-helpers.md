# Program-wide Options API helpers

Issue: [#14004](https://github.com/ubugeeei-prod/vize/issues/14004)

## Decision

An Options API SFC's projection declared four helper aliases of its own:

```ts
type $OptionsPropRequired<T> = …;
type $OptionsPropShape<T extends Record<string, any>> = …;
type $OptionsInstance<T> = …;
type $OptionsBinding<T, K extends string> = …;
```

The text is the same in every SFC, and none of them reads a name of the SFC.
They are now global helpers, like `$FallthroughKeyWitness`: a projection that
shares the program helpers (a `vize check` batch project, an editor project,
and a Content Mapper project whose SDK passes the helper gate) reads the
program-wide declarations and declares none of its own:

```ts
export type Props = $OptionsPropShape<…>;
var count: $OptionsBinding<typeof __default__, "count"> = (void 0) as any;
```

The declarations live in `options-api-props.d.ts.txt` and
`options-api-bindings.d.ts.txt`, included in the batch preamble
(`__vize_helpers.d.ts`) and published in the SDK's `virtual-ts-globals.d.ts`.
Emitted declarations name `$OptionsPropShape` in an Options API component's
`Props`, so `DECLARATION_HELPERS_DTS` declares the props pair as well and the
emitted file imports it from the library's own `__vize_helpers.js`; the
binding pair lives only in setup scope and never reaches a declaration.
References go through `names::helper`, so a generic parameter of the same name
is forwarded through a fresh module alias. A self-contained projection
(standalone, or a Content Mapper project without a qualifying SDK) still
declares its own copies, as before.

## Why

TypeScript builds the declared type of each alias once per declaration, and
every checker of every program did that again for each SFC. Shared, a checker
builds them once.

On a generated 60-project, 1,474-SFC solution (88 % Options API, SDK-qualified
shared helpers, `tsrs -b … --noEmit --runExternalCode`, tsrs 7.1.0-rc.3), base
`main` and this change built the same way (`ci-opt`), summed over the projects:

|                                                                 |          main |        shared |        change |
| --------------------------------------------------------------- | ------------: | ------------: | ------------: |
| Types (`--checkers 1`)                                          |     2,415,284 |     2,353,943 |        −2.5 % |
| Instantiations (`--checkers 1`)                                 |    15,481,584 |    15,424,440 |        −0.4 % |
| Symbols (`--checkers 1`)                                        |     7,065,038 |     7,031,442 |        −0.5 % |
| Types (4 checkers)                                              |     6,123,715 |     5,985,893 |        −2.3 % |
| Instantiations (4 checkers)                                     |    27,943,853 |    27,763,532 |        −0.6 % |
| Symbols (4 checkers)                                            |    11,638,670 |    11,561,468 |        −0.7 % |
| tsrs instructions (`--singleThreaded`, 4 interleaved runs each) | 53.23–53.83 G | 52.68–53.22 G | −0.9 % (mean) |
| tsrs max RSS (`--singleThreaded`)                               |        196 MB |    193–194 MB |          −1 % |
| Mapper instructions (replayed stream, 3 runs each)              |   9.63–9.71 G |   9.62–9.67 G |         noise |
| Projection text                                                 |      31.07 MB |      30.22 MB |        −2.7 % |

Diagnostics are identical: none on the solution, and the same 11 lines on an
Options API fixture with wrong, missing and unknown props and bindings. The
mapper binary is 160 bytes smaller.

## Diagnostics stay byte-identical

None of the four names reaches a message: `$OptionsBinding` and
`$OptionsInstance` resolve to the member and instance types, and a component's
props check spells the checked props inline. The pinned diagnostics test
`options_api_shared_helpers.rs` keeps the messages `main` reported for wrong,
missing and unknown props and bindings of an Options API child and parent.

## Deliberate output change

Shared-helper projections of Options API SFCs lose the four local
declarations. The batch preamble, the SDK globals and the declaration helper
module (`__vize_helpers.d.ts` of an emitted library) gain them; the helper ABI
and the newest helper custody layer (`component-listener-keys.json`) record
the new bytes.
