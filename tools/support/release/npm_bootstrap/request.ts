/** Narrow request and package admission for the credential-free first-publish handoff. */
import { runtimeName } from "../native-runtime/authority.ts";

export const strictVersion =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:(?:0|[1-9]\d*)|(?:\d*[A-Za-z-][0-9A-Za-z-]*))(?:\.(?:(?:0|[1-9]\d*)|(?:\d*[A-Za-z-][0-9A-Za-z-]*)))*)?$/;

/** Deliberate first-publish exceptions. New packages require a reviewed policy change. */
export const bootstrapPackages = new Map([
  ["npm/framework/nuxt-lint-config", "@vizejs/nuxt-lint-config"],
  ["npm/plugin-sdk", "@vizejs/plugin-sdk"],
  ["npm/native-runtime", runtimeName],
] as const);

function requireValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

export interface BootstrapRequest {
  packageName: string;
  packagePath: string;
  releaseRunId: string;
  tagName: string;
  version: string;
}

export function validateRequest(input: {
  packagePath: string;
  releaseRunId: string;
  tagName: string;
  version: string;
  workflowRef: string;
}): BootstrapRequest {
  requireValue(input.workflowRef === "refs/heads/main", "bootstrap must run from main");
  requireValue(strictVersion.test(input.version), "strict package version required");
  requireValue(input.tagName === `v${input.version}`, "tag must exactly match package version");
  requireValue(
    /^[1-9]\d*$/.test(input.releaseRunId) && Number.isSafeInteger(Number(input.releaseRunId)),
    "positive safe Release run ID required",
  );
  const packageName = bootstrapPackages.get(
    input.packagePath as typeof bootstrapPackages extends Map<infer K, string> ? K : never,
  );
  requireValue(packageName !== undefined, "package path is not approved for npm bootstrap");
  return { ...input, packageName };
}
