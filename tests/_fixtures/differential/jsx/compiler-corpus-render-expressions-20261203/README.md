# Render expression compiler corpus successors

These are exactly two additive Native VDOM successors captured from source
`356d3248d435ce762380322ec086e17c82c799aa` in
[Actions run 46972476827](https://github.com/ubugeeei-prod/vize/actions/runs/46972476827).
The original manifest, both original `App.jsx.txt` files and every original
`modules.expected.json` remain unchanged. Their original hashes are retained in
`review.json` and in the executable authentication helper.

For #12477 the VDOM successor preserves the original callback statements and
all three native `Array.map` parameters, emits the owned `li` VNodes and clears
the two obsolete VDOM refusals. For #11714 the embedded fragment remains a
Fragment VNode, with its authored nested child-array shape, and its arbitrary
host descendants carry no speculative patch flags. The complete other three
target packets, including unsupported-target diagnostics, remain byte exact.

`babel-runtime-reference.json` was captured from the **original exact corpus
sources**, using Babel 7.29.0, JSX plugin 2.0.1 (`optimize: false`) and explicit
production and development Vue 3.6.0-rc.10 runtime entries. Their hashes and an
enabled-development warning control are recorded. The controller in
`jsx-compiler-corpus-successors.ts` exercises initial mount, three updates and
unmount, including list resizing, name changes, empty lists, input values and
escaped text. Each full trace records DOM, input.value, raw VNode type/children,
props, patch flags, dynamic props/children, getter/map/VNode creation order and
warnings. Actual hosted VDOM output matches all 20 phase observations.

`napi-packets.json` retains all eight complete normal-NAPI packets for these two
sources. They equal the hosted Rust packets, whose unmodified bytes are stored
as `modules.render-expressions-v1.expected.json` beside each original corpus
case. The original embedded packet is an active raw-VNode negative control;
the original #12477 packet still demonstrates the prior diagnostics and raw
JSX. Replay, mutation and custody controls live in
`tests/tooling/jsx-compiler-corpus-successors.test.ts`.

This authenticates the two exact VDOM changes. It is not performance evidence,
broader compiler completion or execution proof for the other three targets.
