# vize_compiler_emitter

> **Experimental.** This package can change in any release. See the
> [support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_compiler_emitter` is Davinci's L4 emission level. Every output target writes text
directly into one append-only `write::Writer`: indentation, the used runtime
helpers, and span links that compile away when the writer does not record.
Preambles are joined after the body, so nothing is inserted mid-text.

`write::EmitDocument` and `write::SpanLink` are the finished document and its
generated-to-authored links; `write::source_map` serializes them as Source
Map v3. The production compiler keeps its own document until its fix-history
fixture gate closes ([#6880](https://github.com/ubugeeei-prod/vize/issues/6880)).

`module::assemble` joins prepared hoist/cache, script and render writers into
one document. It supports script-only components, declared client/server render
functions and inline setup render expressions. Its late import preamble uses
the supplied helper vocabulary and preserves all fragment links. The script
lane owns default-export rewriting and inline insertion points; the assembler
does not parse JavaScript or admit a target.

`runtime::vocabulary` owns compiler helper names for the workspace's selected
Vue 3.5.35 DOM/SSR release and Vue 3.6.0-rc.9 Vapor release. Checked helper IDs
are local to that exact vocabulary; `vocabulary_for` rejects other version
pairs. `ModuleParts::for_runtime` selects this provider before assembly. SSR
imports its helper group from `@vue/server-renderer` and shared helpers from
`vue`, preserving first-use order within each group. Custom vocabularies may
also describe multiple module groups.

The checked expression writer consumes actual retained L2 resolution facts.
`targets::dom::emit_file` consumes only the genuine file-owned L3 analysis and
emits static DOM structure and retained literals. Every runtime reference is a
typed refusal until the real same-file Vue access provider exists. Complete
template modules are assembled with `module::assemble_template`; authored maps
retain the whole file and original retained expression coordinates.

`targets::vue2::emit` is a separate, bounded instance-render backend over
shared L2/L3 decisions from the genuine Vue 2 retained owner. It accepts a
single native HTML root, static attributes and fully resolved interpolations.
The caller supplies checked binding identities and access roles. Generated
receiver and function declarations avoid actual used Local/Global semantic
names; context properties, authored property keys and string contents do not
reserve lexical names. Public `render` / `staticRenderFns` exports stay stable.
The runtime fixtures use Vue 2.6.14 and 2.7.16, including complete VNodes and
SSR through their actual VNode renderer. This target does not enable whole-SFC
or Nuxt adoption, ordinary-script binding extraction, events, models,
directives, components, slots, style assembly or static subtree caching.

`targets::ts::project_program` borrows one completed File with one genuine
whole-source JS/TS Module unit and no template operations. It copies that
Program through the existing writer, keeps its original checker language and
exposes checked authored diagnostic ranges. Generated module punctuation is
unlinked. This additive input does not select Canon's default route or admit
Vue templates, JSX, incomplete File syntax or the full type-check target.

`targets::ts::project_jsx_module` projects a JSX/TSX module from the L2
definitions of its outermost roots (#6849). Script stays verbatim; each root
becomes one expression whose native element bindings, listeners, spreads and
child values are checked through the published ambient helpers. `&&`, `?:`
and `.map()` keep their authored script around the projected regions. The
result is a `TsDocument`: text, one role per link and check-comment ranges.
The explicit `component-projection` feature adds
`project_module_with_component_checks` for lexical modules prepared with
`lower_module_with_component_sites`. The original parser supplies each callee
and quoted literal range in the module-region walk. The projection checks
the original component value and one ordered props object with the published
component helpers. Registry lookups, explicit generic arguments and slot
scopes return a typed refusal. A diagnostic on an empty props object uses
Canon's two-byte highlight at the start of the tag. If that endpoint falls
inside a UTF-8 character, as it does for `<雪山/>`, projection returns
`ModuleProjectionError::Span`. The original projection API keeps its
component refusal.

Whole-component completeness, file If/For, broader DOM semantics and the SSR,
Vapor and type-check targets remain unfinished in
[#6840](https://github.com/ubugeeei-prod/vize/issues/6840).
Older Vue runtimes, complete generated-script helper admission and product
integration still need their actual providers and compiler fix-history gate.

**Experimental.** The crate follows the
[checked Rust support contract](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).
It is registry-eligible for the explicit native SFC dependency closure. Actual
first publication, Trusted Publishing handoff and release acceptance remain
unfinished, together with the targets and default consumer migration above.

## License

MIT
