# Closed 43-output observation protocol — source plan only

This handoff authorizes no execution. `plan.json` binds the known, source-peer-cleared product candidate **a79f535af576ba015e57214bfc19e742ed2b2e45**, tree **25601641837f62c5aae7b0b103e128c2c2a875c7**. `reviewed:false` and `executionAllowed:false` stay false until the actual dedicated caller is implemented, frozen, peer-reviewed and approved by root. Caller SHA/ref/run fields remain null because that caller does not exist yet. Do not replace this concrete product candidate with a moving branch.

The historical collector checkpoint ac56 is preserved. This lane created only these temporary plan/docs files: no workflow, source helper, Rust code, build, native execution, capture, push or dispatch.

## Reuse the existing hosted caller

Borrow the **existing** `.qualification/canon-fixed-native/capture.ts` and its four Linux controls from **cb0adc2fd1e3379bf430dcc9406ecf0645421681**. Their complete source hashes are in the plan. The capture kernel and tests are byte-identical in bddded. Reuse that kernel and the existing global AbortController/finalization pattern; do not introduce another guardian framework. The fixed-twelve `run.ts`, `verify.ts` and inventory counts are reference flow, not scripts to run verbatim for this different domain.

The donor has honest limits: its 64 MiB raw-log refusal is checked after child exit, not a live quota. It waits up to two seconds for group disappearance before deciding cleanup was needed. It does not supply a strict initial-group-at-close witness or a promise of fsynced raw status. Retain those actual semantics. The product observer's independent inner capture has its existing 32 MiB bound and stricter direct-close witness; do not merge those claims.

The dedicated caller's first step establishes the absolute work endpoint **before checkout or setup**. All three original cohorts, all Cargo builds, all inventories and all observation loops spend the **same** endpoint at first-step +17 minutes. Source/binary finalization uses the existing finalizing path ending at +19 minutes; archive transport has the remaining minute in the 20-minute job. No cohort or post-failure step starts a new fifteen-minute budget. First-step time must be labelled first-step time, not GitHub service `started_at`. Whole-caller review must check setup/finalization/upload behavior; setting an environment variable alone is not a reservation guarantee.

Stage the immutable driver and donor outside the product checkout. Check out the complete actual product source separately. Preserve original HOME and normal cache settings; do not substitute a miniature checkout, project, package graph, fixture, source file or profile.

## Preflight before the first Cargo invocation

Use Node 24.14.0 on Linux x64. Run the exact donor `capture.test.ts`: one healthy zero-exit control and the nonzero/invalid-UTF8, work-timeout and successful-leader/persistent-survivor negatives. All four must execute, with no skips.

Then run these product tests, explicitly rather than through a wildcard:

```text
node --test
  tests/tooling/capture-callable-props-snapshots.test.ts
  tests/tooling/capture-callable-props-transport.test.ts
  tests/tooling/capture-callable-props-final-status.test.ts
  tests/tooling/capture-callable-props-identity.test.ts
```

The candidate has 25 product controls: the previously observed 21 source-only passes plus four Linux process controls. In this caller all 25 must run and pass with zero skips. Together with the donor this is 29 controls. The four product Linux names are enumerated in `plan.json`; a candidate change requires the control count to be reviewed again, not inferred from a filtered run. Retain raw stdout/stderr/status/group records before decoding. Failed, skipped, interrupted or incomplete preflight prevents Cargo.

Pin and record the normal Rust/Cargo 1.100.0, nextest 0.9.146, Corsa package/ELF/version 7.0.2 and resolved Vue 3.6.0-beta.10 package/types/module images. Require `VIZE_TEST_REQUIRE_TSGO=1` and absence of `VIZE_TEST_DISABLE_TSGO`. Keep normal ci/default-feature build recipes and source-controlled configuration; no `CARGO_PROFILE_*` tuning or verbose build flags.

## Source, event and workflow identities

The actual product Git HEAD/tree must match the concrete product candidate before and after. Preserve inherited **GITHUB_SHA** as the actual event/driver identity and **GITHUB_WORKFLOW_SHA** as the actual workflow-file identity. The closed dedicated caller validates its own frozen workflow ref and identities. Do not invent a universal equality rule for production reusable/PR workflows.

The source-peer-cleared a79 adapter already separates these roles. The temporary observer wrapper imports the module from the actual product checkout and calls:

```text
captureCallableProps(PRODUCT_ROOT, COHORT_EVIDENCE_ROOT, COHORT, PRODUCT_SHA)
```

