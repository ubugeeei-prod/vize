/** Source libraries with implementations, used by workspace checks and source archive builds. */
export const sourceLibraryNames = [
  "button",
  "dialog",
  "events",
  "fetch",
  "query",
  "router",
  "state",
  "validation",
] as const;

/** Explicit small workspaces. Adding a package enrolls it in type checks, browser tests, and builds. */
export const sourceLibraryPaths = sourceLibraryNames.map((name) => `./npm/lib/${name}` as const);
