/** Host raw identities remain evidence; only genuinely stable observations are compared as bytes. */
import { array, boolean, equal, fields, integer, record, requireThat, signedInteger, string } from "./guards.mts";

function i32(value: unknown, where: string): number {
  const n = signedInteger(value, where); requireThat(n >= -2147483648 && n <= 2147483647, `${where}: i32 required`); return n;
}
export function validateIdentityReceipt(value: unknown, contract: unknown): void {
  const row = record(value, "identity receipt");
  if (row.kind === "none") { fields(row, ["kind"], "no identities"); equal(row, contract, "frozen identity contract"); return; }
  equal(row.kind, "host", "identity kind"); fields(row, ["kind", "records"], "host identities");
  const rows = array(row.records, "raw host identities"); requireThat(rows.length > 0, "real host snapshots required");
  const revisions = new Map<string, number>(), revisionOwners = new Map<string, unknown>(); let previousRevision = -1n, firstVersion: number | null = null, previousVersion = -2147483648;
  const normalized = rows.map((value, index) => {
    const item = record(value, "raw snapshot identity");
    fields(item, ["ordinal", "source", "uri", "revision", "version", "language_id", "same_arc_as_previous", "current_result", "revision_ordinal", "version_delta"], "raw snapshot identity");
    equal(item.ordinal, index, "actual identity record order");
    const raw = string(item.revision, "raw source revision");
    requireThat(/^(?:0|[1-9]\d*)$/u.test(raw), "canonical decimal revision required");
    const revision = BigInt(raw); requireThat(revision <= 18446744073709551615n, "revision exceeds u64");
    const old = revisions.get(raw);
    if (old === undefined) {
      requireThat(revision > previousRevision, "new raw revisions must increase monotonically"); previousRevision = revision;
      equal(item.revision_ordinal, revisions.size, "canonical first-seen revision ordinal"); revisions.set(raw, revisions.size);
    } else equal(item.revision_ordinal, old, "same raw revision keeps ordinal");
    const version = i32(item.version, "actual host version"); if (firstVersion === null) firstVersion = version;
    requireThat(version >= previousVersion, "actual host editor versions must not decrease"); previousVersion = version;
    const owner = { source: item.source, version: item.version, uri: item.uri, language_id: item.language_id };
    if (revisionOwners.has(raw)) equal(owner, revisionOwners.get(raw), "same revision retains its actual owner metadata");
    else revisionOwners.set(raw, owner);
    const versionDelta = i32(item.version_delta, "actual version delta"); equal(versionDelta, version - firstVersion, "raw version delta relation");
    const sameArc = boolean(item.same_arc_as_previous, "actual Arc identity relation");
    if (index === 0) requireThat(!sameArc, "first snapshot cannot alias an absent previous snapshot");
    if (sameArc) { const previous = record(rows[index - 1]); equal([item.revision, item.source, item.version], [previous.revision, previous.source, previous.version], "same Arc retains real revision/source/version"); }
    requireThat(item.current_result === "ok" || item.current_result === "Superseded", "actual current-snapshot result required");
    return { ordinal: integer(item.ordinal), source: string(item.source), uri: string(item.uri), language_id: string(item.language_id),
      same_arc_as_previous: sameArc, current_result: item.current_result, revision_ordinal: integer(item.revision_ordinal), version_delta: versionDelta };
  });
  equal({ kind: "host", records: normalized }, contract, "frozen complete normalized host identity relationships");
}
