# Release dependency audit

`Release` calls this read-only workflow with `version.outputs.sha`, the full
immutable commit of the stamped candidate. It audits the candidate's frozen
production npm graph and Cargo lock against current advisory databases. Existing
dependency-change checks cannot detect an advisory published after those checks.

Both tag creation and publication admission wait for a successful audit. npm
publication resumes also run the audit against the original candidate SHA: their
intentional tag-job skip does not bypass this barrier. A failed, cancelled,
skipped or missing audit blocks admission. Existing attested npm exceptions and
`cargo audit --deny warnings` remain unchanged.

To inspect a candidate independently, use **Actions → Release dependency audit →
Run workflow** on `main`, and pass its full 40-character commit SHA as `source`.
The workflow grants only `contents: read`, retains no checkout credentials and
cannot publish. The logs identify and verify the exact checkout before either
audit runs. The audit tooling is staged from the workflow revision before the
candidate checkout.

Changes to this gate or the release workflow also audit the immutable PR head.
Focused regression tests cover source validation, checkout mismatch, both audit
commands and normal/resumed publication admission for every audit outcome.

This gate provides advisory evidence for each new release/resume invocation. It
does not replace artifact smoke tests, full product qualification, or consumer
verification after publication. GitHub's failed-job reruns retain already
successful jobs; start a new release/resume invocation when fresh audit evidence
is needed for an older attempt.
