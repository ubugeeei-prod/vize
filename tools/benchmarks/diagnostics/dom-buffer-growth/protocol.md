# DOM buffer growth qualification

New diagnostic campaign, independent of the immutable allocation campaign
47494947058 and driver c8aeda441f5b204c611f034d3ae7785bc974fee5. Never merge this
diagnostic ref. Do not push or dispatch before the parent reviews the exact
driver. One Ubuntu job, contents-read permission only, no publication or policy
changes. No local compilation or dependency installation.

Before: d5c51538eac2541435e97ad87f195560233708fd.
Candidate: be34949462a5567fa201ec84a73b32bf10f0aa55.
Every tracked tree entry is compared: only DOM artifact buf.rs, buf/links.rs,
and the meaningful buf/tests.rs regression may differ. Root manifests, lock,
config, budgets and the canonical gate script must be identical. Candidate
observer and canonical checkouts must have identical tracked trees.

All seven original allocation input payloads are extracted from each exact
source and checked against pinned-inputs.json. Four correctness controls are
copied verbatim from existing tested source fixtures, with raw UTF-8 length,
SHA256, source-file SHA256 and source-literal or JSON-field selectors recorded
in controls.json. The hosted source must reproduce every selected control.

The four controls are:

- Quote escaping in the resolved component name from string_literal_tests.rs.
- Backslash escaping in the resolved custom directive name from that file.
- The exact SVG CDATA/Unicode fixture from l4_recorded_links.rs, with `msg`
  following multibyte text in the authored source.
- The exact comment-literal fixture from native-dom-file-vue-3.5.35.json,
  containing both a Japanese character and the astral flower character.

No new grammar is invented. UTF-8 source positions are pinned as byte offsets
and independently emitted using Rust char_indices, not inferred from UTF-16
or character counts. Each Unicode position requires an actual recorded link
covering it or following it, with the source range and link index retained.

The identical observer is injected only as an untracked vize_l1_to_l2 example
in before/after source checkouts. No extra Cargo feature flag is added; the
existing example/dev-dependency feature graph remains as declared and the
actual Cargo compiler-artifact features are saved. In particular, the public
recording API is ungated and needs no new legacy feature activation.

For all three original emitter fixtures and all four controls, the observer
requires zero parse errors and lowering diagnostics. It uses the original
parse/lower/run_transform/emit_dom benchmark API for plain output, then the
public emit_dom_source_recorded_with_options_slot_scope_environment_and_syntax
with VUE3 capabilities, default options, Standard syntax, no preflight and no
budget observation. Recorded and plain DomEmit values must be identical.

The observer retains separate preamble/code bytes, public assembled module
bytes, structural section boundaries and helper imports, raw ordered links
and composed tuples, merged links, standalone and merged Source Map v3 bytes.
Both maps must contain mappings; recorded links must be nonempty. All emitted
and authored link endpoints must be valid UTF-8 boundaries. Link arrays also
have their exact Rust JSON serialization saved, preserving order and values.

Before/after comparison directly compares every text/map/serialized-link byte
field and every ordered value field. Capacities are recorded separately and
may change. The original VON body must fail the public capacity bound before
and satisfy it after: capacity <= code length * 3 / 2. This is a meaningful
before/after control, not a guessed reserve size or a speed measurement.

Observer executables come from unique Cargo compiler-artifacts with exact
target name and injected source path, not an assumed output directory. Paths
must resolve inside each independently fresh role target; ELF64 x86_64 and
before/after distinct hashes are checked. Both graphs start absent and are
never restored, cloned or shared. They are deleted only after complete output
and binary/feature custody are saved. Rust 1.100.0, Wild 0.9.0 and bench profile
are used; versions, host config, manifests, locks and profiles are preserved.

The candidate then uses a third pristine source checkout and independent fresh
target to run the exact existing canonical allocation-gate.sh. Commands, flags,
inputs, measured windows and budgets are unchanged. The original && chain runs
the three Musea producers/comparator only if the seven preceding gates pass.
Any red remains red; no extra Musea producer or budget reset is substituted.
Actual Cargo Running executable paths/hashes, raw logs and reports are saved.
An exit-zero canonical result also requires the actual executed davinci_art
binary receipt alongside all three Musea reports.

After canonical metrics, even if the canonical step is red, the same candidate
target runs exactly:

```sh
cargo test --locked --profile bench -p vize_l4 --lib \
  rendered_event_body_bounds_spare_heap_without_changing_code -- --nocapture
```

The receipt requires exactly one passing test, zero failures/ignored tests,
the intended test name and an actual executed unit binary inside that target.
The same already-built unit binary then runs filters `string_literal_tests`
and `newline_`. Each must pass exactly three existing tests with zero failures
or ignored tests. Separate raw logs/statuses and the same binary hash are saved.
These source-owned output/Unicode oracles add no new producer or compilation.
The unit does not replace or hide the canonical result. Normal source PR CI
owns the instruction ceilings; no extra instruction producer is dispatched.

Final custody and artifact upload always run. Hidden files are explicitly
included so .cargo source configs are retained. Executable bytes are not
uploaded. Original raw outputs and any red outcomes remain reviewable; no
normalization, baseline refresh, wall-time comparison or speed claim is made.
