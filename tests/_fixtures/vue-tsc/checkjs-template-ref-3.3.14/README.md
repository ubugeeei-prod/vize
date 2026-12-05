# Current upstream observations and authored product contracts

These are separate roles. The original authored expectations in the checkJs
and template-ref tests remain unchanged. Sixteen actual Vize observations
(four JavaScript cases and six variants with both explicit and generated
imports) match those complete original expectations.

The independent current vue-tsc observation has exactly three differences:

- With project `checkJs`, the JavaScript template's two `never` member errors
  are absent. Its script error and all TypeScript-file errors remain.
- A leading `@ts-check` has the same two missing JavaScript template errors.
- The plain `{ value }` constant's error displays an additional intersection
  type. Its diagnostic code, authored range and member name remain.

All ten upstream scenarios are retained as complete inputs, raw stdout/stderr,
statuses and original expectations. Seven remain identical under the original
tests' comparisons. Tests validate the complete raw streams, rather than
rewriting either engine's diagnostic message. Vize's two member errors and
original plain-constant error stay required.

The observed providers are vue-tsc and language-core 3.3.14, TypeScript 6.0.3,
and compiler-dom/shared 3.5.45 inside the vue-tsc process. Workspace Vue types
come from Vue 3.6.0-beta.10. The separately resolved compiler-sfc is also
3.6.0-beta.10; it is not the parser loaded by vue-tsc. `profile.json` pins
package and observed entry/source hashes, including the workspace Vue entry
and declaration files. A changed provider, authored input, original baseline,
exit status or raw output fails qualification.

Raw files were copied without rewriting from [run 47493719228](https://github.com/ubugeeei-prod/vize/actions/runs/47493719228),
job 145591986847, artifact 15921707568. The diagnostic checkout is
`802eebd8e0420f0e44506ff09a301cad5c91def6`; it differs from product source
`463bb1ce6fa9ba3354a14314bfbb88d2404db05c` only in the temporary observer and
manual workflow. It uses the original frozen dependency hydration and the
original `cargo build --profile ci -p vize --features legacy` recipe.
Diagnostic workspaces were retained under `/tmp` rather than the original
repository `target/vize-tests` directory. Original writer bodies and inputs
are recorded in `source-inputs.json.txt` and the observation packets.

The actual CLI hash is
`22e95ba14dd7145d11e8ac7560c055d0e8222352b79ed9be40c9666863808130`;
the actual Corsa hash is
`4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4`.
`product-binaries.json.txt` preserves their paths and complete build receipt.
These diagnostic receipts do not replace compiler history, published-package
acceptance, or qualification of a later source revision.
