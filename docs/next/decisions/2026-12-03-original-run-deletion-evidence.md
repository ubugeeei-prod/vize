# Retain original-run deletion checkpoints

The product differential runners publish several packs per product, while the
deletion audit still loaded one manifest and result per product. The T2 publisher
also retained its census for 30 days but produced no artifact the audit could load.

The audit now reads the existing bundle format without merging its result
envelopes. Every pack keeps its own manifest, source identity, build receipt,
observations and comparison verifier. Bundle plans pass the original manifest
validator, including its nonempty target requirement. Coverage is the union of the packs within
one product and tier; any bad pack still blocks deletion. The old single-manifest
input remains supported.

Deletion credit additionally requires a registered verifier for the canonical
full-source pack catalog. No such authority is registered in production yet, so
the audit reports an explicit `source-scope` blocker independently of the missing
product adapters. A catalog in the checkpoint cannot register that authority.
The trusted callback must bind the original source, tier, run and attempt to
every expected pack, source manifest, case plan and coordinate. A whole missing
pack blocks even when other packs still cover every target, project and dialect.
Registering this authority belongs to the separate qualified-producer ordering
work; checkpoint collection and historical replay remain available meanwhile.

The Real Project Matrix differential publisher copies every original bundle file
into a `davinci-deletion-evidence` checkpoint. It records the original Matrix run
ID, attempt, UTC creation day and source SHA, plus the policy and registry bytes
from that source checkout. Its exact file inventory detects a missing, replaced or
additional pack. A partial pack with any missing manifest, result or acceptance
file is rejected before inventory construction. Checkpoint loading also rejects
symbolic links in bundle contents and paths outside the evidence directory.
The artifact is retained for 90 days so a 30-day period
and its permitted seven-day gaps can be inspected before retention expires.

The manual deletion audit accepts a separate `differential_run_id`. It verifies a
successful exact-audit-SHA publisher before downloading the artifact, then verifies
each checkpoint's original source run independently. New checkpoints pin the
original run attempt; a later rerun cannot authenticate an earlier observation.
Legacy layouts remain readable, but a missing original attempt blocks provenance.
Duplicate pack keys must agree on all three original files byte for byte, including
the manifest's dialect coverage and the adapter's acceptance counts.
Historical stability evidence must come from actual `schedule` events. An
on-demand T2 run can supply candidate evidence but never becomes scheduled history.
The existing Matrix-run input is unchanged; supplying both inputs fails closed.

## Current evidence and remaining work

The local replay of [Matrix run 46777307163](https://github.com/ubugeeei-prod/vize/actions/runs/46777307163)
used its five original T2 bundles, published by
[differential run 46782825573](https://github.com/ubugeeei-prod/vize/actions/runs/46782825573),
at source `ded1aecebc85f42324aa5e742116e8b3bc825bc7`. It retained all 902 planned
coordinates. The original Matrix run failed, and the new audit correctly rejects
its run provenance. Its native census reports zero native-equivalent coordinates,
894 legacy fallbacks and eight unverified coordinates. The replay does not grant
deletion or stability credit.

The compiler, linter, typechecker and LSP deletion verifiers remain unregistered.
The formatter verifier remains registered but its real-project native lane is
unsupported. Vapor has no T2 lane, real-project dialect labels are provisional,
and exact-candidate T1/T2 evidence and a complete successful stability history
remain absent. This change starts retaining authentic observations; a successful
30-day stability period has not started. Product routes, legacy deletion,
acceptance definitions and completion gates are unchanged.