Do not reassign either GitHub identity variable. Unit receipt directories use the event SHA. Raw unit `head` and `compiledHead` remain the honest compile/execution environment SHA. Actual product custody comes separately from Git source boundaries, genuine Cargo artifacts, selected binary hashes, and the frozen compiled unit/capture source hashes. The identity-roles sidecar is emitted only after every raw unit packet validates; raw packets are never rewritten.

The outer caller base environment stays `INSTA_FORCE_PASS=0` before and after. Use the donor's pending-only `INSTA_UPDATE=new`: assertions still compare the unchanged formal images and reject mismatches, while `.snap.new` is retained. Node uses `UPDATE_SNAPSHOTS=0`. Only the product-owned collector `commandEnvironment` sets FORCE_PASS=1 in its closed observed child commands. Record each phase's explicit allowlisted context, including cohort/root/profile/provider/mode and the actual inner receipt. Never dump the entire environment.

## Genuine Cargo artifact JSON and exact targets

Capture each command through the existing cb0 kernel, with raw status before any decoding. These are normal profile-ci builds, not benchmark or specialized builds:

```text
cargo test --locked --profile ci -p vize_canon --lib
  --test patterned_typechecking --test authored_pick_inline_helpers
  --no-run --message-format=json-render-diagnostics

cargo test --locked --profile ci -p vize_maestro
  --test davinci_ts40_projection --no-run
  --message-format=json-render-diagnostics

cargo build --locked --profile ci -p vize --bin vize --features legacy
  --message-format=json-render-diagnostics
```

These are argument vectors, not shell pipelines. The plan contains their exact arrays. No `-vv`, stdout prefix, tee interpretation, synthesized receipt, or concatenation of metadata from separate builds. After successful build and confirmed group drain, place a byte-identical copy of that cohort's raw build stdout at its evidence `cargo.jsonl`. Retain the original build stdout/stderr/status/group files and hashes too. Unknown nonblank producer text refuses after retention; do not strip it to manufacture JSON.

Select the Canon lib test, patterned integration test, authored-Pick integration test, Maestro integration test, and **normal bin/test=false CLI** from their own actual Cargo metadata. Require exact local manifest/source path, target kind, test role, profile directory, executable containment and a unique noncontradictory executable artifact. A test-mode vize executable or a build receipt is not a normal CLI artifact. The normal CLI recipe matches the existing ci/legacy Vue-parity build, with a genuine artifact-JSON sink added by this dedicated caller.

Before original execution, list each actual Rust test binary and prove every exact owner occurs once. The authoritative full filters are the 35 closed entries in `plan.json`: **33 typechecker owners /39 outputs**, **one Maestro owner /three outputs**, **one Node owner /one nine-file output**. Do not discover extra selectors from stdout, accept zero/ignored targets, rename owners, or choose an alternative binary. Record source repository root, each crate manifest root, fixture roots, executable root and command cwd. Pair normal and observation using the existing collector direct-owner cwd recipe at PRODUCT_ROOT; source-peer review must approve that explicit root context. Do not silently substitute the donor native-sixteen package cwd.

## All original normal cohorts precede every forced observation

Execute every exact original owner with FORCE_PASS=0, including later owners after a completed assertion failure. Rust argv is `ACTUAL_BINARY EXACT_FILTER --exact --nocapture --test-threads=1`. Node argv is its exact source-owned `node --test --test-reporter=tap --test-name-pattern=... tests/snapshots/check/ecosystem-products.ts` vector from the plan, with the selected real VIZE_BIN and actual CORSA_BIN.

Raw exit/status/group records must exist before decoding or classifying the result. Require exactly one executed target leaf. Rust's completed assertion failure is 101; Node's is 1. A timeout, signal, spawn failure, skipped/zero test, unconfirmed group or cleanup failure does not substitute for a genuine assertion failure. Continue after expected nonzero only after confirmed drain and preserved raw facts; do not call it `capture.passed` or qualification.

Seal all three original cohort receipts before **any** FORCE_PASS=1 observation. This closed campaign requires all three genuine original failures. If a cohort unexpectedly passes, retain PASS and refuse its observer; the all-three gate holds further forced observation and yields no 43-output credit. Never manufacture `VIZE_ORIGINAL_COHORT_OUTCOME=failure` from a desired outcome or an infrastructure failure. Retain all original pending/actual/unit packets with their phase identity.

