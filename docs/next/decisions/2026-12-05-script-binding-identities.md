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

The unchanged production base `9c51bffef517f75d4cc92010781a633377960fc6`
fails all four added public SFC tests when only the new tests and their
inputs/goldens are copied into an isolated checkout. Its complete observed
SSR packet is retained separately as `baseline.observation.json`; it renders
through `_ctx.count` and registers raw escaped binding names. The corrected
packet reads `$setup.count` and registers `count`/`r`.

Both whole modules are loaded unmodified by real Vue 3.5.35 and
3.6.0-beta.10 SSR runtimes using their own matching server-renderer packages.
The before module renders `<p></p>` with the undefined `count` warning; the
after module renders `<p>雪🌸</p>` without warnings. The runtime test checks
the complete HTML/warning observations and authenticates the stored packets
and module bytes against the capture receipt. The Rust law separately
requires the actual current compiler to reproduce the complete after packet.
These local functional observations do not qualify performance or hosted
protected delivery.

## Initial performance observation: held

[Actions 47379163783](https://github.com/ubugeeei-prod/vize/actions/runs/47379163783)
compares exact base `9c51bffef517f75d4cc92010781a633377960fc6` to authored
head `9aa892dcd1d517dee7534fa497d89984eecc90d0`. The artifact ZIP digest is
`c56191fc32cdc44a0187c8d9b6926024a1ee617ba6431b88d1672c306989f60e`.
The retained [observation](../evidence/2026-12-05-script-binding-9aa892d-performance.json)
keeps all 35 timing pairs, both binary identities, separate RSS samples and
the limitations. All 98 raw invocation receipts match their report rows,
apart from the campaign's side/phase/index labels; their supported cache
roots are distinct and initially empty. Both fresh normal build receipts
match the measured binaries. The two complete normalized check packets match
at 1,001 files, 700 errors and zero warnings.

Single-thread formatting is slower in four of five pairs: ratios
`1.057421`, `0.908108`, `1.053899`, `1.072936`, `1.058979`; the median paired
increase is 5.742%. CLI bytes increase 82,720,728 to 82,732,760. The successful
workflow therefore does not qualify this candidate. No sample is discarded.
GNU time resources have one sample per arm and do not measure combined RSS
or PSS. Compile/lint/format timing has no complete semantic-output oracle.

The formatter does not directly call the changed Vue binding observers.
Code layout and measurement variance remain hypotheses, not an established
cause. A separate [base-versus-identical-base control](https://github.com/ubugeeei-prod/vize/actions/runs/47382653847)
is dispatched with both source inputs fixed to the original base, preserving
the same measurement protocol. It cannot qualify the candidate by itself.

The next source experiment outlines escaped-name allocation, lookup and
sorting into cold functions. Plain-name calls keep only the empty/length
guards, and zero/one-entry tables need no sort. Spans, copied atoms, final
table contents and all fixed oracles stay unchanged. Fresh actual source
checks, ordinary CLI measurements and unchanged instruction gates must
decide the result; outlining is not reported as a performance fix in advance.
