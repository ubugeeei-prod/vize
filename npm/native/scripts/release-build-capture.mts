/** Optional normal-release reporting. Default build argv/environment are untouched. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  releaseCaptureRoot,
  releaseRequestPath,
  releaseSource,
  releaseProvider,
  releaseSave,
  releaseFileIdentity,
  requireNormalReleaseEnvironment,
  requireUnusedTarget,
  releaseCompilerEnvironment,
} from "./release-build-source.mts";

export interface ReleaseCaptureContext {
  platform: string;
  arch: string;
  actions: string | undefined;
  runId: string | undefined;
}
const actualContext = (): ReleaseCaptureContext => ({
  platform: process.platform,
  arch: process.arch,
  actions: process.env.GITHUB_ACTIONS,
  runId: process.env.GITHUB_RUN_ID,
});
function requireContext(context: ReleaseCaptureContext): void {
  assert.equal(context.platform, "linux");
  assert.equal(context.arch, "x64");
  assert.equal(context.actions, "true");
  assert.match(context.runId ?? "", /^[1-9][0-9]*$/u);
}
interface ReleaseRequest {
  schema: string;
  version: number;
  role: "base" | "head";
  runId: string;
  source: { head: string; tree: string };
  targetDir: string;
  directory: string;
}
export function writeReleaseCaptureRequest(
  nativeDir: string,
  role: string,
  environment = process.env,
  context = actualContext(),
) {
  requireContext(context);
  requireNormalReleaseEnvironment(environment);
  assert(role === "base" || role === "head");
  const targetDir = requireUnusedTarget(environment);
  const directory = path.join(releaseCaptureRoot(nativeDir), role);
  assert(!existsSync(directory), "never overwrite an attempted release capture");
  const source = releaseSource(nativeDir, path.join(directory, "request-source"));
  const provider = releaseProvider(nativeDir, path.join(directory, "request-provider"));
  const request: ReleaseRequest = {
    schema: "vize.normal-native-release-capture-request",
    version: 1,
    role,
    runId: context.runId!,
    source: { head: source.source.head, tree: source.source.tree },
    targetDir,
    directory,
  };
  releaseSave(path.join(directory, "request-observation.json"), {
    request,
    source,
    provider,
    interpretation: "request only; no build or performance admission",
  });
  releaseSave(releaseRequestPath(nativeDir), request);
  return request;
}
export function requestReleaseCaptureIfSelected(
  nativeDir: string,
  args: readonly string[],
): boolean {
  if (!args.includes("--request-release-capture")) return false;
  assert(args.includes("--release"), "release capture requires the owning --release build");
  const index = args.indexOf("--capture-role");
  assert(index >= 0 && args[index + 1]);
  writeReleaseCaptureRequest(nativeDir, args[index + 1]!);
  return true;
}
export function prepareReleaseCapture(
  nativeDir: string,
  isRelease: boolean,
  environment: NodeJS.ProcessEnv,
  context = actualContext(),
) {
  if (!existsSync(releaseRequestPath(nativeDir))) return null;
  assert(isRelease, "a normal-release request cannot authorize a debug/CI build");
  requireContext(context);
  requireNormalReleaseEnvironment(environment);
  const request = JSON.parse(readFileSync(releaseRequestPath(nativeDir), "utf8")) as ReleaseRequest;
  assert.deepEqual(Object.keys(request), [
    "schema",
    "version",
    "role",
    "runId",
    "source",
    "targetDir",
    "directory",
  ]);
  assert.equal(request.schema, "vize.normal-native-release-capture-request");
  assert.equal(request.version, 1);
  assert(request.role === "base" || request.role === "head");
  assert.equal(request.runId, context.runId);
  assert.equal(request.targetDir, requireUnusedTarget(environment));
  assert.equal(request.directory, path.join(releaseCaptureRoot(nativeDir), request.role));
  assert.match(environment.VIZE_NATIVE_BUILD_TOKEN ?? "", /^[0-9a-f]{32}$/u);
  const before = releaseSource(nativeDir, path.join(request.directory, "before"));
  assert.deepEqual({ head: before.source.head, tree: before.source.tree }, request.source);
  const provider = releaseProvider(nativeDir, path.join(request.directory, "before-provider"));
  const original = JSON.parse(
    readFileSync(path.join(request.directory, "request-observation.json"), "utf8"),
  ) as { source: typeof before; provider: typeof provider };
  assert.deepEqual(releaseFileIdentity(before.files), releaseFileIdentity(original.source.files));
  assert.deepEqual(
    releaseFileIdentity(before.wrappers),
    releaseFileIdentity(original.source.wrappers),
  );
  assert.deepEqual(
    releaseFileIdentity(provider.files),
    releaseFileIdentity(original.provider.files),
  );
  return {
    nativeDir,
    request,
    before,
    provider,
    environment,
    compilerEnvironment: releaseCompilerEnvironment(environment),
  };
}
export type PreparedReleaseCapture = NonNullable<ReturnType<typeof prepareReleaseCapture>>;