For the admitted failed cohorts, the temporary wrapper supplies the derived failure flag and the same absolute work endpoint, then invokes the exported observer. Keep original and observer binary paths/hashes identical. The observer itself records actual FORCE_PASS=1 child environment in its source-owned process receipts. Expected collector exit 1 authorizes only retained observation/continuation after drain; it is not success. Original failures and collector failures remain failures, and the overall temporary job remains FAIL even if all 43 raw outputs are observed.

## Full packets and immutable boundaries

Retain all 43 outputs, the two unchanged companions, every original normal packet and every observed packet. Never accept or rewrite a formal snapshot or source-transition record.

- The 35 text outputs retain complete generated TS, including the pre-insta loose-listener golden and authenticated current-unit receipts. Do not substitute a reference when an owner is incomplete.
- The three repeated-contract Rust-debug outputs each retain both hoist modes, complete generated code, spans/subspans and semantic links. Generated positions require actual observed offsets; authored ranges must remain original.
- The listener JSON retains all **28 variants** and their complete source/contract/mode/diagnostic data, mappings, semantic links and diagnostic directives. Protocol positions are UTF-8 bytes.
- The Maestro owner runs the complete **12-fixture** matrix. Archive the entire exclusive raw hook tree: source, Canon pre/post-import TS, import maps and exhaustive probes, content-mapper text/maps/links/diagnostics/hits, and Maestro document text/maps/hits. The three summary targets remain the closed targets; unplanned new siblings are retained and fail the closure instead of silently expanding it.
- The ecosystem packet retains every file's virtual TS and complete diagnostic strings, with exact nonnegative severity/count closure. Its existing serializer removes original CLI `programs`. Preserve that limitation: no full CLI/API/program/native/performance credit and no invented program receipt.

Use the before/after source flow from the donor. Preserve raw Git HEAD/tree/status/diff/index facts, all **17 tracked lock/workspace files**, the three build configs, all 24 runtime/input pins, 35 owner source images, 43 formal images and two companions. Hash selected binaries, original metadata and provider/module images before/after. The four main receipts are source-admission, source-before, source-after and binary-custody. Exact candidate authority paths/hashes are closed in the plan.

Final source/binary/provider custody runs in `finally` under the shared +19-minute endpoint, only after confirmed payload group drain. Unknown writers make final custody unavailable/incomplete; do not hash live output and claim equality. A global abort prevents further payload admission and any complete-observation assessment even if a signal handler returned zero.

## Separate SDK seven-owner plan

SDK custody is **not** part of the 35/43 inventory. `sdkSeparatePlan` names exactly seven unique owners in the `empty_vue_star_exports` test target. It includes the existing complete-current-package owner, component-listener boundary, native-launch boundary, installed-wrapper boundary, and the three new callable-props boundary controls. All exact filters and source hashes are in the JSON; no broader payload-update test set is implied.

Build that genuine integration executable with `cargo test --locked --profile ci -p vize_canon --test empty_vue_star_exports --no-run --message-format=json-render-diagnostics`. Run all seven exactly once with normal FORCE_PASS=0; all must pass. Set an exclusive VIZE_GOLDEN_CAPTURE directory per owner. The existing complete-package owner and the new whole-SDK owner each emit **SHARED_PREAMBLE_DTS** and **SHARED_PREAMBLE_STRICT_DTS** before assertions. Retain all four files and compare copies byte-exact, while reporting two logical constants. Keep every historical image/pin and compiled/native/performance false credit in old source records unchanged.

A separately approved bounded SDK job is recommended. If root combines it with the main job, it spends the existing work endpoint and must not reset or enlarge the 43-output clock. Native-sixteen evidence is separate; it supplies no automatic whole-source, SDK, CLI or performance credit to this caller.

## Archive and terminal settlement

Always attempt the existing pinned artifact uploader, including on source/build/original/collector/SDK failure. Retain the frozen driver/donor/plan, raw Cargo output, all phase receipts, before/after identities, full raw hook trees and pending/unplanned files. No truncation, broad normalization, automatic rerun or blessing captured hashes.

An upload failure remains FAIL. Retain its actual GitHub step outcome, raw action logs and job conclusion, and obtain an external terminal API receipt after settlement. A missing or undownloadable artifact makes evidence incomplete; do not replace it with a favorable local transcript. Artifact/run/job IDs and digests stay null until actual observations exist. No unbounded retry or late new work is authorized.

Only after root reviews a frozen complete caller may one campaign be dispatched by the CI owner. This plan itself keeps qualification, snapshot acceptance, full CLI/API/program, native-adoption and performance credit false.
