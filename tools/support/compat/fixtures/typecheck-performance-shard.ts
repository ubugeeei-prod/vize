export interface PerformanceProject {
  readonly id: string;
  readonly typecheckPerformance?: { readonly enabled?: boolean };
}

export interface PerformanceRegistry<Project> {
  readonly projects?: readonly Project[];
}

export interface PerformanceShard {
  readonly shardIndex: number | undefined;
  readonly shardCount: number | undefined;
}

export function selectTypecheckPerformanceProjects<Project extends PerformanceProject>(
  registry: PerformanceRegistry<Project> | null | undefined,
  { shardIndex, shardCount }: PerformanceShard,
): Project[] {
  if (shardCount === undefined || !Number.isSafeInteger(shardCount) || shardCount <= 0) {
    throw new Error(
      `Typecheck performance shard count must be a positive integer, got ${String(shardCount)}`,
    );
  }
  if (
    shardIndex === undefined ||
    !Number.isSafeInteger(shardIndex) ||
    shardIndex < 0 ||
    shardIndex >= shardCount
  ) {
    throw new Error(
      `Typecheck performance shard index must be in [0, ${shardCount}), got ${String(shardIndex)}`,
    );
  }
  return registryProjects(registry)
    .map((project, index) => ({ project, index }))
    .filter(({ index }) => index % shardCount === shardIndex)
    .filter(({ project }) => project.typecheckPerformance?.enabled === true)
    .map(({ project }) => project);
}

export function typecheckPerformanceProjectIds(
  registry: PerformanceRegistry<PerformanceProject> | null | undefined,
): string[] {
  const ids = registryProjects(registry)
    .filter((project) => project.typecheckPerformance?.enabled === true)
    .map((project) => project.id);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length > 0) {
    throw new Error(
      `Typecheck performance registry has duplicate project ids: ${[...new Set(duplicates)].join(", ")}`,
    );
  }
  return ids;
}

function registryProjects<Project>(
  registry: PerformanceRegistry<Project> | null | undefined,
): readonly Project[] {
  const projects = registry?.projects;
  if (!Array.isArray(projects)) {
    throw new Error("Fixture registry must list projects");
  }
  return projects as readonly Project[];
}
