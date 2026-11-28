import { appendFileSync } from "node:fs";
import { collectStdout, println, run, runMain, writeStderr } from "../command_io.ts";
import { cliArgs, nonEmptyEnv } from "../command_runtime.ts";
import { npmRegistryPackagePath } from "../publish_npm_package/registry.ts";
import { editorArtifactsForResume } from "../editor-platforms.ts";
import { authority, git, runtimeArtifact } from "../native-runtime/authority.ts";
import {
  backfillTag,
  higherStableVersions,
  releaseRunSource,
  validateResumePolicy,
  type ReleaseRunFacts,
} from "./policy.ts";

interface GitHubRun {
  event?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_sha?: unknown;
  head_branch?: unknown;
  display_title?: unknown;
  path?: unknown;
  repository?: { full_name?: unknown };
}

interface GitHubArtifacts {
  artifacts?: Array<{ name?: unknown; expired?: unknown }>;
}

interface PackageManifest {
  name?: unknown;
  napi?: { targets?: unknown };
  optionalDependencies?: unknown;
}

function fail(message: string): number {
  writeStderr(`${message}\n`);
  return 1;
}

function parseManifest(path: string, source: string): PackageManifest | null {
  try {
    const content = git(["show", `${source}:${path}`]).toString();
    return JSON.parse(content) as PackageManifest;
  } catch {
    return null;
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : [];
}

function releasePackageNames(selected: ReturnType<typeof authority>): string[] | null {
  const native = parseManifest("npm/native/package.json", selected.source);
  if (native === null || typeof native.name !== "string") return null;
  const optional = native.optionalDependencies;
  if (optional === null || typeof optional !== "object" || Array.isArray(optional)) return null;
  const dirs = ["npm/fresco-native", "npm/wasm", ...selected.directories].filter(
    (value) => value !== "",
  );
  const names = [native.name, ...Object.keys(optional)];
  for (const dir of dirs) {
    const manifest = parseManifest(`${dir}/package.json`, selected.source);
    if (manifest === null || typeof manifest.name !== "string") return null;
    if (!names.includes(manifest.name)) names.push(manifest.name);
  }
  return names;
}

function requiredArtifacts(selected: ReturnType<typeof authority>): string[] | null {
  const native = parseManifest("npm/native/package.json", selected.source);
  const fresco = parseManifest("npm/fresco-native/package.json", selected.source);
  const nativeTargets = stringArray(native?.napi?.targets);
  const frescoTargets = stringArray(fresco?.napi?.targets);
  if (nativeTargets.length === 0 || frescoTargets.length === 0) return null;
  return [
    "npm-packages",
    "npm-package-wasm",
    ...(selected.directory === undefined ? [] : [runtimeArtifact]),
    ...nativeTargets.map((target) => `bindings-${target}`),
    ...frescoTargets.map((target) => `fresco-bindings-${target}`),
  ];
}

async function githubJson<T>(path: string): Promise<T | null> {
  const api = nonEmptyEnv("GITHUB_API_URL") ?? "https://api.github.com";
  const token = nonEmptyEnv("GITHUB_TOKEN");
  try {
    const response = await fetch(`${api}${path}`, {
      headers: {
        accept: "application/vnd.github+json",
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        "x-github-api-version": "2022-11-28",
      },
    });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

function remoteReleaseVersions(output: string): string[] {
  return output
    .split("\n")
    .map((line) => /refs\/tags\/v(\d+\.\d+\.\d+)$/.exec(line)?.[1])
    .filter((value): value is string => value !== undefined);
}

function remoteReleaseSources(output: string): Map<string, string> {
  return new Map(
    output.split("\n").flatMap((line) => {
      const match = /^([a-f0-9]{40})\s+refs\/tags\/v(\d+\.\d+\.\d+)$/.exec(line);
      return match ? [[match[2]!, match[1]!] as const] : [];
    }),
  );
}

async function visiblePackage(name: string, version: string): Promise<boolean> {
  const runId = nonEmptyEnv("GITHUB_RUN_ID") ?? "resume";
  const url = `https://registry.npmjs.org/${npmRegistryPackagePath(name)}/${version}?vize-resume-check=${runId}`;
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", "cache-control": "no-cache" },
    });
    if (!response.ok) return false;
    const body = (await response.json()) as { name?: unknown; version?: unknown };
    return body.name === name && body.version === version;
  } catch {
    return false;
  }
}

