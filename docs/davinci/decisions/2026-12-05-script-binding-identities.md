# Original parser identities for escaped script bindings

Refs #6844. The production SFC setup and paired ordinary-script consumers
slice binding spans to construct their name tables. A declaration such as
`const \u0063ount = ref(0)` therefore registers the raw spelling instead of
the parser's `count` identity. The same mismatch affects imported component
names, reactivity tables, nested/rest bindings and escaped props aliases.

Retain the original OXC decoded name when its UTF-8 byte length differs from
its authored identifier span. An identifier escape always occupies more
source bytes than the decoded code point; ordinary Unicode identifiers keep
their original byte length. No source scan, decoder, parser or second AST
walk is added. Authored spans and source-order binding rows remain unchanged.

The sparse table copies only these exceptional atoms into L0 strings. Its
source-defined cardinality has no fixed inline bound, so the reviewed
`analysis` storage row for `setup/names.rs` records one alloc Vec import and
one bound use, plus one L0 String import and one bound use. Plain identifiers
leave this Vec empty and require no additional heap allocation. Finalization
sorts and deduplicates spans for logarithmic lookups, including shorthand
keys/locals that share one span. Observer checkpoints truncate this storage
with the rows that produced it.

Normal-script and setup metadata consumers use the retained identity before
falling back to the authored text. Runtime prop keys and destructure aliases
use that same identity; escaped string-key refusals remain unchanged.

The new tests cover the actual nonzero script offset, UTF-8 prefix, fixed and
braced identifier escapes, nested/rest declarations, runtime props, shorthand
and aliases. Public SFC regressions exercise DOM, SSR and Vapor. Hosted
compilation, existing complete-packet history, instruction budgets and paired
normal CLI time/memory/size observations remain required. The added empty
table changes observer storage; allocation-free plain names alone do not
prove a performance result. This change does not complete native script
analysis or the full Davinci migration.
