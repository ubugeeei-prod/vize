# Mixed document callback audit

This owned 16-vCPU job captures the actual ordered warning/error packets from
the current Patina source and the independent frozen original policies. It runs
the real `mixed_document_phase` Rust unit test without replacing its equality
assertions, normal Cargo test profile or default features.

The battery registers each affected document rule before and after the real
`vue/valid-v-on` rule, then every authored order of all four rules. JSX and TSX
produce 60 complete packet pairs across three nested nodes. Every packet is
printed and retained before assertions. The original side must contain at least
two warnings and exactly three errors from `vue/valid-v-on`, with no parser
diagnostics. No span sorting or projected diagnostic subset serves as an oracle.

The initial source adds this audit only; its runtime is unchanged from
`b9e07b64da3cdfdd14245a8f238f29ef03dd77c8`. The mixed-order regression remains a
source hypothesis until the actual hosted packets confirm or reject it. Any
ordering repair must follow that evidence and pass the same full equality gates.
The job fails on compile/test failure, missing packets, wrong error owners or any
complete-packet mismatch. No expected-failure waiver is used.

Compiler, lock, config, exact source, original-policy hashes, real Cargo command,
stdout/stderr and all raw packet pairs are retained for 90 days, including failed
runs. This functional audit provides no performance, native-default, full-rule,
issue-completion or stability credit. Existing integration and Clippy gates stay
required. No local native build or timing is needed.
