import { npmTagForVersion } from "../npm-tag.ts";
import { compareReleaseVersions, isPublishableVersion } from "../release/versions.ts";

export interface ReleaseRunFacts {
  repository: string;
  workflowPath: string;
  event: string;
  branch: string;
  status: string;
  conclusion: string | null;
  headSha: string;
  /** `inputs.source` of the run, read back from its run-name; null when it released its own head. */
  sourceSha: string | null;
}

/** The main commit a release run built, from release.yml's `run-name: ... @ <source>` suffix. */
export function releaseRunSource(displayTitle: string): string | null {
  return /\s@\s([0-9a-f]{40})$/.exec(displayTitle)?.[1] ?? null;
}

export interface ResumePolicyInput {
  repository: string;
  run: ReleaseRunFacts;
  tagParent: string;
  artifactNames: readonly string[];
  requiredArtifacts: readonly string[];
  targetVersion: string;
  higherVersions: readonly string[];
  incompleteHigherPackages: readonly string[];
}

/**
 * Releases above `target` that share its npm dist-tag, lowest first. Only these
 * would lose their tag to a resume of `target`.
 */
export function higherReleasesOnSameTag(target: string, versions: readonly string[]): string[] {
  if (!isPublishableVersion(target)) return [];
  const tag = npmTagForVersion(target);
  return versions
    .filter(
      (version) =>
        isPublishableVersion(version) &&
        npmTagForVersion(version) === tag &&
        compareReleaseVersions(version, target)! > 0,
    )
    .toSorted((left, right) => compareReleaseVersions(left, right)!);
}

export function backfillTag(version: string): string {
  return `backfill-${version.replaceAll(".", "-")}`;
}

export function validateResumePolicy(input: ResumePolicyInput): string[] {
  const errors: string[] = [];
  if (!isPublishableVersion(input.targetVersion))
    errors.push("version must be stable or a numbered alpha, beta or rc");
  if (input.run.repository !== input.repository) errors.push("run belongs to another repository");
  if (input.run.workflowPath !== ".github/workflows/release.yml")
    errors.push("run did not use release.yml");
  if (input.run.event !== "workflow_dispatch") errors.push("run was not manually dispatched");
  if (input.run.branch !== "main") errors.push("run was not dispatched on main");
  if (input.run.status !== "completed") errors.push("run is not complete");
  // A successful run can still lack a package: npm visibility is verified
  // afterwards by release-verify.yml, outside the Release run.
  if (!["success", "failure", "cancelled", "timed_out"].includes(input.run.conclusion ?? ""))
    errors.push("only finished release runs can be resumed");
  // The cadence dispatches on main with an older green `source`, so head_sha is
  // only the release source when no source was given.
  if ((input.run.sourceSha ?? input.run.headSha) !== input.tagParent)
    errors.push("tag does not belong to the selected run");
  const artifacts = new Set(input.artifactNames);
  for (const required of input.requiredArtifacts) {
    if (!artifacts.has(required)) errors.push(`missing release artifact: ${required}`);
  }
  if (input.incompleteHigherPackages.length > 0) {
    errors.push(
      `newer releases are incomplete: ${input.incompleteHigherPackages.toSorted().join(", ")}`,
    );
  }
  return errors;
}
