# Vue type aliases from the SDK in shared Content Mapper projections

Issue: [#14004](https://github.com/ubugeeei-prod/vize/issues/14004)

## Decision

Every generated module declared the same package-relative Vue aliases:
`__Ctx` (the template context), `$VueVNodeProps`, `$VueAllowedComponentProps`,
`$VueComponentCustomProps` and `$PublicComponentAttrs` (Vue's public component
attrs), and, with per-prop checks, `$AttrValue`.

A Content Mapper projection under the SDK's virtual module (the helper gate
admitted the installed SDK: `shared_virtual_module` with the shared type
helpers) now reads them from the SDK and declares none of them. They live in a
new SDK file, `virtual-ts-vue-globals.d.ts`, which `virtual-ts-globals.d.ts`
loads; the globals file would otherwise cross the 500-line limit. Every other projection is unchanged: `vize check` batch programs,
editor projections, Core-mode and self-contained Content Mapper projections
keep their own copies, byte for byte.

## Why only there

These aliases name `import('vue')`, which TypeScript resolves from the file
that spells it. A batch program's `__vize_helpers.d.ts` sits outside every
package, so a workspace package with its own Vue installation or
`ComponentCustomProps` augmentation would read the wrong declarations; the
batch helpers keep them per module for that reason. The SDK, by contrast, is
admitted only where a source file's own lookups reach the same `vue` package
the SDK does (`HelperScope`), so the SDK's `import('vue')` is the projection's
own. No new mode switch: the gate that already decides whether a projection
reads the SDK's helpers decides this too.

`$AttrValue` reads `$EmitListeners` and `$FallthroughProps`. The SDK file
imports them once from `./virtual-ts.js` (the helper ABI rejects a
self-referencing `vize/virtual-ts`). A module may reach the `import` or
`require` copy of the same declarations; the aliases only select keys and the
fallthrough surface, so the results are the same types either way. Spelling
the two lookups inline instead raised instantiations (+0.34 % with one
checker), and leaving `$AttrValue` per module raised the four-checker counts.

## Measurements

MEASUREMENTS

## Diagnostics stay byte-identical

The aliases keep their names, so a message that prints one prints the same
text; Vue's public attrs still print member by member. The bench solution has
no diagnostics before or after, and an Options API fixture with wrong, missing
and unknown props prints the same 11 lines through `tsrs`. `vize check` output
does not change.
`helper_modes/vue_types.rs` pins which modes declare the aliases.
