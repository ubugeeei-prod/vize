# Tailwind line wrapping: Tailwind files only, formatter width (#14552)

With `vize@0.857.0 lint --no-config --preset all`,
`ecosystem/tailwind-enforce-consistent-line-wrapping` reported the plain BEM class list of
`Card.vue.txt` ("longer than 80 characters") in a project without Tailwind, while the other
`ecosystem/tailwind-*` rules stayed quiet. It also measured against 80 columns when the
formatter's `printWidth` was 120.

The rule now uses the same opt-in as the design-system rules: it checks a file only when
`linter.tailwind.entry` applies to it. Its default print width is the formatter's effective
`printWidth` (presets and the legacy `fmt` alias included, 100 when unset); an explicit
`printWidth` rule option still wins. `cases.json` lists each config, the linted source and the
messages the rule must report for `src/components/Card.vue`.
