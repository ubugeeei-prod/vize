import { beforeRoleNames } from "../../../.x/support/role-move-source.ts";

// Jobs whose planner can select only a skip notice take a hosted runner then,
// so they never hold a Blacksmith slot to print it. Their selected
// path keeps the reviewed maximum runner.
export const plannedBusyRunner = "blacksmith-32vcpu-ubuntu-2404";
export const plannedIdleRunner = "ubuntu-24.04";

export const plannedRunnerJobs: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "check.yml": {
    "security-audit": "needs.iteration-plan.outputs.dependencies == 'true'",
    "node-engine-compat": "needs.iteration-plan.outputs.engines == 'true'",
    "check-vize-apps": "needs.iteration-plan.outputs.apps == 'true'",
  },
  "pr-source-checks.yml": {
    "wasm-release-check":
      "contains(fromJSON(needs.pr-source-plan.outputs.rust-plan).packages, 'vize_ffi')",
    "ci-selection-tests": "needs.pr-source-plan.outputs.tooling == 'true'",
    "pr-native-runtime": "matrix.lane != 'none'",
    "pr-playground-test": "needs.pr-source-plan.outputs.playground == 'true'",
  },
};

export function plannedRunner(condition: string) {
  return `\${{ ${condition} && '${plannedBusyRunner}' || '${plannedIdleRunner}' }}`;
}

/** The reviewed condition when `runs-on` is exactly this job's planned runner. */
export function plannedRunnerCondition(file: string, job: string, runsOn: unknown) {
  const condition = plannedRunnerJobs[file]?.[job];
  if (condition === undefined) return undefined;
  // A frozen workflow names every crate as before the role folders.
  const planned = plannedRunner(condition);
  return runsOn === planned || runsOn === beforeRoleNames(planned) ? condition : undefined;
}
