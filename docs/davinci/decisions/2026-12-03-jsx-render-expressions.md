# Original JavaScript around lazy render regions

Issue #12477 requires callbacks to retain their original statements, parameters,
receivers, returns and control flow. Extracting only JSX from a `.map()` callback
loses that behavior. The existing one-return, at-most-two-parameter structural
map remains `ui.for`; other JSX-bearing JavaScript now has `ui.render-expr`.

The new operation holds a retained original host AST and its exact source. Each
maximal JSX element or fragment owns one ordered, disjoint replacement region.
L2 validates this complete correspondence without parsing. The source factory
clones OXC syntax into its independent output arena and resolves bindings using
the original semantic IDs. Nested fragments and JSX expressions inside a lazy
region keep their value shape through their own render-expression operations.

All descendants of a lazy host are dynamic. Their static, native-descendant,
nested-static and hoist facts are disabled; namespace facts remain exact. L3
preserves the host operand and independently scoped regions. Effect ordering
inside one region cannot cause another callback or unselected branch to run.
The next outer effect depends on the host, rather than a lazy descendant.

The DOM writer replaces only each original JSX span and copies the surrounding
host chunks in order. It emits untracked VNodes, preserves authored child array
entries, and keeps empty Fragment children `null`, matching the pinned runtime
reference. Mapped output records source links during this same emission. It
does not parse generated JavaScript or JSX again.

Retained syntax queries belong to L2: maximal root shape and host TypeScript
admission use the same guarded visitors there, and L4 consumes those results.
This relocation adds no payload field or traversal. The storage inventory
records the source-sized arena region lists, two owned Folio vectors, the
temporary root-shape query, and the independently checked test collections.
The existing builder gains one arena-vector type position; the Folio parser
gains two owned-vector constructors for host regions. These are reviewed
representation costs, rather than new storage-policy exceptions.

The [complete semantic receipt](../plan/jsx-render-expressions-20261203.json)
authenticates the unchanged baseline packets and all new candidate packets.
The original twelve cases in both map modes retain byte-identical reference
code and complete expected traces. Twenty-four missing contracts become exact
matches. Nineteen sources in both map modes cover five mounted phases each,
callback side effects, sparse arrays, receivers, third/rest parameters, early
returns, local scopes, raw VNode child observations, keyed bound components and
slots, precise host source-map anchors, and disposal.

That receipt preserves the original 38-route candidate capture unchanged.
Subsequent runtime qualification also checks ordinary scalar refs and arbitrary
host mutation of returned VNode props. Lazy hosts therefore do not create
template-loop ref collection or binding-list patch restrictions. Their new
complete runtime comparisons require hosted qualification before merge.
Plain implicit slot closures retain their fresh child arrays without template
slot markers or `withCtx`. Forwarded slot objects retain identity, and a spread
after the implicit default preserves override order and getter counts. Separate
additive packets pin both reference families; the older captures remain exact.

This slice supports Native client VDOM. Babel compatibility admission, Vapor
and SSR realization, host TypeScript erasure, invocation-local model/directive
and cache behavior, unbound asset resolution, and broader component slot
function bodies remain unfinished. Unsupported new option/operation surfaces
produce explicit errors; they cannot fall through to legacy raw-JSX emission.
Vapor and SSR expose typed refusals while traversing the owned regions. The
overall issue remains open. Qualification and performance evidence are required
before merge; this record alone does not establish readiness.
