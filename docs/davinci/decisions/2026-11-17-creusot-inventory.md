# Creusot inventory: every Kani harness and its replacement

Companion of [Creusot replaces Kani](./2026-11-17-creusot.md). Each row is a
Kani harness on `main` when the decision was taken: the law it states, the
bound Kani checks it under, and the Creusot proof that replaces it. A row's
status is `proved` only when `cargo creusot --replay` discharges every goal of
the named contract or lemma in
[`davinci-creusot.yml`](../../../.github/workflows/davinci-creusot.yml). It is
`oracle` when a named Rust test covers the law instead, and `owed` until one
of the two lands. It is `kani` when the maintainer kept the Kani harness as
the law's verifier: the incremental update machine, by the
[2026-11-18 decision](./2026-11-17-creusot.md#kani-stays-for-the-incremental-update-machine).
A Kani harness is deleted only when its row is `proved` or `oracle`; Kani
itself stays for the `kani` rows.

## L0 pass fusion grouping (`davinci/vize_l0/src/pass/fusion/grouped`)

Kani file, deleted: `grouped/kani.rs`. Its bound was five passes with
arbitrary 64-bit masks. Creusot root: `grouped/creusot.rs` (package
`tests/formal/creusot/fusion`). `prefix::next_group` carries the grouping
rule of `fusion.rs` as its contract, for any slice and any classifier: the
first group is a lone barrier exactly when its first pass is not fusable;
otherwise it holds every following fusable pass up to the first one that is
not, and it preserves `meet`, the intersection of its members' masks
(`first_group`). `the_meet_keeps_exactly_the_common_bits` states the
intersection per analysis bit, through the bitvector lemma
`an_intersection_keeps_the_common_bits`. The scanner reads its first pass
with `first()?` and the rest with `get(1..)?` instead of `split_first()?`,
which Creusot does not specify; the LLVM IR is the same up to local value
names.

| Kani harness                                                         | Law                                                                                                                                                  | Kani bound                      | Creusot replacement                                                                                                                                   | Status |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `groups_partition_the_plan_and_preserve_exactly_the_common_analyses` | the groups partition the plan in order, a barrier sits alone, a fusable run is maximal, and a group preserves exactly the analyses every member does | 5 passes, arbitrary `u64` masks | `groups_partition_the_plan_and_preserve_exactly_the_common_analyses` over the contract of `next_group`, with `the_meet_keeps_exactly_the_common_bits` | proved |

## L3 lattice (`davinci/vize_l3/src/lattice`)

Kani file: `lattice/kani.rs` and `lattice/classify_proofs.rs`, both deleted
once every row below was proved. Every domain is finite (4 classes, 8 effects,
4 origins, 4 escapes), and Kani covered each one whole. Creusot states each law
for all values instead of enumerating them: the lemmas live in the proof root
`lattice/creusot.rs`, over the contracts of the shipped `class.rs`, `effect.rs`
and `axis.rs`. An `EffectSet` is observed through membership (`has`, a bit of
its `u16`) only; the set operations, `class_floor` and `classify` state their
results in it. The set operations are proved in Creusot's bitwise mode
(`#[bitwise_proof]`), where `u16` `|`, `&` and `<<` are Why3 bitvector
operations; outside that mode they are uninterpreted. A type invariant keeps
every bit outside the eight offsets clear, which `is_empty` relies on.

| Kani harness                                                 | Law                                                                  | Kani bound   | Creusot replacement                                                                                      | Status |
| ------------------------------------------------------------ | -------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------- | ------ |
| `the_value_axis_is_a_strict_chain`                           | `<=` is a total order and the chain `static < … < unstable`          | whole domain | `lattice::the_value_axis_is_a_strict_chain`; derived order: oracle `the_derived_order_is_the_join_order` | proved |
| `join_is_a_least_upper_bound`                                | `join` is commutative, associative, idempotent and the least bound   | whole domain | `lattice::join_is_a_least_upper_bound` over `ReactivityClass::join`                                      | proved |
| `join_has_its_units_and_is_monotone`                         | `static` is the unit, `unstable` absorbs, `join` is monotone         | whole domain | `lattice::join_has_its_units_and_is_monotone` over `ReactivityClass::join`                               | proved |
| `the_effect_floor_is_the_join_of_the_rule_table`             | the tiered floor equals the join of each member's demand             | 256 masks    | `lattice::the_effect_floor_is_the_join_of_the_rule_table` over `EffectSet::class_floor`                  | proved |
| `adding_an_effect_joins_its_floor`                           | `with(e)` joins `e`'s demand                                         | 256 masks    | `lattice::adding_an_effect_joins_its_floor` over `EffectSet::one`, `with`                                | proved |
| `effect_union_preserves_the_class_floor`                     | the floor is a join homomorphism from union                          | 256² masks   | `lattice::effect_union_preserves_the_class_floor` over `EffectSet::union`                                | proved |
| `a_bound_on_every_effect_bounds_the_set`                     | a bound on every member bounds the set                               | 256 masks    | `lattice::a_bound_on_every_effect_bounds_the_set`                                                        | proved |
| `classify_is_the_least_admissible_class`                     | `classify` is the least class every premise admits                   | whole domain | `lattice::classify_is_the_least_admissible_class` over `classify`                                        | proved |
| `the_provide_inject_cap_never_lowers_and_is_already_implied` | the provide/inject cap never lowers the class and is redundant       | whole domain | `lattice::the_provide_inject_cap_never_lowers_and_is_already_implied`                                    | proved |
| `classification_is_monotone`                                 | more effects, a worse origin or a worse escape never lower the class | whole domain | `lattice::classification_is_monotone`                                                                    | proved |
| `classification_reads_effect_membership_only`                | sets with the same members classify alike                            | whole domain | `lattice::classification_reads_effect_membership_only`                                                   | proved |
| `only_an_inert_local_binding_is_static`                      | `static` exactly for a local, effect-free, non-escaping binding      | whole domain | `lattice::only_an_inert_local_binding_is_static`                                                         | proved |

## L3 reachability certificates (`davinci/vize_l3/src/query/check`)

Kani file, deleted: `query/check/kani.rs`. Its bound was three operations,
one edge mask per ordered pair and paths of at most two edges. Creusot root:
`query/check/creusot.rs` (package `tests/formal/creusot/graph`). `rule.rs`
states `justifies` and `closed` as their local obligations.
`accepted_certificates_are_exact` runs the certificate check over every
vertex and every parent through those two shipped rules, for any number of
operations and any selected-edge relation, and proves Lean
`Davinci.exact_answer` (`tests/formal/ir-graph/Reach.lean`): an accepted
certificate holds exactly the operations reachable from its root.
`supported_rows_are_reachable` is Lean `supported_sound`, by induction on the
witness rank, and `closed_rows_hold_every_path` the converse, by induction on
the path length.

| Kani harness                        | Law                                                                                                           | Kani bound                       | Creusot replacement                                                                                      | Status |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------- | ------ |
| `machine_word_witness`              | a step is justified exactly when its parent was reached, its edge is selected and it claims the edge's target | whole domain                     | contract of `rule::justifies`                                                                            | proved |
| `three_node_certificates_are_exact` | a certificate that every row justifies and every selected edge leaves closed is exactly the reachable set     | 3 operations, paths of ≤ 2 edges | `accepted_certificates_are_exact`, with `supported_rows_are_reachable` and `closed_rows_hold_every_path` | proved |

## L3 reference scheduling contract (`tests/davinci_test_support/src/l3_reference`)

Kani file: `l3_reference/schedule_proofs.rs`, deleted. Bound it had (from the
[L3 reference record](./2026-11-03-10825-l3-reference-laws-kani.md)): up to 3
ops with ids below 3, 2 region slots, 1 effect slot and 1 edge. The Creusot
proofs (package `tests/formal/creusot/reference`, root
`l3_reference/creusot.rs`) hold for any number of ops, regions, effects and
edges, and any ids. Contracts are on the shipped functions of `program.rs`,
`schedule.rs` and `trace.rs`; lemmas are in `creusot.rs`.

| Kani harness                                    | Law                                                                 | Kani bound          | Creusot replacement                                                                                     | Status |
| ----------------------------------------------- | ------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------- | ------ |
| `index_of_is_the_position_of_a_distinct_id`     | `index_of` returns the position of a distinct id                    | 4 ids               | contract of `program::index_of` (first position; for distinct ids, the id's position)                   | proved |
| `no_duplicate_code_means_fresh_distinct_ids`    | no L3V001 means the ids are distinct and fresh                      | 2 seen, 3 ids       | contract of `schedule::duplicates` (zero exactly for distinct, fresh ids)                               | proved |
| `the_machine_appends_each_op_in_list_order`     | `run_ops` appends one event per op, in order                        | 2 ops after 1 event | contracts of `trace::run_ops` and `trace::interpret` (`observe`)                                        | proved |
| `trace_positions_are_op_positions`              | trace position `i` is op `i`                                        | 3 ops               | contract of `trace::run`                                                                                | proved |
| `an_accepted_scheduled_edge_points_forward`     | a scheduled edge without codes resolves and points forward          | schedule graphs     | `reference::an_accepted_scheduled_edge_points_forward` over the contract of `schedule::edge_codes`      | proved |
| `acceptance_is_an_empty_verdict`                | `accepts` is exactly an empty `order_codes`                         | 2 ops, 1 edge       | contracts of `schedule::accepts` and `schedule::order_codes`: both are `accepted`                       | proved |
| `acceptance_means_distinct_ops_and_clean_edges` | acceptance means distinct op ids and clean edges                    | schedule graphs     | contract of `schedule::accepts`: `accepted` is distinct op ids and every edge `clean` (no `edge_codes`) | proved |
| `accepted_schedule_orders_edges`                | acceptance orders every edge in the trace of both backends          | schedule graphs     | `reference::accepted_schedule_orders_edges` over the contracts of `trace::run` and `schedule::precedes` | proved |
| `accepted_edges_stay_in_scope`                  | accepted effect-scoped edges stay in the effect's region            | schedule graphs     | `reference::accepted_edges_stay_in_scope` over the contract of `schedule::op_inside`                    | proved |
| `accepted_regrouping_preserves_edges`           | an accepted regrouping is a permutation that keeps every edge order | 3 ops               | `reference::accepted_regrouping_preserves_edges`, any permutation of any number of ops                  | proved |

## L3 reference C-23 checker

Kani file: `l3_reference/checker_proofs.rs`, deleted. Bound it had: 3 ops, 2
regions, 1 edge, 1 effect, ids below 3, with the three invariants that nest a
parent walk run once per table size (`exact_at_sizes!`: 12 `l3v006_*`, 24
`l3v007_*` and 48 `l3v004_*` harnesses). Each checker function in
`checker.rs` now has the declarative invariant (Lean `Impeto.Checker`) as its
contract, for programs of any size.

| Kani harness                                       | Law                                                       | Kani bound          | Creusot replacement                                                                     | Status |
| -------------------------------------------------- | --------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------- | ------ |
| `the_checker_reports_codes_in_validator_order`     | `checks` lists the codes in validator order               | empty program       | contract of `checker::checks`; `checker::violations` is empty exactly for `well_formed` | proved |
| `l3v001_unique_ids_is_exact`                       | `unique_ids` equals the declarative L3V001                | checker graphs      | contract of `checker::unique_ids` (`ids_unique`)                                        | proved |
| `l3v002_rooted_is_exact`                           | `rooted` equals the declarative L3V002                    | checker graphs      | contract of `checker::rooted` (`has_root`)                                              | proved |
| `l3v005_resolved_is_exact`                         | `resolved` equals the declarative L3V005                  | checker graphs      | contract of `checker::resolved` (`parents_resolve`)                                     | proved |
| `l3v003_ops_resolved_is_exact`                     | `ops_resolved` equals the declarative L3V003              | checker graphs      | contract of `checker::ops_resolved` (`ops_live`)                                        | proved |
| `l3v008_ordered_is_exact`                          | `ordered` equals the declarative L3V008                   | checker graphs      | contract of `checker::ordered` (`edges_forward`)                                        | proved |
| `l3v006_nested_at_*` (12)                          | `nested` equals the declarative L3V006                    | each size ≤ 3/2     | contract of `checker::nested` (`spans_nest`, with `chain_ends` for `reaches_top`)       | proved |
| `l3v007_scoped_at_*` (24)                          | `scoped` equals the declarative L3V007                    | each size ≤ 3/2/1   | contract of `checker::scoped` (`effects_scoped`: `effects_named` and `effects_placed`)  | proved |
| `l3v004_edges_resolved_at_*` (48)                  | `edges_resolved` equals the declarative L3V004            | each size ≤ 3/2/1/1 | contract of `checker::edges_resolved` (`edges_stay`)                                    | proved |
| `a_well_formed_schedule_points_every_edge_forward` | a well-formed scheduled program points every edge forward | checker graphs      | `reference::a_well_formed_schedule_points_every_edge_forward` over `checker::forward`   | proved |

## L3 reference incremental update machine

Kani file: `l3_reference/incremental_proofs.rs`
([#11631](https://github.com/ubugeeei-prod/vize/issues/11631)). Bound: fixed
tree shapes (an empty or text sibling, one retained-or-inserted element, a
retained non-empty child slice, a depth-two retained root, a two-root keyed
reorder), with 3 addresses and tags, both payloads and identities below 8.
Kani stays the verifier of this area: its trees recurse through `Vec`, which
Creusot accepts only with a trusted declaration, and the proofs admit none.

| Kani harness                                           | Law                                                           | Kani bound      | Creusot replacement | Status |
| ------------------------------------------------------ | ------------------------------------------------------------- | --------------- | ------------------- | ------ |
| `retain_keeps_the_addressed_element`                   | a matching sibling keeps its identity, children and allocator | 1 sibling       | none                | kani   |
| `retain_preserves_the_previous_child_slice`            | `retain` returns the stored child slice                       | 1 fixed sibling | none                | kani   |
| `retain_rejects_a_changed_tag`                         | a changed tag at a retained address is rejected               | 1 sibling       | none                | kani   |
| `retain_allocates_one_missing_address`                 | a missing address takes exactly the next identity             | 1 sibling       | none                | kani   |
| `a_text_sibling_preserves_display_and_allocator`       | a text sibling displays itself and allocates nothing          | 1 text          | none                | kani   |
| `top_level_identities_are_retained_or_fresh`           | every identity is retained or fresh                           | 1 element       | none                | kani   |
| `the_patched_tree_displays_the_view`                   | the patched tree displays the requested view                  | depth 2         | none                | kani   |
| `an_update_is_recompute_and_reorders_allocate_nothing` | an update equals recompute; a reorder allocates nothing       | 2 roots         | none                | kani   |
| `allocation_is_exactly_the_inserted_delta`             | allocation is exactly the inserted delta                      | 1 insertion     | none                | kani   |

## L2 script recovery and assignability (`davinci/vize_l2/src/query/script/assignments`)

Kani files, deleted: `assignments/kani.rs` and `assignments/prefix/kani.rs`.
Their bounds were the whole `u32` domain and every primitive pair with one
representative value per type. Creusot roots: `assignments/prefix/creusot.rs`
(package `tests/formal/creusot/recovery`), over the contracts of
`frame::rebase` and `frame::retry_limit`, and `assignments/creusot.rs`
(package `tests/formal/creusot/assignability`), over the contract of
`relation::accepts`: a primitive annotation is assignable from a literal type
exactly when they are the same primitive. A literal is modelled by its value,
and the value sets of the three primitives are disjoint.

| Kani harness                                     | Law                                                                                                                  | Kani bound                                 | Creusot replacement                                                                       | Status |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------- | ------ |
| `cold_retries_fit_the_remaining_byte_budget`     | the next cold-open limit is at most the first label, below a nonzero failed end, and fits twice into the bytes spent | whole `u32` domain                         | `cold_retries_fit_the_remaining_byte_budget` over the contract of `frame::retry_limit`    | proved |
| `moving_a_checked_source_interval_is_lossless`   | relocating a checked interval keeps it in the new block, keeps its length and moves back                             | whole `u32` domain                         | `moving_a_checked_source_interval_is_lossless` over the contract of `frame::rebase`       | proved |
| `literal_membership_is_necessary_and_sufficient` | an annotation accepts a literal exactly when the literal's value is in the annotation's value set                    | 3 annotations, every boolean, `u64`, `u16` | `literal_membership_is_necessary_and_sufficient` over the contract of `relation::accepts` | proved |

## HTML content-model kernel (`crates/vize_patina/src/html_content_model`)

Kani file, deleted with its last harness: `html_content_model/kani.rs`. Its
bound was up to 4 known frames, 2 revealed ancestors, 3 namespaces and 4
dispatches. Creusot root: `html_content_model/creusot.rs`. `Tri::not`, `and`,
`or` and `join` carry their soundness and Kleene truth-table contracts in
`tri.rs`. `classify` and `walk` carry theirs in `walk.rs`, for any iterator of
roles and any closure that yields one. The laws instantiate them with a frame
modelled as its sequence of possible roles, any number of them, so they hold
for chains of every length, under any number of revealed ancestors and for
any number of dispatches.

| Kani harness                                               | Law                                                                 | Kani bound           | Creusot replacement                                                                                      | Status |
| ---------------------------------------------------------- | ------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- | ------ |
| `kleene_connectives_are_sound`                             | `not`, `and`, `or` are sound for every admitted value               | whole domain         | `content_model::kleene_connectives_are_sound` over `Tri::not`, `and`, `or`                               | proved |
| `disjunction_is_the_de_morgan_dual_of_conjunction`         | `or` is the De Morgan dual of `and`                                 | whole domain         | `content_model::disjunction_is_the_de_morgan_dual_of_conjunction` over `Tri::not`, `and`, `or`           | proved |
| `a_definite_fact_admits_exactly_one_value`                 | a definite fact admits one value                                    | whole domain         | `content_model::a_definite_fact_admits_exactly_one_value` over `Tri::admits`                             | proved |
| `one_frame_decides_soundly_under_each_possible_namespace`  | one frame decides soundly under each namespace                      | 3 namespaces         | `content_model::one_frame_decides_soundly_under_each_possible_namespace` over `classify`, any namespaces | proved |
| `a_frame_without_a_namespace_passes`                       | a frame without a namespace passes                                  | 3 namespaces         | `content_model::a_frame_without_a_namespace_passes` over `classify`                                      | proved |
| `the_walk_is_sound_for_every_stack_the_chain_describes`    | the walk's verdict admits the parser's scan of every concrete stack | 4 frames, 2 revealed | `content_model::the_walk_is_sound_for_every_stack_the_chain_describes` over `walk`, every length         | proved |
| `a_definite_truncated_verdict_survives_revealed_ancestors` | a definite truncated verdict survives revealed ancestors            | 4 frames, 2 revealed | `content_model::a_definite_truncated_verdict_survives_revealed_ancestors` over `walk`, every length      | proved |
| `a_proven_violation_holds_for_every_dispatch`              | a proven violation holds for every dispatch                         | 4 dispatches         | `content_model::a_proven_violation_holds_for_every_dispatch` over `Tri::join`, any number of dispatches  | proved |

Creusot 0.14 has no spec for `Iterator::any` (or the `try_fold` it folds
with), nor for a back-to-front `Enumerate`. So `classify` reads each role once
in a single `next` loop that stops at the first disagreement, and `walk` reads
frames with `next_back`. The maintainer waived IR identity for that rewrite on
2026-11-24 in exchange for no regression on any metric. The pull request that
made it carries the instruction counts, the A/B/A-A lint timings and the
unchanged corpus and differential outputs.

In an optimized build, a `next` loop over the old `Filter` on a namespace
array executes about a third more instructions per scan than `any` did. So
`NsSet::iter` now yields the set's bits directly, lowest first, and the
rewritten scans cost no more than before. The namespace order is still HTML,
SVG, MathML, so every verdict is unchanged. The proofs
show that one element read backwards (`Seq::reverse`) is itself by the
`compute_in_goal` tactic, which `why3find.json` now lists.

## JS string escape gate (`crates/vize_atelier_core/src/codegen/helpers`)

No Kani harness stated this law. `escape_js_string` returns its input
unchanged when no byte of it is flagged by `byte_may_need_js_escaping`, and
that fast path is sound only if every scalar the slow stages rewrite puts a
flagged byte into the UTF-8 text. Creusot root: `helpers/creusot.rs`. The
gate's contract is in `helpers/escape_gate.rs`, the module it moved into so
the proof crate compiles it alone. The rewritten set comes from the slow path
and Unicode, not from the gate: `&` (`decode_html_entities`), `\`, `"` and the
general category `Cc` (U+0000..=U+001F, U+007F..=U+009F); the first UTF-8
byte follows Unicode Table 3-6.

| Kani harness | Law                                                                                                       | Kani bound | Creusot replacement                                                                                  | Status |
| ------------ | --------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------- | ------ |
| none         | every scalar that `decode_html_entities` or `escape_js_string` rewrites starts with a byte the gate flags | —          | `js_escape_gate::no_rewritten_scalar_passes_the_gate` over `byte_may_need_js_escaping`, every scalar | proved |
| none         | the first byte of every scalar's UTF-8 encoding is below 0x80 or in 0xC2..=0xF4                           | —          | `js_escape_gate::every_scalar_starts_with_a_lead_byte`                                               | proved |

## L0 spans and source ranges (`davinci/vize_l0/src`)

Kani file: `span/proofs.rs`, deleted, and the four range and mapping
harnesses of `source_range/proofs.rs`; `source_map_to_generated_*` stays
there under Kani (see
[Laws no harness states yet](#laws-no-harness-states-yet)). Each harness had no
loop, so Kani checked every `u32` and `i32` value. Creusot states each law for
every value instead: the functions in the proof root `creusot.rs` (package
`tests/formal/creusot/coordinates`) call the shipped `span.rs` and
`source_range.rs` and assert the law over their contracts. The contracts
restate the documentation: a span or range is the half-open set of offsets
`[start, end)` (`covers`); `is_empty` covers no offset; `intersects` shares
one; `union` is the least range whose endpoints enclose both;
`intersection` covers exactly the offsets in both, and is `None` when no
offset is in both; `offset` and `extend` move each endpoint in the integers
and clamp it into `u32` (`shifted`); a mapping carries an offset by its
distance from the range start, clamped to the last offset of the other range
(`carried`). `offset_u32` spells `amount.unsigned_abs()` as
`amount.abs_diff(0)`, which Creusot specifies; the LLVM IR is unchanged.

| Kani harness                                              | Law                                                                                                                                                 | Kani bound   | Creusot replacement                                                                                                     | Status |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------- | ------ |
| `span_length_counts_the_offsets_it_covers`                | `Span::len` is the number of offsets in `[start, end)`, zero exactly when the span is empty                                                         | whole domain | `span_length_counts_the_offsets_it_covers` over the `len` and `is_empty` contracts                                      | proved |
| `span_block_relative_form_ignores_where_the_block_starts` | the block-relative span never grows, inverts the shift inside the block and is invariant under moving span and block                                | whole domain | `span_block_relative_form_never_grows_and_inverts_the_shift`, `span_block_relative_form_ignores_where_the_block_starts` | proved |
| `source_range_union_is_the_least_enclosing_range`         | `SourceRange::union` is commutative, associative, idempotent and the least range enclosing both                                                     | whole domain | `source_range_union_is_the_least_enclosing_range` over the `union` contract                                             | proved |
| `source_range_intersection_is_the_offsets_in_both`        | `intersection` holds exactly the offsets in both, is `Some` exactly when they `intersects`, and is a semilattice meet                               | whole domain | `source_range_intersection_is_the_offsets_in_both`, with `a_nonempty_range_is_its_offsets`                              | proved |
| `source_range_shifts_saturate_and_invert`                 | `offset` moves each endpoint by the shift clamped into `u32`; without saturation the opposite shift restores the range; `extend` encloses the range | whole domain | `source_range_shifts_saturate`, `source_range_shifts_invert`                                                            | proved |
| `source_mapping_carries_offsets_between_its_ranges`       | a mapping carries offsets by their distance, clamped into the other range; an equal-length mapping is a bijection                                   | whole domain | `source_mapping_carries_offsets_between_its_ranges` over the `source_to_generated` and `generated_to_source` contracts  | proved |

## Style header acceptance (`crates/vize_maestro/src/source_project/style_format`)

Kani file, deleted with its harness: `style_format/kani.rs`. Its bound was
four attributes per header over five names and four values. Creusot root:
`style_format/creusot.rs`, which includes `header.rs` verbatim, as
`style_format.rs` does, over the two fields the policy reads (an attribute's
name and optional value) and the ordered attribute view. `same_header` carries
the Lean model's `accepts` as its contract. The law is `accepted_iff` of
tests/formal/style-format/Header.lean, stated as the Kani harness stated it: a
header is accepted exactly when it is unchanged, or when its attributes are
distinct plain flags (`lang`, `scoped`, `module`) and the new header, of the
same length, spells each of them exactly once. The pigeonhole step from "each
spelling is found" to "each occurs once" is a lemma over finite sets of
spellings. Creusot 0.14 has no spec for `Iterator::eq`, `all` or `any`, so the
policy reads both headers with `get` loops; the flag names are `const` items,
which contracts can name. `str` equality goes through `PartialEq`'s trait
contract on the deep model.

| Kani harness                                                                  | Law                                                                                                               | Kani bound                      | Creusot replacement                                                                                                                       | Status |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `accepted_headers_keep_order_or_permute_unique_plain_flags_with_their_values` | a header is accepted exactly when it is unchanged, or a permutation of distinct plain flags that keeps each value | 4 attributes, 5 names, 4 values | `style_header::accepted_headers_keep_order_or_permute_unique_plain_flags_with_their_values` over `same_header`, every length and spelling | proved |

## Template complexity labels (`crates/vize_patina/src/rules/facts/max_template_complexity/original`)

Kani file, deleted with its harness: `original/kani.rs`. Its bound was a
window of five slots, `u8` scores and one insertion. Creusot root:
`original/creusot.rs`, over the contract of the shipped `window::insert`.
The laws are those of tests/formal/template-lint/Selection.lean: `insert_full`
is its unlimited stable insertion (`insertFull`) and `ranking` its fold. They
hold for every window capacity, any number of rows beyond it and any
comparison that answers each pair: the laws take the ranking the comparison
computes as a ghost relation (`rank`), because a closure's postcondition is
prophetic and cannot appear in a recursive logic function. Creusot 0.14 has no spec for
`Iterator::find`, so `insert` finds the slot with an index loop; the
exhaustive `filtering_ties_and_displacement_keep_the_same_label_identities`
test (4^7 inputs against the sorting reference) pins its output.

| Kani harness                                          | Law                                                                                                                                          | Kani bound           | Creusot replacement                                                                                          | Status |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------ | ------ |
| `every_displaced_label_is_the_reference_prefix_entry` | inserting into a window that holds the first rows of a ranking leaves the first rows of that ranking with the row inserted (`insert_prefix`) | 5 slots, `u8` scores | `template_labels::every_displaced_label_is_the_reference_prefix_entry` over `window::insert`, every capacity | proved |
| none                                                  | inserting every row into a free window leaves the first rows of their stable ranking (`fold_prefix`)                                         | —                    | `template_labels::the_window_is_the_prefix_of_the_stable_ranking`                                            | proved |

## Editor template projection (`crates/vize_incremental/src/template`)

The editor passes its `SourceBlock` body's bytes to the shipped
`projection::authored` kernel. It checks order, bounds and the two UTF-8
boundaries directly, then shifts each endpoint by the block's base. This
keeps the proof on bytes and avoids trusted specifications for `str::get`,
`str::is_char_boundary` and `str::as_bytes`. The caller's `&str` supplies valid
UTF-8; `SourceBlock` supplies `base + body.len() <= u32::MAX`.

The candidate contracts use `davinci_unicode::boundary`, which walks whole
UTF-8 forms, and its proved lead-byte and end-boundary lemmas. The package
`tests/formal/creusot/editor-projection` compiles the product's kernel by
ordinary module discovery. The Kani harness remains in
`07-ir-pass-composition.yml` and compares that same byte kernel with
`str::get`, including cover checks for the successful and refused cases.
Actual-kernel certificate discovery closes eight named conditions, and the
full workspace replay passes. The omitted-end-boundary mutation introduces a
ninth length condition, which must also close while the product postcondition
fails. Completed mutation checks and product qualification are still pending;
this row is not yet counted as qualified.

| Kani harness                                                  | Law                                                                                             | Kani bound                         | Creusot replacement                                                                                                           | Status                                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `all_utf8_ranges_match_the_reference_and_fit_the_source_file` | `authored` accepts exactly ordered scalar-boundary ranges and shifts both ends without overflow | 5 bytes, whole `u32` base and ends | `template/creusot.rs::all_utf8_ranges_match_the_reference_and_fit_the_source_file` over the shipped byte kernel, every length | replayed; mutation qualification pending |

## Template line breaks (`crates/vize_glyph/src/template/formatter/suppression`)

No Kani harness stated these laws. `LineJoiner::open` decides how two
template chunks join from the whitespace between them: it asks
`is_single_line_break_gap` first and falls back to
`whitespace_gap_line_breaks`. Creusot root: `suppression/creusot.rs`. Both
kernels carry their contracts in `suppression/gap.rs`, the module they moved
into so the proof crate compiles them alone. The line breaks are counted
after the HTML input stream's newline normalization (§13.2.3.5): a CR LF
pair and a lone CR are one break each. Creusot 0.14 stops on the slice
patterns `is_single_line_break_gap` used and has no spec for `Iterator::all`,
so it reads the tail with an index loop. A Rust test pins the loop to the
slice-pattern form on every gap of up to seven bytes over space, tab, LF, CR
and a letter.

| Kani harness | Law                                                                                                                            | Kani bound | Creusot replacement                                                                                                | Status |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------------------ | ------ |
| none         | a gap of whitespace counts its normalized line breaks, saturated at 255, and any other gap counts none                         | —          | `glyph_line_breaks::a_blank_gap_counts_its_normalized_line_breaks` over `whitespace_gap_line_breaks`, every length | proved |
| none         | the single-break fast path accepts exactly a break first, one break, and spaces or tabs otherwise, so it agrees with the count | —          | `glyph_line_breaks::a_single_line_break_gap_counts_one_break` over `is_single_line_break_gap`, every length        | proved |
| none         | a byte appended to a gap adds at most one line break and removes none                                                          | —          | `glyph_line_breaks::line_breaks_grow_by_at_most_one_per_byte`                                                      | proved |

## Recovery cursor window (`crates/vize_incremental/providers/graph/src/recovery/positions`)

Kani file, deleted with its harness and its `ir-graph` workflow step:
`positions/kani.rs`. Its bound was five cursors. Creusot root:
`positions/creusot.rs`, over the contracts of the shipped
`window::matching_positions` and `window::skip_below`. Creusot 0.14 has no
spec for `partition_point`, so `skip_below` writes out the search
`partition_point` runs and reads with `get_unchecked`; its loop invariant is
the bound (see the unsafe preconditions below). The law is the window's
declarative meaning, as the harness stated it: the window starts after
exactly the cursors before the record and holds exactly the cursors the
record covers, a nonempty record its half-open interval and an empty record
the cursors at its position. It holds for every number of cursors and every
`u32` endpoint, and for a reversed record, which covers none.

| Kani harness                           | Law                                                                                                                                                                                                                       | Kani bound                       | Creusot replacement                                                                                                 | Status |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------ |
| `window_matches_each_requested_cursor` | for sorted cursors, the window is in bounds, starts after exactly the cursors before the record, and holds exactly the cursors the record covers (a nonempty record its half-open interval, an empty record its position) | 5 cursors, whole `u32` endpoints | `recovery_positions::window_matches_each_requested_cursor` over `matching_positions` and `skip_below`, every length | proved |

## Laws no harness states yet

These are added where tractable, after the ports: lossless L1 render equals
source, span monotonicity, and lowering totality. Each gets a row here when
its proof or oracle lands.

The remaining source-map lookup and VLQ kernels below are verified by
Kani in `davinci-kani.yml` (`source-coordinates`), each against a spec
written from the format's definition. The VLQ writer appends to
`CompactString`, and `SourceMap` sorts and searches with `sort_by_key` and
`find_map`, which have no Creusot specification. The span, range and
mapping laws are proved instead; see
[L0 spans and source ranges](#l0-spans-and-source-ranges-davincivize_l0src).

The two CSS string-body rows are verified in `davinci-kani.yml`
(`css-string-bodies`) on `crates/vize_atelier_sfc/src/css/string_body.rs`, the
step both scoped CSS scanners take inside a quoted string. A Kani step is
enough here: the step has no loop, and the four-scalar walk holds every
backslash run of length zero to three before a quote.

The UTF-16 column, line-terminator and whole-string lookup kernels are proved
by Creusot, for texts, tables and segment lists of every length. Kani could
not check the lookups: harnesses for `LineIndex` over three to five bytes,
and for the emitter's line table, lookup and segment resolution over three to
six bytes, exceeded 8 GB in CBMC. The proofs are about byte-slice kernels the
product calls. Each `&str` entry point (`utf16_len`, `prefix_len`,
`utf16_offset`, `LineIndex::line_col`, `LineIndex::line_col_to_offset`,
`SourceMapBuilder::finish`) passes its bytes, which are UTF-8, to them:

- `line_index/code_units.rs` and `line_index/line_table.rs`, proof package
  `line-index`, root `line_index/creusot.rs`;
- `write/line_endings.rs` and `write/source_positions.rs`, proof package
  `source-map`, root `write/creusot.rs`.

The UTF-8 and UTF-16 facts are logic functions in the `unicode` proof package,
written from the Unicode Standard (§3.9, Tables 3-6 and 3-7): the length of
the form a lead byte begins, and the code units of its scalar. Its lemmas
mirror `tests/formal/source-map/Coordinates.lean` (`appended`, `accounted`),
and `line_index/creusot.rs` mirrors `column_exact`. The emitter's line starts
refine `starts` in `LineBreaks.lean`, extended with LS and PS. std's
`is_ascii`, `chars` and `is_char_boundary` have no Creusot specification, so
the kernels count units one lead byte at a time in `for` loops over the slice
and test ASCII with a running maximum. Both loops vectorize. `LineIndex::new`
keeps `memchr`, which Creusot cannot read either: the lookups take its table
as a precondition (`lf_table`), and a Rust oracle checks the table.
`resolve_positions` takes the segments sorted by generated offset, as
`finish` sorts them. The Kani files `line_index/kani.rs` and `write/kani.rs`
are deleted.
`tests/tooling/formal-harness-coverage.test.ts` holds that a workflow runs
every Kani harness in the repository.

| Kani harness                                                        | Law                                                                                                                                                                      | Kani bound                                       | Creusot replacement                                                                                                                                                           | Status |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `vlq_digits_decode_to_the_encoded_value`                            | the VLQ writer appends base64 digits only, sets the continuation bit on all but the last, is minimal and decodes back                                                    | whole domain (`i64` except `MIN`)                | none                                                                                                                                                                          | kani   |
| `line_break_len_is_the_width_of_the_terminator_at_the_offset`       | the emitter's line step is 2 at CR LF, 1 at LF or a lone CR, 3 at LS or PS, and 0 anywhere else, including inside a scalar or past the end                               | 4 bytes, whole `usize` offset                    | `source_map::line_break_len` over `line_endings::line_break_len`, every text and offset                                                                                       | proved |
| `utf16_offset_is_the_boundary_with_that_many_units`                 | `utf16_offset` returns exactly the scalar boundary with that many UTF-16 units, and `None` for any other column                                                          | 4 bytes, whole `u32` column                      | `line_index::offset_of_units` over `code_units::offset_of_units`, every text and `usize` column                                                                               | proved |
| `utf16_len_counts_the_units_of_every_scalar`                        | `utf16_len` counts two UTF-16 units for a four-byte scalar and one for any other                                                                                         | 4 bytes                                          | `line_index::units_between` over `code_units::units_between`, every text                                                                                                      | proved |
| `utf16_prefix_counts_the_units_of_whole_scalars`                    | `prefix_len` counts the units of every scalar that starts before the offset, a mid-scalar offset counting that scalar whole, so it never panics and is monotone          | 4 bytes, whole `usize` offset                    | `line_index::units_between` over `code_units::units_between`, every text and offset                                                                                           | proved |
| `source_map_to_generated_uses_the_mapping_that_contains_the_offset` | `SourceMap::to_generated` translates through the first mapping in source order whose source range contains the offset; ranges may be empty, inverted or overlap          | any 3 mappings, any insertion order, whole `u32` | none                                                                                                                                                                          | kani   |
| `source_map_to_source_shifts_into_the_file_without_overflow`        | `SourceMap::to_source` adds the block offset to the first mapping that holds the generated offset, `None` past `u32::MAX`, and never overflows                           | 2 mappings of any shape, whole `u32` values      | none                                                                                                                                                                          | kani   |
| `a_string_body_changes_only_at_a_backslash_or_its_quote`            | the scoped CSS string-body step leaves the string only at its opening quote and escapes only after U+005C; every other scalar, including U+0122 and U+0127, is content   | whole domain (every scalar, both quotes)         | none                                                                                                                                                                          | kani   |
| `a_string_ends_at_its_first_unescaped_quote`                        | a scoped CSS string ends at the first opening quote preceded by an even run of backslashes (CSS Syntax 3, "consume a string token")                                      | every body of 4 scalars                          | none                                                                                                                                                                          | kani   |
| none                                                                | `LineIndex::line_col` is the LF count before the offset and the UTF-16 units from that line's start; `line_col_to_offset` is its inverse on scalar boundaries            | —                                                | `line_index::line_col`, `offset_at` over `line_table.rs`; `line_col_is_one_to_one_on_boundaries`, `the_column_counts_the_units_since_the_line_start`; every text and LF table | proved |
| none                                                                | `LineIndex::new` builds 0 and the offset after each LF, in order: the table the lookups require (`lf_table`)                                                             | —                                                | oracle `vize_l0` `line_index::tests::line_starts_follow_every_line_feed` (`memchr`)                                                                                           | oracle |
| none                                                                | the emitter's line table starts a line after every terminator, and `resolve_in_table` and `resolve_positions` give each segment the line and UTF-16 column of its offset | —                                                | `source_map::line_start_table`, `resolve_in_table`, `resolve_positions` over `source_positions.rs`; every text, table and sorted segment list                                 | proved |

## Preconditions of unsafe sites

These laws discharge the precondition of an `unsafe` call in shipped code. No Kani harness stated them; round 1 of the [unsafe record](./2026-11-24-unsafe-model-checking.md) could not bound them in CBMC.

| Law                                                                                                                                                    | Kernel                                                                     | Creusot proof                                                                                                            | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------ |
| the current scope row exists (`current < rows.len()`), so `get_unchecked` and `get_unchecked_mut` read in bounds                                       | `crates/vize_croquis/src/scope/chain/rows.rs`                              | type invariant of `Rows`; `Rows::current`, `Rows::current_mut`; `the_current_row_exists_after_every_transition_sequence` | proved |
| the cursor search keeps `base + size <= positions.len()` with `size >= 1` for any cursors, so both `get_unchecked` reads in `skip_below` are in bounds | `crates/vize_incremental/providers/graph/src/recovery/positions/window.rs` | loop invariant of `skip_below`; `skip_below`, `matching_positions`                                                       | proved |

## Preconditions of unsafe sites

These laws discharge the precondition of an `unsafe` call in shipped code, or its general step. No Kani harness stated them; round 1 of the [unsafe record](./2026-11-24-unsafe-model-checking.md) could not bound them in CBMC.

| Law                                                                                                                                                                                   | Kernel                                  | Creusot proof                                                                                                                                                                                   | Status |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `is_well_formed` decides Unicode Table 3-7 well-formedness (and Kani checks it against `core::str::from_utf8` on every sequence of up to 4 bytes)                                     | `davinci/vize_l0/src/source_io/utf8.rs` | `is_well_formed`, `scalar_len`                                                                                                                                                                  | proved |
| concatenating well-formed sequences, or appending an ASCII byte, yields a well-formed sequence                                                                                        | `davinci/vize_l0/src/source_io/utf8.rs` | `well_formed_sequences_concatenate`, `appending_an_ascii_byte_keeps_a_sequence_well_formed`, `adjacent_well_formed_ranges_concatenate`                                                          | proved |
| an ASCII byte is a whole scalar and splits a well-formed range into two; a range between ASCII boundaries is well-formed; dropping a trailing ASCII byte keeps a sequence well-formed | `davinci/vize_l0/src/source_io/utf8.rs` | `an_ascii_byte_is_a_whole_scalar`, `an_ascii_byte_splits_a_well_formed_range`, `a_range_between_ascii_boundaries_is_well_formed`, `dropping_a_trailing_ascii_byte_keeps_a_sequence_well_formed` | proved |

## Kernel items outside the proof

Compiled out of the proof crate with `cfg(not(creusot))` because they are not
part of a law and Creusot cannot verify them. Each is covered by the named
Rust test.

| Item                                                                                    | Why it is outside                          | Rust oracle                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ReactivityClass::as_str`, `ReactivityClass::from_str`                                  | byte-string matching (`str::as_bytes`)     | `vize_l3` `tests/lattice.rs` `reactivity_folio_roundtrips_canonical_text`                                                                                                                   |
| `ReactivityClass`: derived `Debug`, `PartialOrd`, `Ord`, `Hash`                         | discriminant intrinsics                    | `vize_l3` `tests/lattice.rs` `the_derived_order_is_the_join_order`                                                                                                                          |
| `Tri`: derived `Debug`, `Hash`                                                          | discriminant intrinsics                    | `vize_patina` `html_content_model::tri::tests::truth_tables_are_kleene`                                                                                                                     |
| `Role`, `Step`: derived `Debug`                                                         | discriminant intrinsics                    | none needed: no law, test or diagnostic reads it                                                                                                                                            |
| `Segment`, `ResolvedSegment` (`write/source_positions.rs`): derived `Debug`             | `fmt` calls                                | none needed: no law, test or diagnostic reads it                                                                                                                                            |
| L3 reference `Phase::parse`, `OpKind::parse`, `EdgeKind::parse`                         | string matching (`str` equality)           | `vize_l2_to_l3` `tests/l3_reference_fixture` `committed_graphs_pass_the_independent_checker`, `schedule_contract_codes_match_the_independent_reference` (every committed graph page parses) |
| L3 reference program and trace types: derived `Debug`, `PartialEq`, `Eq`                | discriminant intrinsics; no law reads them | the same fixture tests compare traces and programs with them                                                                                                                                |
| `EffectKind`, `BindingOrigin`, `EscapeKind`: `as_str`, `from_str`                       | byte-string matching (`str::as_bytes`)     | `vize_l3` `tests/lattice.rs` `every_folio_spelling_roundtrips`                                                                                                                              |
| `EffectSet::print`, `EffectSet::parse`                                                  | `fmt::Write`, `str::split`                 | `vize_l3` `tests/lattice.rs` `every_folio_spelling_roundtrips`                                                                                                                              |
| `EffectKind::bit` in the product (`1 << (self as u8)`; the proof crate's twin matches)  | enum-to-discriminant cast                  | `vize_l3` `tests/lattice.rs` `each_effect_discriminant_is_its_set_offset`                                                                                                                   |
| `EffectKind`, `BindingOrigin`, `EscapeKind`: derived `Debug`, `PartialEq`, `Eq`, `Hash` | discriminant intrinsics                    | `vize_l3` `tests/lattice.rs` `every_folio_spelling_roundtrips`                                                                                                                              |
| `EffectSet`: derived `Debug`, `Default`, `PartialEq`, `Eq`, `Hash`                      | `fmt` and `Hasher` calls                   | `vize_l3` `tests/lattice.rs` `effect_set_derives_observe_membership_only`                                                                                                                   |
| `Span`: derives other than `Clone` and `Copy`; `hash_relative`                          | `Hasher`, `fmt` and `serde` calls          | `vize_l0` `span::tests` `hash_relative_matches_derived_hash_of_rebased_span`                                                                                                                |
| `Span::slice` and its `floor_char_boundary`                                             | `str::is_char_boundary`, `str::get`        | Kani `original_source_span_preserves_the_selected_bytes`; `vize_l0` `span::tests`                                                                                                           |
| `SourceRange`: derives other than `Clone` and `Copy`; `Display`                         | `fmt` and `serde` calls                    | `vize_l0` `tests/source_range_intersections.rs` and `source_range::tests`                                                                                                                   |
| `SourceMapping`, `MappingData`, `SourceMap`: derives                                    | `fmt` calls; no law reads them             | none needed: no law, test or diagnostic reads them                                                                                                                                          |
| `SourceMap` methods                                                                     | `sort_by_key`, `find_map`                  | Kani `source_map_to_generated_uses_the_mapping_that_contains_the_offset`; `test_source_map`                                                                                                 |

## Trusted items

No `#[trusted]` item exists in the proof crate or the annotated kernels.
