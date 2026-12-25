import type { CargoMetadata, CargoPackage } from "./directory-dependencies.ts";

/** Direct level roles. Conversion packages consume both sides of their boundary. */
export const stageDependencies: Readonly<Record<string, readonly string[]>> = {
  vize_shared_lib_derive: [],
  vize_shared_lib: ["vize_shared_lib_derive"],
  vize_ir_l1: ["vize_shared_lib"],
  vize_ir_l2: ["vize_ir_l1", "vize_shared_lib"],
  vize_ir_l3: ["vize_ir_l2", "vize_shared_lib"],
  vize_ir_l1_to_l2: ["vize_ir_l1", "vize_ir_l2", "vize_shared_lib"],
  vize_ir_l2_to_l3: ["vize_ir_l2", "vize_ir_l3", "vize_shared_lib"],
  vize_compiler_emitter: [
    "vize_ir_l1",
    "vize_ir_l1_to_l2",
    "vize_ir_l2",
    "vize_ir_l3",
    "vize_shared_lib",
  ],
  vize_carton: ["vize_shared_lib"],
};

/** The level packages: L0 is the shared library, L1 to L3 are the IRs, L4 is the emitter. */
const levelName =
  /^vize_(?:shared_lib(?:_derive)?|ir_l[0-9]+(?:_to_l[0-9]+|_derive)?|compiler_emitter)$/u;

/** Cargo retains package/rename spellings; Rust crate identifiers use underscores. */
export const cargoIdentifier = (name: string): string => name.replaceAll("-", "_");
export const isLevelName = (name: string): boolean => levelName.test(cargoIdentifier(name));

/** Library target names are Rust crate identities even without a dependency rename. */
export function packageStageRole(pkg: Pick<CargoPackage, "name" | "targets">): string | null {
  if (!pkg.targets?.length) throw new Error("missing workspace package targets: " + pkg.name);
  const names = [pkg.name];
  const nonLibraryKinds = ["bin", "test", "example", "bench", "custom-build"];
  for (const target of pkg.targets) {
    if (
      !target ||
      typeof target.name !== "string" ||
      !target.name.length ||
      !Array.isArray(target.kind) ||
      !target.kind.length ||
      !target.kind.every((kind) => typeof kind === "string" && kind.length > 0)
    ) {
      throw new Error("invalid workspace package targets: " + pkg.name);
    }
    if (target.kind.some((kind) => !nonLibraryKinds.includes(kind))) names.push(target.name);
  }
  let selected: string | null = null;
  for (const name of names) {
    const role = cargoIdentifier(name);
    if (!isLevelName(role) && role !== "vize_carton") continue;
    if (selected && selected !== role) {
      throw new Error("conflicting physical stage identities: " + pkg.name);
    }
    selected = role;
  }
  return selected;
}

export interface StageDependencyViolation {
  readonly root: string;
  readonly path: readonly string[];
  readonly kind: string | null;
  readonly target: string | null;
  readonly reason: "unregistered-stage" | "forbidden-stage-edge";
}

/** The reviewed role graph must itself stay acyclic before it can admit edges. */
export function stageDependencyClosure(root: string, route: readonly string[] = []): Set<string> {
  if (route.includes(root)) throw new Error("stage dependency policy cycle: " + [...route, root]);
  const targets = stageDependencies[root];
  if (!targets) throw new Error("unregistered stage dependency role: " + root);
  const result = new Set<string>();
  for (const target of targets) {
    result.add(target);
    for (const transitive of stageDependencyClosure(target, [...route, root]))
      result.add(transitive);
  }
  return result;
}

/** Check all declarations, including inactive optional/target-specific build edges.
 * Helpers cannot hide a reverse dependency; dev-only differential oracles stay outside.
 */
export function inspectStageDependencies(
  metadata: CargoMetadata,
  aliasOwners: Readonly<Record<string, string>> = {},
): StageDependencyViolation[] {
  const members = new Set(metadata.workspace_members);
  const packages = metadata.packages.filter((pkg) => members.has(pkg.id));
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const roles = new Map(Object.keys(stageDependencies).map((name) => [name, name]));
  const physicalOwners = new Map<string, string>();
  for (const pkg of packages) {
    const role = packageStageRole(pkg);
    if (!role) continue;
    const previous = physicalOwners.get(role);
    if (previous && previous !== pkg.name) {
      throw new Error("ambiguous physical stage owner: " + previous + " / " + pkg.name);
    }
    physicalOwners.set(role, pkg.name);
    roles.set(pkg.name, role);
  }
  const ownersByAlias = new Map<string, string>();
  for (const [rawAlias, owner] of Object.entries(aliasOwners)) {
    const alias = cargoIdentifier(rawAlias);
    // A renamed future stage still needs an explicit reviewed role. Keep its
    // owner in the graph so an unregistered alias fails like a physical stage.
    if (!stageDependencies[alias] && !isLevelName(alias)) continue;
    const previousOwner = ownersByAlias.get(alias);
    if (previousOwner && previousOwner !== owner) {
      throw new Error("ambiguous level alias owner: " + rawAlias);
    }
    ownersByAlias.set(alias, owner);
    if (alias === cargoIdentifier(owner)) continue;
    if ((physicalOwners.has(alias) && physicalOwners.get(alias) !== owner) || isLevelName(owner)) {
      throw new Error("level alias changes a physical stage owner: " + rawAlias + " -> " + owner);
    }
    const previous = roles.get(owner);
    if (previous && previous !== cargoIdentifier(owner) && previous !== alias) {
      throw new Error("ambiguous level alias owner: " + owner);
    }
    roles.set(owner, alias);
  }
  const violations: StageDependencyViolation[] = [];
  for (const root of packages) {
    const role = roles.get(root.name) ?? cargoIdentifier(root.name);
    if (!isLevelName(role) && role !== "vize_carton") continue;
    const allowed = stageDependencies[role];
    if (!allowed) {
      violations.push({
        root: root.name,
        path: [root.name],
        kind: null,
        target: null,
        reason: "unregistered-stage",
      });
      continue;
    }
    const closure = stageDependencyClosure(role);
    const seen = new Set([root.name]);
    const queue = [{ pkg: root, route: [root.name] }];
    for (const { pkg, route } of queue) {
      for (const dependency of pkg.dependencies) {
        if (dependency.kind === "dev") continue;
        const target = byName.get(dependency.name);
        if (!target) continue;
        const next = [...route, target.name];
        const targetRole = roles.get(target.name) ?? cargoIdentifier(target.name);
        if (isLevelName(targetRole) || targetRole === "vize_carton") {
          const permitted =
            route.length === 1 ? allowed.includes(targetRole) : closure.has(targetRole);
          if (!permitted)
            violations.push({
              root: root.name,
              path: next,
              kind: dependency.kind,
              target: dependency.target,
              reason: "forbidden-stage-edge",
            });
        } else if (!seen.has(target.name)) {
          seen.add(target.name);
          queue.push({ pkg: target, route: next });
        }
      }
    }
  }
  return violations;
}
