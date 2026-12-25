import { joinPath, readFileToString } from "../command_runtime.ts";

export type NpmPublication = {
  directory: string;
  name: string;
  prerequisites: number[];
  dependents: number[];
};
type Manifest = {
  name?: string;
  dependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
};

function dependencyName(name: string, spec: string): string {
  if (!spec.startsWith("npm:")) return name;
  const alias = spec.slice(4);
  const version = alias.lastIndexOf("@");
  return version > 0 ? alias.slice(0, version) : alias;
}

/** Read prepared manifests once, before any publisher can rewrite them. */
export function npmPublicationPlan(directories: readonly string[]): NpmPublication[] {
  const manifests = directories.map((directory) => {
    const source = readFileToString(joinPath(directory, "package.json"));
    if (source === null) throw new Error(`Missing package manifest: ${directory}`);
    const manifest = JSON.parse(source) as Manifest;
    if (typeof manifest.name !== "string" || manifest.name.length === 0)
      throw new Error(`Missing package name: ${directory}`);
    return manifest;
  });
  const providers = new Map<string, number[]>();
  const plan = manifests.map((manifest, index) => {
    const name = manifest.name!;
    const previous = providers.get(name) ?? [];
    if (previous.some((other) => directories[other] !== directories[index]))
      throw new Error(`Ambiguous npm package ${name}: multiple source directories`);
    providers.set(name, [...previous, index]);
    return {
      directory: directories[index]!,
      name,
      prerequisites: [] as number[],
      dependents: [] as number[],
    };
  });
  for (const [index, manifest] of manifests.entries()) {
    const dependencies = { ...manifest.dependencies, ...manifest.optionalDependencies };
    const prerequisites = new Set<number>();
    for (const [name, spec] of Object.entries(dependencies)) {
      if (typeof spec !== "string")
        throw new Error(`Invalid dependency ${name} in ${directories[index]}`);
      for (const target of providers.get(dependencyName(name, spec)) ?? [])
        prerequisites.add(target);
    }
    plan[index]!.prerequisites = [...prerequisites];
    for (const target of prerequisites) plan[target]!.dependents.push(index);
  }
  const remaining = plan.map((item) => item.prerequisites.length);
  const ready = remaining.flatMap((count, index) => (count === 0 ? [index] : []));
  for (let next = 0; next < ready.length; next++) {
    for (const target of plan[ready[next]!]!.dependents) {
      remaining[target]!--;
      if (remaining[target] === 0) ready.push(target);
    }
  }
  if (ready.length !== plan.length) {
    const blocked = plan.filter((_, index) => remaining[index]! > 0).map((item) => item.name);
    throw new Error(`Dependency cycle blocks npm publication: ${blocked.join(", ")}`);
  }
  return plan;
}

/** Leaves can use fast publication; prerequisites must finish registry/SRI verification. */
export function prerequisitePublishFlags(flags: readonly string[], required: boolean): string[] {
  if (!required) return [...flags];
  const result: string[] = [];
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index]!;
    if (flag === "--retries" || flag === "--delay") result.push(flag, flags[++index]!);
    else if (flag !== "--no-wait" && flag !== "--ignore-failure") result.push(flag);
  }
  return result;
}
