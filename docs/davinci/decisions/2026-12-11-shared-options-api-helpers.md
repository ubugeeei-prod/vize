# Shared Options API helpers in shared-helper projections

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
Where the shared helper module is part of the program (a `vize check` batch
project, and a Content Mapper project whose SDK passes the helper gate), the
projection now reaches the module's declarations instead:

```ts
export type Props = import("vize:virtual-ts").$OptionsPropShape<…>;
const count: import("vize:virtual-ts").$OptionsBinding<typeof __default__, "count"> = …;
```

The module declares them once (`component-checks.d.ts.txt`, published in the
SDK's `virtual-ts.d.ts`), and the helper ABI lists the three exports. A
standalone projection still declares its own copies.

## Why

TypeScript builds the declared type of each alias once per declaration, and
every checker of every program does that again for each SFC. Shared, a
checker builds them once.

On a generated 60-project, 1,472-SFC solution (88 % Options API, shared
helpers, `tsrs -b … --noEmit --runExternalCode`, tsrs 7.1.0-rc.3), summed
over the projects:

| | main | shared | change |
| --- | --: | --: | --: |
| Types (4 checkers per project) | 6,123,715 | 5,988,204 | −2.2 % |
| Instantiations (4 checkers per project) | 27,943,853 | 27,780,324 | −0.6 % |
| Types (`--checkers 1`) | 2,415,284 | 2,353,943 | −2.5 % |
| tsrs instructions retired (`--singleThreaded`) | 53.63–53.70 G | 53.39–53.40 G | −0.5 % |

The mapper's own instructions stay within run-to-run noise: the projection
text grows 0.2 % (qualified references) while it loses one line per alias.

## Diagnostics stay byte-identical

None of the four names reaches a message: `$OptionsBinding` and
`$OptionsInstance` resolve to the member and instance types, and a component's
props check spells the checked props inline. The pinned diagnostics test
`options_api_shared_helpers.rs` keeps the messages `main` reported for wrong,
missing and unknown props and bindings of an Options API child and parent.

## Deliberate output change

Shared-helper projections of Options API SFCs change text: the four local
declarations are gone and the references are qualified through
`import("vize:virtual-ts")`. The published SDK gains the exports
`$OptionsPropShape`, `$OptionsInstance` and `$OptionsBinding`.
