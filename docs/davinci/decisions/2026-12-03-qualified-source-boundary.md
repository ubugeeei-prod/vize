# Authenticate a completed source producer

The deletion audit must not wait for the success of a Check that itself waits
for deletion authorization. A separate source boundary can authenticate terminal
successful source jobs while the real parent remains nonterminal. It grants no
native acceptance or deletion permission by itself.

The typed validator takes a source plan, producer receipt, independently trusted
expectation, original run, complete attempt-specific job API inventory and Git
commit/tree response. The trusted expectation includes the original pre-run plan
digest and source/workflow closure digest. An artifact cannot define these values
for itself. Source SHA/tree, repository, workflow path/ref/SHA, event and original
run/attempt must agree. Nested workflow references bind their source SHA and ref.
Top-level workflow context comes from the authenticated production job; REST
does not supply a universal workflow_ref field. Run-name/display names are not
workflow identities.

The preflight factory reuses the same source/context checks while requiring its
own actual producer to be in progress, without a conclusion or completion time.
It emits a permanently `unqualified` receipt with no scope or ready result. The
later verifier requires actual terminal producer success; the receipt cannot
assert that success for itself. Exact-attempt API pagination refuses changed
totals, duplicate/empty pages and a superseding attempt before or after the read.

Required source workflow references remain mandatory. Fixed post-boundary audit
references may be absent until GitHub resolves their calls; present references
must match the independently fixed declaration exactly. They cannot replace a
missing source workflow or waive a source cell.

The source plan separates required successful leaves, explicitly inapplicable
jobs and post-boundary audit/guard/report jobs. Reusable call paths and explicit
matrix coordinates are independent of API display paths. Repeated invocations
of one workflow remain separate executions. Every source cell must complete
successfully before the producer starts; its receipt must match the real API job
IDs. A saved artifact from a later failed/cancelled producer is refused. A queued
or in-progress parent stays nonterminal; neither status is called success. A
failed/cancelled completed parent is refused. Queued leaf started_at values can
be queue timestamps; execution ordering applies to running/completed consumers,
while contradictory queued conclusions/completion times are refused.

Genuinely inapplicable source jobs remain terminal skipped prerequisites. A
separate `afterBoundarySkippedJobs` list contains only the canonical root audit,
guard and report consumers whose original source condition resolves false. Its
pre-run certificate binds the owning workflow, exact condition, resolved policy
context, event and workflow ref to the trusted plan digest. Observed absence
cannot supply this certificate. Retirement merge groups require an empty list;
their audit, guard and report remain applicable consumers of the producer.

An inapplicable future consumer may be absent or queued without a conclusion
while the parent is nonterminal. This provisional state cannot satisfy the final
boundary. A later running, successful, failed or cancelled execution contradicts
the source plan and is refused. The fixed `qualified-source-final` job must
actually be in progress after every applicable consumer succeeds and every
inapplicable consumer is terminal skipped. It never claims its own success. An
independently completed parent also requires every declared consumer's actual
terminal state; the independent-base integration must authenticate real finalizer
success in addition to whole Check success and the separate audit authority.
The owning DAG must keep this finalizer outside the producer's source closure
and order it after producer, audit, guard and report. It introduces no replacement
for the existing required report or required-context owner.

The pre-run T1 catalog independently enumerates the six existing writer files
that produce eight packs. It uses the original manifest loaders and every case,
including compiler CLI valid/error behavior. It reads no observed result bundle.
Missing or unreviewed writer paths fail. Source revision, unchanged tracked files,
writer digests, original manifests, full case-plan digests and every coordinate
are retained. Conditional workspace/full-suite writers cannot disappear because
they happened to publish nothing. Original comparison verifiers must still
authenticate the actual valid/error observations; no negative case is deleted.

The qualified T1 bridge is separate from the unchanged whole-run writer. It
fetches current original-attempt APIs, authenticates the completed producer and
full original pack catalog, then checks physical source HEAD/tree and clean
tracked files. It retains every bundle byte, source policy/registry and original
parent run status/conclusion/attempt/creation day. T1 never becomes scheduled T2
history. Saved plan/receipt/API files have their own closed digest inventory;
reading those files returns untrusted recorded input, requiring an independently
trusted expectation and current API authentication. Collection grants no native
or deletion credit, and the ordinary legacy provenance predicate remains strict.

This source-only change does not register a production authority or alter workflow
ordering. CI orchestration must first bind the actual transitive source closure,
all dynamic planners, exact leaf API paths, production workflow definitions and
physical source checkout to the trusted expectation. Callable audit authority and
independent exact-base/exact-candidate guard checks remain separate integration
work. T2 original scheduled 30-day history, seven-day maximum gap, product
verifiers and exact-candidate evidence are unchanged. The explicit missing-scope
blocker remains until these authorities are implemented and qualified.
