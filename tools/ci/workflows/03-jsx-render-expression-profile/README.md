# One-off JSX legacy-workload observation

This temporary workflow runs only after a push to `ci/render-expression-profile-observer`.
Review and authorize the exact observer commit before the first push. It has no pull request,
schedule, dispatch input, secret, cache, write permission, or connection to a required gate.
It does not change the source branch for #14315. Further pushes or manual reruns create
separate immutable artifacts; they must not replace or filter an earlier attempt.

The driver checks out accepted baseline `7b86a16a69e9e6c0e8c7e6b783c2963c2e91f674`
and candidate `d918ae420ca52261c7cbe72dcc82bb182c91909f`. Both must be clean, and the
existing `child_value_profile.rs` observer must have SHA256
`17af4279aaf194226325c7268def05e67a5f2d545bb5dfde9b160113a641b8c7`.
Each checkout receives a separate fresh target and the same command:

```sh
cargo +1.100.0 test -p vize_atelier_jsx --test child_value_profile --release --no-run --locked --jobs 2 --target-dir <fresh-source-target> --message-format=json-render-diagnostics
```

The explicit release environment in `scripts/driver.py` requires optimization level 3,
fat LTO, one codegen unit, no incremental compilation, no debug assertions or overflow
checks, and unwind panics. No other tests or workspace build is requested. Build logs,
source trees, manifest and lock hashes, observer and binary hashes, toolchain versions,
host details and loads are retained. No compiler may be active before or after a timing
observation; if one appears, the driver preserves the partial attempt and stops.

The unchanged observer exercises `plain`, `mixed`, and `slots` across native VDOM,
Babel VDOM, Vapor, VDOM SSR, and Vapor SSR. Each process warms each row with 50 calls,
then records three samples of 500 calls. Twelve A/B pairs and six A/A pairs are fixed
in advance, interleaved in six blocks with two comparisons and one control each.
Seed 12477 shuffles a balanced six AB / six BA comparison order list; seed 12479
shuffles three A/A pseudo-orders in each direction. Seed 12480 shuffles a balanced
list of control positions (twice each at start, middle and end of a block).
The complete `plan.json` is created exclusively before timing,
printed to the log, and hashed in the raw packet. A/A executes the same baseline
binary twice. All samples, process outputs, timestamps and loads are
retained, with no retry or excluded round.

All fifteen rows must retain the exact case, backend, complete generated code, source,
and iteration count. Code hashes must also match the previously accepted baseline
outputs in the immutable fixture pinned by the driver. No mixed-child or slot delta
is admitted. Failures retain the observed packet and stop the attempt.

`summary.json` and `summary.md` report all fifteen row ratios and all five backend
aggregates, with 95% bootstrap intervals and A/A variation. Ratios are candidate over
baseline. The row statistic is the median of twelve ratios of three-sample means.
Backend aggregates use each pair's geometric mean across the three workloads.
Seed 12478 generates 5000 bootstrap median draws; indices 125 and 4875 are reported.
There is no performance acceptance threshold and no speedup claim. These unchanged
workloads cannot establish an A/B benefit for newly supported RenderExpr-only cases.
Hosted Linux results do not replace the earlier macOS host qualification.

The artifact name includes run ID and attempt, disallows overwrite, and retains complete
packets, both binaries, provenance, logs and `SHA256SUMS` for 30 days. Preserve every
attempt when publishing the final packet. The job timeout is an operational ceiling;
a timeout is an incomplete attempt, never a performance result.
