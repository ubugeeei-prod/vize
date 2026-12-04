# Module-wide reactivity imports from the original parser

Refs #6844. In the public SFC compiler, moving
`import { ref as r, reactive as state } from 'vue'` below declarations changes
`count` from `setup-ref` to `setup-maybe-ref`, and `model` from
`setup-reactive-const` to `setup-maybe-ref`. Both setup and paired ordinary
scripts reproduce the difference on unchanged production source
`9c51bffef517f75d4cc92010781a633377960fc6`. Vue 3.5.35 `compileScript`
classifies both import orders identically. JavaScript imports have module-wide
bindings regardless of their authored statement position.

The original parser already collects complete decoded import entries during
that same parse. Expose a shared view through its admitted observation and
deliver those entries to the existing read-only L2 observer before statement
events. The paired observer forwards this event to both members. Vue setup
and ordinary observers initialize their existing alias table from these
entries; import statement events still emit binding rows in authored order.
There is no second parse or AST walk, and no additional alias table. Type-only,
default, namespace and non-Vue imports retain their distinct classifications.

The import view conveys original syntax facts. It grants no native owner,
semantic insertion capability, or proof that the whole L2 file is complete.
The admitted observation retains the original source, profile, diagnostics
and module-record ownership. Copies of decoded alias strings remain borrowed
from the original arena; no source scan or spelling-based reconstruction is
introduced. Source-wide imports remain in place when an individual walked
statement rolls back.

The public laws compare complete binding metadata for DOM, SSR and Vapor at
each import position and for paired scripts. Both fail on unchanged production
source and pass with this bounded repair. Separate original-parser, native
observer and paired rollback laws cover the metadata delivery. These local
functional observations do not qualify performance, historical differential
coverage, hosted checks, protected integration or the complete script migration.

The native observer also covers an escaped string-named import, escaped local
alias and escaped module request in both declaration orders. It classifies
the call from the original decoded atoms while retaining the exact authored
binding spans after a nonzero Unicode prefix. This does not add whole-File
completion credit to these diagnostic observer facts.

The public composition law in `script_binding_import_composition.rs` combines
these escaped imports with the decoded binding-identity provider. It requires
the complete binding map, setup marker and props-alias map to agree in DOM,
SSR and Vapor for both import positions. The separate original whole-result
goldens remain unchanged.