async function npmResume(version: string, runId: string): Promise<number> {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[1-9]\d*$/.test(runId)) {
    return fail("Usage: npm_resume/main.ts <stable-version> <release-run-id>");
  }
  if ((nonEmptyEnv("RELEASE_SOURCE_INPUT") ?? "") !== "") {
    return fail("source cannot be combined with npm resume");
  }
  const repository = nonEmptyEnv("GITHUB_REPOSITORY");
  if (repository === undefined) return fail("GITHUB_REPOSITORY is required");
  const [runData, artifactData] = await Promise.all([
    githubJson<GitHubRun>(`/repos/${repository}/actions/runs/${runId}`),
    githubJson<GitHubArtifacts>(
      `/repos/${repository}/actions/runs/${runId}/artifacts?per_page=100`,
    ),
  ]);
  if (runData === null || artifactData === null) return fail("Failed to read the release run");

  const tag = `v${version}`;
  if ((await run("git", ["fetch", "--no-tags", "--depth=2", "origin", `refs/tags/${tag}`])) !== 0)
    return fail(`Failed to fetch ${tag}`);
  const tagSha = (await collectStdout("git", ["rev-parse", "FETCH_HEAD"])).stdout.trim();
  const tagParent = (await collectStdout("git", ["rev-parse", "FETCH_HEAD^"])).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(tagSha) || !/^[0-9a-f]{40}$/.test(tagParent))
    return fail(`Failed to resolve ${tag}`);

  const tags = await collectStdout("git", ["ls-remote", "--tags", "--refs", "origin", "v*"]);
  if (tags.status !== 0) return fail("Failed to read release tags");
  const higherVersions = higherStableVersions(version, remoteReleaseVersions(tags.stdout));
  const tagSources = remoteReleaseSources(tags.stdout);
  if (tagSources.get(version) !== tagSha)
    return fail("Target release tag changed during resume admission");
  let selected: ReturnType<typeof authority>;
  try {
    selected = authority(tagSha);
  } catch {
    return fail("Failed to read immutable release package authority");
  }
  const packageNames = releasePackageNames(selected);
  const artifacts = requiredArtifacts(selected);
  if (packageNames === null || artifacts === null) return fail("Failed to read release manifests");

  const incompleteHigherPackages: string[] = [];
  for (const higher of higherVersions) {
    if (
      (await run("git", ["fetch", "--no-tags", "--depth=1", "origin", `refs/tags/v${higher}`])) !==
      0
    )
      return fail(`Failed to fetch immutable higher release v${higher}`);
    const higherSource = (await collectStdout("git", ["rev-parse", "FETCH_HEAD"])).stdout.trim();
    if (higherSource !== tagSources.get(higher))
      return fail(`Higher release v${higher} tag changed during resume admission`);
    let higherPackages: string[] | null;
    try {
      higherPackages = releasePackageNames(authority(higherSource));
    } catch {
      return fail(`Failed to read immutable higher release v${higher} package authority`);
    }
    if (higherPackages === null)
      return fail(`Failed to read immutable higher release v${higher} manifests`);
    const visible = await Promise.all(higherPackages.map((name) => visiblePackage(name, higher)));
    for (let index = 0; index < higherPackages.length; index++) {
      if (!visible[index]) incompleteHigherPackages.push(`${higherPackages[index]}@${higher}`);
    }
  }
  const finalTags = await collectStdout("git", ["ls-remote", "--tags", "--refs", "origin", "v*"]);
  if (finalTags.status !== 0) return fail("Failed to recheck immutable release tags");
  const finalSources = remoteReleaseSources(finalTags.stdout);
  if (
    [version, ...higherVersions].some(
      (value) => finalSources.get(value) !== tagSources.get(value),
    ) ||
    JSON.stringify(higherStableVersions(version, remoteReleaseVersions(finalTags.stdout))) !==
      JSON.stringify(higherVersions)
  )
    return fail("Release tag authority changed during resume admission");

  const runFacts: ReleaseRunFacts = {
    repository:
      typeof runData.repository?.full_name === "string" ? runData.repository.full_name : "",
    workflowPath: typeof runData.path === "string" ? runData.path : "",
    event: typeof runData.event === "string" ? runData.event : "",
    branch: typeof runData.head_branch === "string" ? runData.head_branch : "",
    status: typeof runData.status === "string" ? runData.status : "",
    conclusion: typeof runData.conclusion === "string" ? runData.conclusion : null,
    headSha: typeof runData.head_sha === "string" ? runData.head_sha : "",
    sourceSha:
      typeof runData.display_title === "string" ? releaseRunSource(runData.display_title) : null,
  };
  const artifactNames = (artifactData.artifacts ?? [])
    .filter((artifact) => artifact.expired === false && typeof artifact.name === "string")
    .map((artifact) => artifact.name as string);
  const errors = validateResumePolicy({
    repository,
    run: runFacts,
    tagParent,
    artifactNames,
    requiredArtifacts: artifacts,
    targetVersion: version,
    higherVersions,
    incompleteHigherPackages,
  });
  if (errors.length > 0) return fail(errors.join("\n"));

  const taggedWorkflow = await collectStdout("git", [
    "show",
    `${tagSha}:.github/workflows/release.yml`,
  ]);
  if (taggedWorkflow.status !== 0) return fail("Failed to read immutable release workflow");
  let editorPlatforms: boolean;
  try {
    editorPlatforms = editorArtifactsForResume(taggedWorkflow.stdout, artifactNames);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  const publishTag = higherVersions.length === 0 ? "" : backfillTag(version);
  const output = nonEmptyEnv("GITHUB_OUTPUT");
  if (output === undefined) return fail("GITHUB_OUTPUT is required");
  appendFileSync(
    output,
    [
      `version=${version}`,
      `tag=${tag}`,
      `sha=${tagSha}`,
      `publish_tag=${publishTag}`,
      `allow_newer_tag=${higherVersions.length === 0 ? "" : "true"}`,
      `editor_platform_artifacts=${editorPlatforms ? "1" : "0"}`,
      `native_runtime=${selected.directory !== undefined}`,
      `js_packages=${selected.directories.join(" ")}`,
    ].join("\n") + "\n",
  );
  println(
    higherVersions.length === 0
      ? `Resuming current release ${tag} from run ${runId}`
      : `Backfilling ${tag} from run ${runId} without moving latest beyond ${higherVersions.at(-1)}`,
  );
  return 0;
}

if (import.meta.main) runMain(() => npmResume(cliArgs()[0] ?? "", cliArgs()[1] ?? ""));
