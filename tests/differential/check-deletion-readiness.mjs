import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { sha256 } from "./harness.mjs";
import { assessDeletionReadiness } from "./deletion-readiness.mjs";
import { deletionReadinessAdapters } from "./deletion-readiness-adapters.ts";
import { loadDeletionSnapshot, verifyDeletionSourceRun } from "./deletion-evidence.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const policyPath = path.join(root, "docs/davinci/plan/deletion-readiness-policy.json");
const registryPath = path.join(root, "tests/_fixtures/vue-ecosystem-fixtures.json");
const evidenceDir = path.resolve(
  process.argv[2] ?? path.join(root, "artifacts/davinci-deletion-evidence"),
);
const headSha = process.env.GITHUB_SHA || process.argv[3];
const today = new Date().toISOString().slice(0, 10);
const policyBytes = fs.readFileSync(policyPath);
const registryBytes = fs.readFileSync(registryPath);
const policy = JSON.parse(policyBytes);
const registry = JSON.parse(registryBytes);
if (policy.schema !== "vize.deletion-readiness.policy" || policy.version !== 1) {
  throw new Error("Unsupported deletion-readiness policy");
}
const projectIds = registry.projects.map((project) => project.id);
const evidencePath = path.join(evidenceDir, "history.json");
const history = fs.existsSync(evidencePath) ? JSON.parse(fs.readFileSync(evidencePath)) : null;
if (history && (history.schema !== "vize.deletion-readiness.history" || history.version !== 1)) {
  throw new Error("Unsupported deletion-readiness history");
}

const candidate = history?.candidate ? loadDeletionSnapshot(history.candidate, evidenceDir) : null;
const observations = (history?.observations ?? []).map((snapshot) =>
  loadDeletionSnapshot(snapshot, evidenceDir),
);

// Product-specific observation and comparison verifiers must be registered
// only after their real adapters land. An absent verifier is a deletion blocker.
const runCache = new Map();
function verifyRun(runId, tier, sourceRevision, day, runAttempt, scheduledOnly) {
  if (
    !Number.isSafeInteger(runId) ||
    runId <= 0 ||
    !process.env.GH_TOKEN ||
    !process.env.GITHUB_REPOSITORY
  )
    return false;
  try {
    if (!runCache.has(runId)) {
      const raw = execFileSync(
        "gh",
        ["api", `repos/${process.env.GITHUB_REPOSITORY}/actions/runs/${runId}`],
        {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      runCache.set(runId, JSON.parse(raw));
    }
    return verifyDeletionSourceRun(runCache.get(runId), {
      id: runId,
      tier,
      sourceRevision,
      day,
      runAttempt,
      scheduledOnly,
    });
  } catch {
    return false;
  }
}
const assessment = assessDeletionReadiness({
  policy,
  projectIds,
  candidate,
  history: observations,
  headSha,
  today,
  policySha256: sha256(policyBytes),
  registrySha256: sha256(registryBytes),
  adapters: deletionReadinessAdapters,
  verifyRun,
});
for (const blocker of assessment.blockers) {
  process.stderr.write(`deletion blocked [${blocker.code}]: ${blocker.detail}\n`);
}
if (!assessment.ready) {
  process.stderr.write(`deletion readiness failed: ${assessment.blockers.length} blocker(s)\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("deletion readiness: verified across all products, tiers and days\n");
}
