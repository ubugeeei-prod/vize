//! Exact committed battery census and its append-only change accounting.

use super::super::JsxComparison;
use super::BatteryCensus;

/// The committed census. Re-pinned deliberately, in both lanes at once.
pub const PINNED_BATTERY_CENSUS: BatteryCensus = BatteryCensus {
    templates: 37,
    rule_fixtures: 869 + 38 + 1 + 1 + 5 + 1 - 5
        + 2
        + 1
        + 1
        + 2
        + 7
        + 3
        + 15
        + 4
        + 2
        + 2
        + 6
        // Configurable button types add three focused literal fixtures.
        + 3
        + 1
        + 5
        + 2
        + 5
        + 3
        // Dynamic class counterpart coverage adds one literal fixture.
        + 1
        // Conditional class branches add one non-colliding control fixture.
        + 1
        // Compatibility template rules add two focused literal fixtures.
        + 2
        // Mapped-rule parity regressions add nine distinct literal fixtures.
        + 9
        // Promise-chain ownership adds one complete script-rule fixture.
        + 1
        + 3
        + 7
        // Review regressions add three literal fixtures.
        + 3
        // Configurable v-if/v-for policy adds one distinct literal fixture.
        + 1
        // External accessibility compatibility adds four literal fixtures.
        + 4
        // Review corrections add one literal fixture.
        + 1
        // Reference literal readings add two literal fixtures.
        + 2
        // Directive parity regressions add 7 literal fixtures.
        + 7
        // Plugin-faithful a11y handler fixtures add one literal fixture.
        + 1
        // Script setup macro validity adds three literal fixtures.
        + 3
        // Default-prop and ARIA role compatibility add nine literal fixtures.
        + 9
        // Accessibility and explicit-slot parity add one literal fixture.
        + 1
        // Native `is` attributes retain attribute-name validation.
        + 1
        // Duplicate-class report nodes add one multi-part literal fixture.
        + 1
        // Same-name bindings add two literal fixtures: both spellings with a
        // modifier, a property bind and a longform bind.
        + 2
        // Component `for` IDs add six literal fixtures.
        + 6
        // Template rule options add one literal fixture.
        + 1
        // Slot fallbacks in template loops move their one literal fixture
        // into the loop over the n8n witnesses.
        - 1
        // Static attribute options add one extractable literal fixture.
        + 1
        // The dynamic slot template list control adds one literal fixture.
        + 1
        // Scope-variable `v-model` tests add one literal fixture.
        + 1
        // Bound literal caption tests add five literal fixtures.
        + 5,
    // Original 1057/87 census plus non-literal calls in valid_v_slot (3 + 1),
    // require_toggle_inside_transition (3), the v-else-if/v-is/v-pre rules (38
    // templates over 42 calls, one `v-pre` helper, #8856) and v_bind_style (one
    // `.prop` template, one fix helper call). The kebab-case KeepAlive child
    // control adds one literal template (#9076). The v-on modifier regressions
    // add five literal templates: nativeish without a handler, custom.stop,
    // Custom, custom without a handler, and custom with a handler (#9203).
    // Their six additional dynamic-template calls retain the complete modifier
    // matrices in rule tests; the scanner deliberately records those as skips.
    // KeepAlive's complete source/repair packets add five nonliteral calls;
    // their explicit loops remain in rule tests, and all literal samples remain.
    // Empty binding values add one nonliteral call over seven real-parser
    // inputs; that loop and the complete CLI reports run in ordinary tests.
    // The `@vue:` vnode-hook exemption adds one literal template over two calls.
    // placeholder-label-option's rewritten unit tests (#9749) loop over
    // template lists: five fewer literal templates and one more nonliteral call.
    // The combobox exemption tests (#9750) add three nonliteral calls.
    // Dynamic slot v-for key ownership (#9924) adds two literal templates.
    // Patina rule guards (#9870, #9871) add one nonliteral call and skip.
    // Patina output policy coverage (#9869, #9874) adds one literal template.
    // Patina fix regressions (#9872/#9873) add five helper-driven calls whose
    // complete authored sources and edits are asserted by the focused tests.
    // HTML quote escape coverage (#6097) adds two focused calls; the source
    // variable remains an intentional scanner skip while the literal dedups.
    // The attribute-hyphenation range regression adds one nonliteral call.
    // Kebab-case and `is`-cast v-on listeners (#10822) add one literal template;
    // both are counted in the final `+ 2`.
    // Dynamic-role regression matrices (#10926) add two nonliteral calls;
    // all eleven inputs execute in focused tests while literal coverage stays exact.
    // The pinned 37-case / 148-whole-packet listbox controller (#10925) adds
    // one dynamic legacy.lint_template(&source) call and one scanner skip.
    // All 913 existing literal fixtures remain; native/legacy host tests and
    // 298 source CLI processes independently retain the complete new packets.
    // Native input-label history adds seven nonliteral legacy calls: three
    // original/pair/requery calls and two each for duplicate/select controls.
    // Their complete outputs run in the focused native tests; each remains
    // honestly counted as a variable-input skip in this literal-only scan.
    // Native placeholder-option history adds three nonliteral legacy calls:
    // the original snapshot query, complete pair baseline and pair requery.
    // All four whole originals and the policy matrix run in focused tests;
    // their variables remain skips without changing the 913 literal fixtures.
    // Native static-is pairs, disabled controls and refused owners add three
    // nonliteral legacy calls. Their complete Case/Observation tests execute;
    // this literal-only scanner records the three calls as skips, not fixtures.
    // Literal attribute ignoreTags adds eight focused lint_template calls:
    // seven retain source variables and remain counted scanner skips. The
    // unselected-rule control adds one new literal, <MyWidget fooBar="x" />,
    // whose complete Relief/L2 facade comparison contributes four trace lines.
    // The nineteen original attribute tests only move to their owning leaf;
    // their unchanged calls and literal sources remain in the same scan.
    // Native numeric modifier pairs, applied fixes and refusal controls add
    // five nonliteral legacy calls; full source-unit observations execute
    // without adding a literal fixture or original history coordinate.
    // Deprecated-native bare observations, numeric fix requery and disabled
    // controls add three nonliteral legacy calls. All originals stay intact;
    // the literal-only scan counts these calls as skips, not new fixtures.
    // Valid-v-on's whole legacy/native observer adds one nonliteral call;
    // absent-handler unit controls add no literal history fixture or trace.
    // Current native callback controls add eight calls: two literal inputs and
    // six variable-input observations. Every full facade comparison still runs;
    // these add thirteen retained trace lines, not semantic qualification credit.
    // Real-project parity regressions add seven literal fixtures over ten calls;
    // three helper-driven calls remain honest dynamic-input scanner skips.
    // Script-binding and precise-range regressions add three literal fixtures
    // over four calls; the helper-driven call remains an honest scanner skip.
    // Real-project lint parity adds fifteen literal fixtures over seventeen
    // calls; three helper-driven calls remain explicit scanner skips. The
    // receiver and expression-tokenizer regressions add two focused dynamic
    // calls, both retained as explicit scanner skips.
    // The final real-project parity pass adds four literal fixtures and calls;
    // their complete traces add thirty-four lines.
    // The same-element v-if/v-for parity probe adds one nonliteral call and
    // remains an explicit scanner skip while its focused rule test executes.
    // XML-name and Vue 2 slot-scope parity add two literal fixtures and calls;
    // their complete traces add ten lines.
    // Slot outlets and ref reassignment add two literal fixtures and calls;
    // their complete traces add thirteen lines.
    // Scriptless custom-event casing and the real-project accuracy regressions
    // add six literal fixtures, nine calls, three skipped projections, and
    // fifty-one complete trace lines.
    // Generated v-for parser recovery adds one literal fixture over two calls;
    // the source variable is one explicit scanner skip and adds twelve lines.
    // Real-project spread, dynamic-component and foster-parenting regressions
    // add three literal fixtures over four calls; the loop input stays a skip.
    // Recovered-table component evidence and inherited slot iterations add two
    // more literal fixtures and calls over nineteen complete trace lines.
    // Keyed nested-loop and keyed-root slot fallbacks add two literal fixtures
    // and calls over twenty-seven complete trace lines.
    // Dynamic-slot loop identity adds three helper-driven calls. Their complete
    // focused assertions execute while this literal-only scan records skips.
    // Preserving authored table-section cells removes the four trace lines that
    // belonged only to the parser-inserted row and keeps every authored node.
    // Real-project configurable allowances add five literal fixtures over
    // eight calls. Three loop-driven observations remain explicit scanner
    // skips, and the retained facade traces add twenty-nine complete lines.
    // Per-entry regex isolation adds three literal fixtures over four calls;
    // the variable-driven invalid-pattern observation remains a scanner skip
    // already counted above, while the retained traces add twelve lines.
    // External linter compatibility adds three literal fixtures over five
    // calls. Two helper-driven observations remain explicit scanner skips,
    // while the retained facade traces add thirty-two complete lines.
    // Third-party directive, label, anchor and bare-string regressions add
    // seven literal fixtures over nine calls. Two loop-driven observations
    // remain explicit scanner skips, and complete traces add fifty-nine lines.
    rule_fixture_calls: 1057 + 4 + 3 + 43 + 2 + 1 + 11 + 5 + 1 + 2 - 5
        + 3
        + 2
        + 1
        + 1
        + 5
        + 2
        + 2
        + 2
        + 1
        + 7
        + 3
        + 3
        + 8
        + 5
        + 3
        + 1
        + 8
        + 10
        + 4
        + 17
        + 2
        + 4
        + 1
        + 2
        + 2
        + 9
        + 2
        + 6
        + 2
        + 8
        + 4
        + 3
        // Configurable button types add three focused literal calls.
        + 3
        // The 28-rule compatibility wave adds one loop-driven call.
        + 1
        // Dynamic class counterpart coverage adds one literal call.
        + 1
        // Conditional class branches add one non-colliding control call.
        + 1
        // Compatibility template rules add two focused literal calls.
        + 2
        // Mapped-rule parity regressions add thirteen fixture calls.
        + 13
        // Promise-chain ownership adds one complete script-rule call.
        + 1
        + 5
        + 9
        // Merged ownership coverage adds one helper-driven observation.
        + 1
        // Review regressions add eight focused fixture calls.
        + 8
        // Configurable v-if/v-for policy adds two focused literal calls.
        + 2
        // External accessibility compatibility adds four literal calls.
        + 4
        // Review corrections add one literal call.
        + 1
        // Reference literal readings add two literal calls.
        + 2
        // Directive parity regressions add 20 fixture calls.
        + 20
        // Plugin-faithful a11y handler fixtures add one literal call.
        + 1
        // Script setup macro validity adds six complete fixture calls.
        + 6
        // Default-prop and ARIA role compatibility add nine literal calls.
        + 9
        // Missing end-tag parser custody adds one helper-driven call.
        + 1
        // Label association parity adds one helper-driven call.
        + 1
        // Accessibility and explicit-slot parity add three fixture calls.
        + 3
        // Whole-template esquery matching adds one helper-driven fixture call.
        + 1
        // Configurable component-name exemptions add four exact-name calls.
        + 4
        // The v-on-handler-style option tests add one helper-driven call.
        + 1
        // Native `is` attribute-name coverage adds one literal call.
        + 1
        // Upstream static-class node coverage adds one helper-driven call.
        + 1
        // Duplicate-class report nodes add one literal call.
        + 1
        // Static-hidden focusability adds two loop-driven fixture calls.
        + 2
        // Same-name bindings add two literal calls and one table-driven call.
        + 3
        // Nuxt mode suffixes, `v-t` content and a static `is` add two calls on
        // existing literals and four helper-driven calls.
        + 6
        // Component `for` IDs add six literal calls.
        + 6
        // Template rule options add five literal calls.
        + 5
        // Tailwind class-list tests add four helper-driven calls.
        + 4
        // The seeded Tailwind project lints through one helper-driven call.
        + 1
        // The Tailwind line-wrapping tests lint through one helper-driven call.
        + 1
        // Slot fallbacks in template loops lint through one loop-driven call
        // and one helper-driven call in place of their literal call.
        + 1
        // Static attribute option tests add five source lint calls.
        + 5
        // Restricted component tags add three fixture/loop-driven source calls.
        + 3
        // The bare-string target option tests lint through one helper-driven
        // call.
        + 1
        // Grouped v-model targets add two helper-driven calls. Their complete
        // rule assertions execute separately from this literal-only scan.
        + 2
        // Restricted Tailwind class tests share one helper-driven lint call.
        + 1
        // Quoted-key collision vectors add one loop-driven template call.
        + 1
        // Attribute-order option tests lint through one helper-driven call.
        + 1
        // Dynamic slot template children add one loop-driven call and one
        // literal list control call.
        + 2
        // Static and dynamic `is` binding exemptions add one loop-driven call.
        + 1
        // Scope-variable `v-model` tests add two calls.
        + 2
        // Bound literal caption tests add five literal calls.
        + 5,
    rule_fixture_skipped: 87
        + 4
        + 3
        + 1
        + 1
        + 6
        + 5
        + 1
        + 1
        + 3
        + 1
        + 5
        + 1
        + 1
        + 2
        + 1
        + 7
        + 3
        + 3
        + 7
        + 5
        + 3
        + 1
        + 6
        + 3
        + 1
        + 3
        + 2
        + 1
        + 3
        + 1
        + 1
        + 3
        + 3
        // The compatibility scorecard keeps that call scanner-owned.
        + 1
        // Four helper-driven mapped-rule inputs remain explicit scanner skips.
        + 4
        + 2
        + 2
        // The merged helper-driven observation remains an explicit skip.
        + 1
        // Five review inputs are intentionally helper-driven scanner skips.
        + 5
        // Directive parity regressions keep 12 loop-driven inputs as scanner skips.
        + 12
        // Three macro validity controls remain helper-driven scanner skips.
        + 3
        // The missing end-tag parser observation remains an explicit skip.
        + 1
        // The label association observation remains an explicit skip.
        + 1
        // The whole-template esquery observation remains a scanner skip.
        + 1
        // Two new parity observations remain helper-driven scanner skips.
        + 2
        // The v-on-handler-style option observation is a helper-driven skip.
        + 1
        // The upstream static-class node observation is a helper-driven skip.
        + 1
        // Static-hidden focusability loops remain explicit scanner skips.
        + 2
        // The same-name binding tables are one helper-driven scanner skip.
        + 1
        // The four helper-driven suffix, `v-t` and static-`is` calls remain
        // explicit scanner skips.
        + 4
        // Template rule options add four loop-driven calls.
        + 4
        // Tailwind class-list tests add four helper-driven skips.
        + 4
        // The seeded Tailwind project lints through one helper-driven skip.
        + 1
        // The Tailwind line-wrapping tests lint through one helper-driven skip.
        + 1
        // The slot fallback loop and helper remain explicit scanner skips.
        + 2
        // Four static attribute calls use composed or pinned inputs covered by their units.
        + 4
        // Restricted component tag inputs are asserted by their dedicated units.
        + 3
        // The bare-string target option helper is one scanner skip.
        + 1
        // Both grouped v-model target calls compose their source in a loop.
        + 2
        // The restricted Tailwind class helper remains an explicit scanner skip.
        + 1
        // Quoted-key collision inputs are asserted by their complete rule vectors.
        + 1
        // The attribute-order option helper remains an explicit scanner skip.
        + 1
        // The dynamic slot template loop remains an explicit scanner skip.
        + 1
        // The `is` binding exemption loop remains an explicit scanner skip.
        + 1
        // Scope-variable `v-model` tests add one looped scanner skip.
        + 1,
    matrix: 90,
    template_lines: 6316 + 233 + 5 + 10 + 25 + 7 - 49
        + 31
        + 42
        + 4
        + 13
        + 51
        + 18
        + 102
        + 34
        + 10
        + 13
        + 51
        + 12
        + 51
        + 27
        + 29
        - 4
        + 12
        // Configurable button type fixtures retain thirty-six trace lines.
        + 36
        // The dynamic class fixture contributes thirteen retained trace lines.
        + 13
        // The conditional branch control contributes nine retained trace lines.
        + 9
        // Compatibility template rules contribute ten retained trace lines.
        + 10
        // Complete mapped-rule parity traces add eighty-four retained lines.
        + 84
        // Promise-chain ownership retains seven complete trace lines.
        + 7
        + 32
        + 59
        // The merged ownership observation retains nine trace lines.
        + 9
        // Review regressions retain twenty complete trace lines.
        + 20
        // Configurable v-if/v-for policy retains six complete trace lines.
        + 6
        // External accessibility compatibility retains 211 trace lines.
        + 211
        // Review corrections retain fourteen complete trace lines.
        + 14
        // Reference literal readings retain 93 complete trace lines.
        + 93
        // Directive parity regressions retain 48 complete trace lines.
        + 48
        // Plugin-faithful a11y handler fixtures retain fifty-four trace lines.
        + 54
        // Script setup macro validity retains forty-nine complete trace lines.
        + 49
        // Default-prop and ARIA role compatibility retain eighty-eight trace lines.
        + 88
        // Accessibility and explicit-slot parity retain six trace lines.
        + 6
        // Native `is` attribute-name coverage retains five trace lines.
        + 5
        // Authored table rows drop the eighteen trace lines that belonged only
        // to a parser-implied `tbody` or `tr`; every authored node is kept.
        - 18
        // The duplicate-class report-node fixture retains twenty trace lines.
        + 20
        // The two same-name binding fixtures retain twenty trace lines.
        + 20
        // The six component `for` ID fixtures retain forty-one trace lines.
        + 41
        // Template rule options add seven fixture lines.
        + 7
        // The slot fallback literal moved into a loop retires eleven lines.
        - 11
        // The static attribute literal contributes seven retained facade lines.
        + 7
        // The dynamic slot template list control retains nine trace lines.
        + 9
        // Scope-variable `v-model` tests add six template lines.
        + 6
        // Bound literal caption tests add thirty-two template lines.
        + 32,
    restructured: 0,
    jsx: JsxComparison {
        roots: 14,
        refused: 1,
        lines: 118,
    },
};
