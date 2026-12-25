// Controlled listings only: this fixture never executes a stand-in binary.
import { TYPECHECKER_WORKSPACE_AUXILIARY_TESTS as auxiliary } from "../../differential/typechecker-workspace-controls.ts";

export function controlledWorkspaceSuites(
  binary: string,
  names: string[],
  projectionTests: string[],
) {
  const suite = (id: string, packageName: string, binaryName: string, tests: string[]) => ({
    "binary-id": id,
    "package-name": packageName,
    "binary-name": binaryName,
    "binary-path": binary,
    status: "listed",
    testcases: Object.fromEntries(
      [...tests, ...(auxiliary[id as keyof typeof auxiliary] ?? [])].map((name) => [
        name,
        { ignored: false, "filter-match": { status: "matches" } },
      ]),
    ),
  });
  return {
    "rust-suites": {
      "vize_typechecker::fix_history_diagnostics": suite(
        "vize_typechecker::fix_history_diagnostics",
        "vize_typechecker",
        "fix_history_diagnostics",
        names,
      ),
      "vize_language_server::davinci_ts40_projection": suite(
        "vize_language_server::davinci_ts40_projection",
        "vize_language_server",
        "davinci_ts40_projection",
        projectionTests,
      ),
    },
  };
}
