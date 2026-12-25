interface QualificationContext {
  event?: string;
  ref?: string;
  releaseQualification?: string;
}

/** Future v1 admission stays strict outside an explicit, validated 0.x release. */
export function requiresV1Completeness(context: QualificationContext): boolean {
  if (context.event !== "workflow_dispatch" || context.releaseQualification !== "true") return true;
  const release =
    /^refs\/heads\/release\/v0\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?<prerelease>[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u.exec(
      context.ref ?? "",
    );
  if (!release) return true;
  const identifiers = release.groups?.prerelease?.split(".") ?? [];
  if (identifiers.some((id) => /^\d+$/u.test(id) && !/^(?:0|[1-9]\d*)$/u.test(id))) return true;
  return false;
}
