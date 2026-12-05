# Options binding functional qualification

This is the first proposed functional-only controller for source
`931613c8dc8aed5b251aa56bc67e9caa19c0966e` (#14386, draft). It is authored and
unrun. Publication and one manual dispatch require the owning review. No local
Cargo build or candidate execution was used to prepare it.

The isolated scratch branch reuses the already registered
`.github/workflows/shipped-profile-measure.yml` route; `workflow-route.json`
records the actual default-branch blob and workflow ID. The default/main
workflow is not changed.

The immutable controller is checked out at `github.workflow_sha`, and must also
match `GITHUB_SHA`. The source checkout is independent and fixed to the SHA above.
Rust1.100.0, Node24.14.0, the `ci-opt` profile and default crate features are
explicit. Cargo uses a new isolated target; actual Cargo JSON must identify the
right source manifest, package, target kind/source, feature set, optimized profile,
non-fresh executable and terminal successful build. Rustup's actual toolchain
binaries are recorded; the rustup proxy is never passed as `RUSTC`.

The functional obligations are all mandatory:

- Execute the L2 library and four existing/new Options integration binaries,
  checking compiled, ignored and executed names/counts. Packed-ID layout/native
  Debug and uncertainty-join tests must actually pass. Each direct test ELF receives its owning Cargo package environment/cwd,
  including runtime CARGO_MANIFEST_DIR, and INSTA_UPDATE=no prevents golden edits.
  The binding-projection integration exercises checkpoint/rollback/replay of both native and opt-in
  observations.
- Execute both unchanged JS/TS Options snapshot suites, including the imported
  mixin regression, plus the three owning SFC integration binaries. The original
  snapshot files and original63 counterexample records remain fixed. Eight
  composition controls were appended, giving71 complete public SFC packets.
- Compare142 actual root/child executions of those71 compiled modules with the
  independently authored modules in Vue3.5.35. The runtime compares full host
  trees, warnings and typed enumerable data/props/proxy observations. Vue and its
  dependencies live in an isolated provider outside both source trees; its
  complete bytes/modes/links, lock and archived files are retained and rechecked.
  Actual pre-use resolution and the runtime module URL/hash must select that
  provider. Its exact PKL0.27.2 dependency supplies the unchanged snapshot
  fixture evaluator; ancestor executables are refused.
- Reproduce the original41 authored native observations with the native default
  `OptionsObserver::finish` path. Compare complete, ordered fact Debug strings
  with the unchanged baseline. Every baseline row has facts; `None` is a failure.
  Historical allocation values remain in the frozen baseline file but are not
  measured or used for this functional comparison.
- Run the unchanged original public capture over30 SFCs ×DOM/SSR/Vapor ×maps
  off/on. Compare the entire180-packet envelope to the frozen scope-correct
  predecessor oracle: all emitted code, maps, errors, warnings, options and
  artifacts. No field whitelist or normalization is allowed. Inputs and the
  approved capture module are copied unchanged from the original observer.
- Run strict production Clippy for the two changed crates.

Both full physical tracked-source receipts and Git-bound source archives are
atomically saved before the first build. The source archive contains the entire tracked Git tree, including all runtime
corpus roots, fixtures and snapshots; actual compiled local manifest/package identities must stay
inside that closure. Original Cargo.lock and all effective Cargo config files
are recorded. Only three exact new example-file overlays are admitted, after the
owning tests. Unexpected source/driver changes, ignored files or overrides refuse.

Every command streams stdout/stderr directly to files with an atomic started
receipt before waiting. Successful and failed paths run the source/config/driver,
archive, Vue-provider and actual/retained ELF guards before any success summary.
A hard-killed controller retains explicit not-reached state; it does not invent
an after receipt. Tests include an actual parent SIGKILL during a harmless Python
stand-in first build after both source archives/receipts are saved, plus actual
timeout/failed-start and artifact/profile/packet/custody refusal controls. Control
raw evidence is uploaded together with production raw evidence, including on
failure. No target directory or Cargo cache is uploaded.

This controller has no latency samples, allocation windows or instruction
counters. It cannot clear the original22 standalone,168 prior full-pipeline or
742 four-source deterministic refusals (including309 peak failures), nor normal
product mixed signals. Those old campaigns remain bound to their old sources.
Native declaration compatibility and bounded compiler projection are tested;
inherited literal `Self::keys`/class/module-mutation and general JavaScript
soundness boundaries remain outside the claim.
