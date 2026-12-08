# Third-party fixtures

Test corpus submodules use `update = none` so downstream Cargo git dependencies
do not recursively clone them. Their URLs, gitlinks and exact revision pins stay
in this repository. Ordinary `git clone --recursive` and `git submodule update`
also leave these optional fixtures uninitialized. Use the selective hydration
command below, or explicitly pass `--checkout` when updating a fixture submodule.

Projects under `_git/` are read-only upstream test inputs pinned by repository/revision manifests.
They are not covered by Vize's license. Each project's revision, SPDX expression, and preserved license files
are recorded in `vue-ecosystem-fixtures.json`. The benchmark-only `vue-benchmarks` submodule is
registered separately in `vue-benchmarks-upstream.json`; it adds no ecosystem/App membership,
product oracle, current performance result, or native migration credit.

Do not patch fixture source to make a Vize test pass. Fix Vize itself, then rerun the same pinned
revision. When adding a fixture, keep its upstream license files in the hydrated checkout and declare every
license that applies to the tested source tree.

Pinned fixtures are materialized directly from the registry with
`node tools/support/compat/fixtures/fixture-fetch.ts fetch --fixtures <id>`. The command reads the
same `repository`/`revision` pins, writes the same fixture paths, is idempotent when the checkout is
already current. The non-empty-directory protection applies only to paths that are not Git checkout
roots. A clean checkout at a different revision is repaired by fetching the pin and force-checking
it out. Any tracked or untracked local work makes the checkout foreign instead: `fetch` refuses it
rather than discarding or overwriting local files, so save or remove that work before retrying.
Symlinked fixture paths and symlinked ancestors are refused before any write. Use `list` or `status` to inspect the manifest selection before fetching. Lanes that exercise upstream test applications pass `--recursive`, which hydrates any submodules inside the pinned upstream checkout; those nested pins are still fixed by the pinned top-level revision.
Manifest/direct hydration is the canonical path for ordinary automation and local fixture setup. The legacy
submodule metadata still mirrors the same pins while the canonical Davinci object-cache evidence is migrated;
that remaining cache path is the only intentional submodule-dependent lane and is retired separately.
Local commands that inspect the canonical Davinci object-cache evidence therefore still require the legacy
submodule metadata/objects; ordinary fixture consumers should use `fixture-fetch.ts` instead.

If an upstream revision publishes no license, record `NONE` with no license files instead of
guessing a license. The entry remains an external, read-only pinned checkout and does not grant permission
to copy or redistribute its source as part of Vize.

`compat-baseline.json` is the per-PR drop-in compatibility ratchet baseline: the accepted
vize/vue-tsc typecheck divergence over pinned probe workspaces cut from the hydrated vue-parity
fixtures. `tests/tooling/compat-ratchet.test.ts` recomputes the divergence on every PR and only
allows it to hold or improve; regenerate with `UPDATE_COMPAT_BASELINE=1` after intentional
compatibility improvements or pinned toolchain moves.

`vite-plugin-vue-option-parity.json` is the intentional-gap ledger behind the `@vizejs/vite-plugin`
drop-in claim: one entry per documented `@vitejs/plugin-vue` option, `Api` member, and plugin hook,
each recorded as `honored` (with the behavioral probe that proves it),
`intentional-divergence` (with a reason), or `unimplemented` (with issue #3227 and a reason).
`tests/tooling/vite-plugin-vue-option-parity.test.ts` re-enumerates the pinned upstream surface and
fails when an entry is missing, so a new or newly honored option cannot pass unrecorded.

`fixture-compatibility-ledger.json` joins every pinned gitlink to its ecosystem-matrix and App E2E
memberships. Each project also has explicit `dialectCoverage`: `unknown`, or `partial` with
evidence-backed presence claims. Partial project presence never classifies every source file or
counts as a per-case zero-fallback pass. A pinned `package.json` Vue declaration proves version
selection for that project, not authored syntax or a passing build. The ledger separately records
evidence-backed Vue
generations, API styles, Nuxt macros, and test oracles. Capability presence, exercised behavior, and runtime verification are independent levels:
finding source text never promotes a project to runtime coverage. Run
`node tools/support/compat/fixtures/fixture-compatibility-report.ts` for the deterministic coverage report. Any
unknown, unverified, or excluded compatibility dimension must retain a reason and tracking Issue.

`davinci-remarks-baseline.folio` is the TS-32 optimization-remarks baseline (Davinci P3-13): every
remark the L2 transform pipeline emits over the in-repo `.vue` fixtures (`_git` excluded), keyed by
file. `cargo test -p vize_l1_to_l2 --features davinci-differential --test davinci_remarks_corpus`
requires exact equality; re-bless with `UPDATE_REMARKS_BASELINE=1`, which refuses any
`applied → missed` transition not explained in the baseline's `[remarks-corpus.explained]` section.

`davinci-s3-remarks-baseline.folio` is the same gate for L3 extraction (Davinci P3-10): every
`s3.extract-placements` remark the `-O3` L3 optimization pipeline emits over the same sweep.
`cargo test -p vize_l2_to_l3 --test davinci_l3_remarks_corpus` requires exact equality and re-blesses
under the same `UPDATE_REMARKS_BASELINE=1` rules.
