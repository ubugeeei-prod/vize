# Mixed document callback audit

This owned 16-vCPU job captures the actual ordered warning/error packets from
the current Patina source and the independent frozen original policies. It runs
the real `mixed_document_phase` Rust unit test without replacing its equality
assertions, normal Cargo test profile or default features.

The battery registers each affected document rule before and after the real
`vue/valid-v-on` rule, then every authored order of all four rules. JSX and TSX
produce 60 complete packet pairs across three nested nodes. Every packet is
printed and retained before assertions. The original side must contain exactly
three static-attribute, two depth or three restricted-element warnings for the
registered subset, and exactly three errors from `vue/valid-v-on`, with no parser
diagnostics. No span sorting or projected diagnostic subset serves as an oracle.

Initial audit source `8125a4eed116f7225395f256d79f4301cd1cb981` changed no runtime
from `b9e07b64da3cdfdd14245a8f238f29ef03dd77c8`. Hosted run `46162281333`, artifact
`15272379990` (SHA-256
`33896c679066100928f4541118a4c85c043973c27caf03911988d3ae7d51b75f`), captured all
60 full before pairs. All mismatched in order while each complete diagnostic,
filename and count remained identical. Document warnings that preceded the
legacy element errors became interleaved after the partition merge.

The repair explicitly retains the original JSX template callback phase for the
three affected document rules, including enabled empty configured instances.
Their original hooks call the same shared policy. This is retained legacy
fallback with no native or zero-fallback credit. The capability defaults false;
non-document rules do not query it. Global sorting and SFC dispatch are unchanged.
The same full ordered equality gate must pass again on the actual repair.
The job fails on compile/test failure, missing packets, wrong error owners or any
complete-packet mismatch. No expected-failure waiver is used.

Compiler, lock, config, exact source, original-policy hashes, real Cargo command,
stdout/stderr and all raw packet pairs are retained for 90 days, including failed
runs. This functional audit provides no performance, native-default, full-rule,
issue-completion or stability credit. Existing integration and Clippy gates stay
required. No local native build or timing is needed.
