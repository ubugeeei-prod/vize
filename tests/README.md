# Tests

These tests check Vize itself. What Vue does is in [`spec/`](../spec/), as data that
other projects can use too.

Start with the area that owns the behavior, then use the corresponding fixture and
expected output.

| Path                                                      | Purpose                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`tooling/`](./tooling/)                                  | Node tests for repository commands, CI contracts, packages, and cross-crate behavior. Files currently live mostly at this directory's top level; search by feature prefix.                                               |
| [`fixtures/`](./fixtures/) and [`expected/`](./expected/) | Vize-owned compiler inputs and their expected output, organized by parser, SFC, VDOM, Vapor, and related lanes. [`vize_test_runner/`](./vize_test_runner/) runs the fixture suites.                                      |
| [`_fixtures/`](./_fixtures/)                              | Manifest-pinned third-party checkouts, real-project inputs, and compatibility baselines. Read its [fixture policy](./_fixtures/README.md) before changing a baseline; do not edit upstream projects to make a test pass. |
| [`snapshots/`](./snapshots/)                              | Real-project check, lint, build, and inspection cases with checked-in snapshots.                                                                                                                                         |
| [`app/`](./app/)                                          | Browser development, preview, and visual regression tests using Playwright.                                                                                                                                              |
| [`editor-conformance/`](./editor-conformance/)            | Editor-client and LSP conformance scenarios.                                                                                                                                                                             |
| [`performance/`](./performance/)                          | LSP latency and churn tests.                                                                                                                                                                                             |
| [`fuzz/`](./fuzz/)                                        | Fuzz targets and regression cases.                                                                                                                                                                                       |
| [`davinci_test_support/`](./davinci_test_support/)        | Shared Rust support for Davinci test oracles.                                                                                                                                                                            |

The workspace's [`package.json`](./package.json) names the main browser,
snapshot, readiness, and performance commands. Tests under `tooling/` also run
in focused GitHub Actions lanes; inspect the relevant workflow when changing
one of their paths or assumptions. For the Davinci stage model and phase-specific
oracles, start at the [Davinci guide](../docs/next/README.md).

### Compare the prepared npmx check (#14922)

With the pinned npmx Git submodule initialized, Node 24, setup-vp and the normal
Vize/Corsa test binaries, run `node tests/scripts/npmx-prepared-check.ts` from
the repository root. This opt-in probe installs the reviewed replacement
dependency graph and generates Nuxt's app types in a separate copy. The two
expired package previews are **not** the original dependencies.

The printed folder contains the dependency receipt, exact commands and raw
diagnostics from vue-tsc's project build and Vize's app Vue pattern. Their
input scopes differ: compare file, code and range rather than subtracting totals.
The probe does not refresh the raw App E2E snapshot or assert checker parity.
