# SRE operations

## Merge policy

On 2026-12-05 the maintainer explicitly disabled the main merge queue and
repository squash merges. Use merge commits so branch ancestry is preserved.
Auto-merge remains available. Keep the required `check-js`, `check-vize-apps`,
`fmt-rust` and `test-report` checks, deletion protection and force-push protection.
Do not re-enable the queue or squash merges without a maintainer request.

The queue-only cleanup workflow is disabled with the queue. Historical
merge-group measurements remain useful, but new PRs use the normal merge path.
Confirm the exact PR head's required checks before merging and inspect the
resulting main checks. Mainline checks and full/nightly qualification remain
separate evidence.

Affected native Vue and tsgo runtime lanes run on ordinary PRs before merging.
They do not depend on a later queue run or a `full-ci` label. Unrelated changes
keep the compiler baseline without adding native runtime work; shared or unknown
inputs keep the conservative runtime selection. The heavy canonical/browser tier
and full/nightly qualification remain separate.

## CI health and investigation

The [workflow health report](../../.github/workflows/11-workflow-health.yml) runs daily
at 06:41 UTC. It updates one `area:ci` issue with scheduled failures over 14 days,
main-branch failures over two days, and Check's PR/merge-group completion times.
Three consecutive decided scheduled failures are chronic. Cancellations and skips
do not establish health. Comments are limited to chronic failures and recoveries.

Start an investigation from the report's failed job and step links. Confirm the
current source SHA and check for an existing repair PR before changing a workflow.
Required PR checks, full/nightly qualification, merge-group checks and release
acceptance are separate evidence. A successful PR check alone does not establish
full repository health.

Failure details and links use the attempt captured with the run's conclusion.
A concurrent rerun cannot replace those jobs with a later attempt's results.
Unavailable attempt details stay explicit; the report does not fall back to
the latest jobs. Invalid attempt metadata stops generation before a partial
report is emitted.

For an immediate report, dispatch the workflow from the Actions UI. A dispatch on
`main` updates the report issue; another branch prints the report to its job summary.
The workflow token has only contents/actions read and issues write permissions.

## Reviewing branch age

Run this in a checkout with current remote-tracking refs for the repository under review.

```sh
node tools/ci/commands/branch-age.ts --remote origin --base main --days 90
```

The JSON report lists branches whose tip commit is at least 90 full days old,
oldest first. The command reads local Git metadata only. It skips symbolic refs
and the selected base branch. A single-branch checkout gives a partial inventory.
Compare the fetched count with the remote before drawing conclusions.

A branch created today can point to an old commit. Check open PRs, ownership,
merge status and retention requirements separately. This report never deletes refs.

## Measuring runner time

Authenticate with `gh auth login`, then run from the repository root:

```sh
GITHUB_REPOSITORY=ubugeeei-prod/vize GH_TOKEN="$(gh auth token)" \
  node tools/ci/commands/ci-cost.ts --workflow check.yml --runs 30
```

The command makes read-only API requests. It reports execution minutes per run,
job duration p50/p90, and queue wait p50/p90/max by runner labels and job family.
It samples the latest successful runs separately for `pull_request` and
`merge_group`. Use `--events schedule,workflow_dispatch` to inspect full runs.
`--runs` accepts 1–100 runs per event. Small samples can help investigate a bottleneck;
they cannot establish a reliable trend.

Runner-minutes are execution time summed across jobs, not wall time, CPU time or
an invoice estimate. Runner classes have different prices. Queue time runs from
job creation to start; Check completion time also includes dependencies. Cancelled
and failed workflow attempts are excluded by the successful-run sample, so measure
retry/cancellation waste separately. Skipped and never-started jobs add no execution
time. Jobs are paginated in groups of 30, with bounded retries for server errors;
an unavailable page fails the cost command instead of silently undercounting.
Each sample fixes the successful attempt number and reads that attempt's jobs;
a concurrent rerun cannot replace it with incomplete jobs. The report retains
attempt links and source commits for review.

Capture the report before and after an optimization with comparable events, job
selection, runner classes and cache conditions. Record both samples and their
source SHAs in the PR. Keep hypotheses separate from measured improvements.

CI invokes source and branch coverage with `vp run --no-cache` to produce fresh
native-runtime evidence and summary files. Their task definitions keep the tracked
runtime environment and Rust inputs. Cargo and sticky-disk caches still reuse
compilation work; only task-result caching is bypassed because large nextest logs
can exceed its encoding limit after tests and coverage thresholds succeed.

## Workflow changes and security audits

Edit a workflow's Pkl source, identified by its generated header, then run:

```sh
node tools/commands/generate/repository-config.ts
node tools/commands/generate/repository-config.ts --check
```

Use the existing Actions checks for workflow validation, affected tooling tests,
dependency audits and Zizmor. Retain exact-head evidence and inspect failures before
retrying. Enable auto-merge after the changes are reviewed, then confirm the actual
merge commit and merge time. Select the merge-commit method; an enabled auto-merge
request is an intermediate state.

The [release dependency audit](../../.github/workflows/11-dependency-audit.yml)
checks each new release/resume candidate before tag creation and publication
admission. The separate [complete dependency inventory](../../.github/workflows/11-development-inventory.yml)
records all registry advisory matches, including development tools and fixed
compatibility oracles. Its successful collection does not mean dependencies are
healthy; triage the raw paths and source receipts before proposing changes.

The [source selector](../../tools/support/compat/github/plan-source-checks.ts)
classifies the exact cost/health/inventory reporting commands and their owned
workflows as tooling inputs. Their [boundary tests](../../tests/tooling/observability-source-scope.test.ts)
retain the compiler baseline, reporting regressions and all mixed product
consumers. New helpers, shared workflow inputs and release gates keep conservative
selection; extending the reporting set requires reviewing its import and product
consumer boundaries.

Keep token permissions at the job's minimum, pin external actions to immutable
commits, and disable checkout credentials for read-only checkouts. Inspect changes
to `pull_request_target`, `workflow_run`, artifact ingestion, publication credentials
and self-hosted runners as trust boundaries. Follow the [security policy](../../.github/SECURITY.md)
for vulnerabilities; keep sensitive findings out of public operational reports.

## Improvement record: 2026-12-05

- Added a reusable runner-time report instead of repeating ad hoc jobs API analysis.
- Shared the reports' REST client and paginated job listings. The health report can
  still publish its overview when one failed run's job detail is unavailable.
- Added offline regression tests for aggregation, pagination, API retry behavior
  and refusing incomplete cost samples.
- Scoped exact reporting inputs to tooling validation and added subprocess CLI
  tests for immutable-attempt receipts, failed collection and read-only health reports.
- Preserved unknown health states and unresolved incidents until an observed recovery.
- Moved Rust formatting and fast JavaScript checks to hosted runners while
  retaining full native qualification and the original execution contracts.
- Added exact-candidate production dependency audits before normal and resumed
  release publication, plus the separate all-dependency inventory.
- Fixed registry-test environment restoration so later Node 26 cases retain the fake registry.
- Repaired conflicted-entry queue cleanup, then disabled that queue-only workflow
  when the maintainer turned off the queue. Obsolete queue runs were cancelled;
  PR, main, release and full-validation runs were preserved.
- Followed #14400 (exact nightly law selection) and #14420 (remove duplicate Rust
  installation) through actual merge. Required checks and merge receipts remain
  linked from the respective PRs.

This entry records implementation and investigation. CI results and merged state
must be checked on GitHub before treating a change as delivered.
