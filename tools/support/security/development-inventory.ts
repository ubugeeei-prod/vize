import assert from "node:assert/strict";

const severities = ["critical", "high", "moderate", "low", "info"] as const;
type Severity = (typeof severities)[number];
interface Advisory {
  name: string;
  severity: Severity;
  id: string | null;
  scope: "development" | "production" | "mixed" | "unknown";
}
export interface Inventory {
  counts: Record<Severity, number>;
  advisories: Advisory[];
}

function record(value: unknown): Record<string, unknown> {
  assert.ok(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

/** A findings exit code is expected for an inventory, never for a release gate. */
export function parseInventory(value: unknown, status: number | null): Inventory {
  assert.ok(status === 0 || status === 1, "audit transport/process failed");
  const report = record(value);
  assert.equal(report.error, undefined, "audit service error");
  assert.equal(report.errors, undefined, "audit service errors");
  const rawCounts = record(record(report.metadata).vulnerabilities);
  const counts = {} as Record<Severity, number>;
  for (const severity of severities) {
    const count = rawCounts[severity];
    assert.ok(typeof count === "number" && Number.isSafeInteger(count) && count >= 0);
    counts[severity] = count;
  }
  const actionable = severities.filter((s) => s !== "info").some((s) => counts[s] > 0);
  assert.equal(status, actionable ? 1 : 0, "audit exit status contradicts severity counts");
  const advisories = Object.values(record(report.advisories)).map((value): Advisory => {
    const row = record(value);
    assert.ok(typeof row.module_name === "string" && row.module_name.length > 0);
    assert.ok(severities.includes(row.severity as Severity), "unknown severity");
    assert.ok(counts[row.severity as Severity] > 0, "advisory contradicts severity counts");
    assert.ok(Array.isArray(row.findings), "missing finding paths");
    const scopes = row.findings.map((finding: unknown) => record(finding).dev);
    const scope =
      scopes.length === 0 || scopes.some((dev: unknown) => typeof dev !== "boolean")
        ? "unknown"
        : scopes.every((dev: unknown) => dev === true)
          ? "development"
          : scopes.every((dev: unknown) => dev === false)
            ? "production"
            : "mixed";
    const id = row.github_advisory_id;
    return {
      name: row.module_name,
      severity: row.severity as Severity,
      id:
        typeof id === "string" && /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(id) ? id : null,
      scope,
    };
  });
  for (const severity of severities.filter((s) => s !== "info"))
    assert.ok(
      counts[severity] === 0 || advisories.some((a) => a.severity === severity),
      `${severity} counts without advisory details`,
    );
  return { counts, advisories };
}

const cell = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("|", "&#124;")
    .replace(/[\r\n]/g, " ");

export function renderInventory(inventory: Inventory, source: string, lockHash: string): string {
  assert.match(source, /^[0-9a-f]{40}$/);
  assert.match(lockHash, /^[0-9a-f]{64}$/);
  const lines = [
    "# Dependency advisory inventory",
    "",
    `Source: \`${source}\`; pnpm lock SHA-256: \`${lockHash}\`.`,
    "",
    "This report inventories registry advisory matches across production and development dependencies. Successful collection does not mean dependencies are healthy. The blocking production release audit and its installed-source attestations remain separate.",
    "Dependency scopes follow pnpm's dev flag; they do not establish which dependencies are included in a released artifact.",
    "",
    "| Critical | High | Moderate | Low | Info |",
    "| --- | --- | --- | --- | --- |",
    `| ${severities.map((s) => inventory.counts[s]).join(" | ")} |`,
    "",
    "| Package | Severity | Dependency scope | Advisory |",
    "| --- | --- | --- | --- |",
  ];
  for (const advisory of [...inventory.advisories].sort(
    (a, b) =>
      severities.indexOf(a.severity) - severities.indexOf(b.severity) ||
      a.name.localeCompare(b.name) ||
      (a.id ?? "").localeCompare(b.id ?? ""),
  )) {
    const link = advisory.id
      ? `[${advisory.id}](https://github.com/advisories/${advisory.id})`
      : "See raw report";
    lines.push(
      `| <code>${cell(advisory.name)}</code> | ${advisory.severity} | ${advisory.scope} | ${link} |`,
    );
  }
  if (inventory.advisories.length === 0) lines.push("| No registry advisory matches | | | |");
  lines.push(
    "",
    "Pinned compatibility oracles and source-patched packages require individual triage. No advisory is suppressed or accepted by this inventory. Complete paths and metadata are retained in the raw artifact.",
    "",
  );
  return lines.join("\n");
}
