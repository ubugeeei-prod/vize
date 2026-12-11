// Preserve the independently closed DOM witnesses when joining source coverage.
import { newCompilerDomStackCases } from "./compiler-dom-stack-fixtures.ts";
import { newCompilerDomStaticStyleCases } from "./compiler-dom-static-style-fixtures.ts";
type ReadFile = (side: "base" | "head", path: string) => Buffer | null;
type Manifest = { compilerDomStackCases?: unknown; compilerDomStaticStyleCases?: unknown };
export function newCompilerDomApiCases(
  previous: Manifest | null | undefined,
  current: Manifest,
  read: ReadFile,
) {
  const stack = newCompilerDomStackCases(
    previous?.compilerDomStackCases,
    current.compilerDomStackCases,
    read,
  );
  const style = newCompilerDomStaticStyleCases(
    previous?.compilerDomStaticStyleCases,
    current.compilerDomStaticStyleCases,
    read,
  );
  return {
    ids: [...stack.ids, ...style.ids],
    sources: new Set([...stack.sources, ...style.sources]),
  };
}
export function onlyCompilerDomApiChanges(
  paths: readonly string[],
  registration: ReturnType<typeof newCompilerDomApiCases>,
) {
  return (
    registration.ids.length > 0 &&
    paths.length > 0 &&
    paths.every((path) => registration.sources.has(path))
  );
}
