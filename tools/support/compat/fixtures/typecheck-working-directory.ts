import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

/** The installation root; corpus paths and configs stay relative to the fixture. */
export function typecheckWorkingDirectory(
  project: {
    readonly id: string;
    readonly typecheckPerformance?: Readonly<Record<string, unknown>>;
  },
  fixtureRoot: string,
): string {
  const requested = project.typecheckPerformance?.workingDirectory;
  if (requested === undefined || requested === ".") return fixtureRoot;
  const invalid = (): never => {
    throw new Error(
      `${project.id}: typecheckPerformance.workingDirectory must name a normalized directory inside the fixture`,
    );
  };
  if (typeof requested !== "string") return invalid();
  if (
    requested.includes("\\") ||
    requested.includes("\0") ||
    /^[A-Za-z]:/u.test(requested) ||
    isAbsolute(requested) ||
    requested.split("/").some((part) => part === "" || part === "." || part === "..")
  )
    invalid();
  const directory = resolve(fixtureRoot, requested);
  const outside = (root: string, target: string) => {
    const path = relative(root, target);
    return path === ".." || path.startsWith(".." + sep) || isAbsolute(path);
  };
  if (outside(fixtureRoot, directory) || !statSync(directory).isDirectory()) invalid();
  if (outside(realpathSync(fixtureRoot), realpathSync(directory))) invalid();
  return directory;
}
