// Release entry point. Locally it dispatches the Release workflow; in CI it
// picks the next version, stamps it and pushes the tag the workflow builds.
import { appendFileSync } from "node:fs";
import { collectStdout, println, run, runMain, writeStderr } from "../command_io.ts";
import { cliArgs, nonEmptyEnv, readFileToString } from "../command_runtime.ts";
import { cadenceDecision, readCadenceInput, releaseRunning } from "./cadence.ts";
import { publishedCrates } from "../publish_crates/main.ts";
import { queryCrateVersion, type CrateVersionState } from "../publish_crates/registry.ts";
import { stampVersion } from "./stamp.ts";
import { releaseQuota } from "./quota_entry.ts";
import {
  cratePublicationDecision,
  quotaCommandStatus,
  recordCratePublication,
} from "./crate_publication.ts";
import {
  highestReleaseVersion,
  isPublishableVersion,
  isUnclaimedVersion,
  nextReleaseVersion,
  priorReleaseVersion,
  workspaceVersionFromContent,
} from "./versions.ts";

const USAGE = `Usage:
  main.ts dispatch [version] dispatch the Release workflow on main (\`vp run release\`)
  main.ts next               print the version the next release stamps
  main.ts stamp <version>    stamp <version> into the working tree
  main.ts cut [version]      CI only: stamp, commit and push a release candidate ref
  main.ts cadence            CI only: decide whether a scheduled run releases
  main.ts quota <version>    CI only: refuse a crate write without fresh admission
  main.ts quota-publication <version> CI only: fresh admission; publish or defer crates
  main.ts quota-dry-run <version> CI only: read public quota without publishing
`;

function fail(message: string): number {
  writeStderr(message);
  return 1;
}

function workspaceVersion(): string | null {
  const cargoToml = readFileToString("Cargo.toml");
  return cargoToml === null ? null : workspaceVersionFromContent(cargoToml);
}

/** Release tags already on the remote, including burned ones. */
async function remoteTagVersions(): Promise<string[] | null> {
  const output = await collectStdout("git", ["ls-remote", "--tags", "--refs", "origin", "v*"]);
  if (output.status !== 0) return null;
  return output.stdout
    .split("\n")
    .map((line) => line.split("refs/tags/")[1])
    .filter((tag): tag is string => tag !== undefined && tag !== "");
}

/** Versions of the `vize` npm package, which every release publishes. */
async function npmVersions(): Promise<string[] | null> {
  try {
    const response = await fetch("https://registry.npmjs.org/vize", {
      headers: { accept: "application/vnd.npm.install-v1+json" },
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { versions?: Record<string, unknown> };
    return Object.keys(body.versions ?? {});
  } catch {
    return null;
  }
}

type CrateVersionQuery = (crateName: string, version: string) => Promise<CrateVersionState>;

export interface PriorReleaseCompleteness {
  version: string | null;
  /** Targets that block the next version. */
  incomplete: string[];
  /** crates.io targets that are still missing; reported, never blocking. */
  lagging: string[];
}

/**
 * Every tagged release must reach npm before another version can be cut, so
 * no install skips a version. crates.io only gets reported: its index can
 * stall for hours (it did on 2026-10-26), and holding npm releases behind it
 * breaks release-per-fix while leaving no npm user on a newer engine.
 */
export function incompletePriorReleaseTargets(
  version: string,
  npmPublished: readonly string[],
): string[] {
  return npmPublished.includes(version) ? [] : [`npm:vize@${version}`];
}

/** Crates from the publisher's canonical list that crates.io lacks at `version`. */
export async function laggingPriorReleaseCrates(
  version: string,
  query: CrateVersionQuery = queryCrateVersion,
): Promise<string[]> {
  const lagging: string[] = [];
  for (let index = 0; index < publishedCrates.length; index += 4) {
    const batch = publishedCrates.slice(index, index + 4);
    const states = await Promise.all(batch.map((crate) => query(crate, version)));
    states.forEach((state, offset) => {
      if (state.kind !== "published") {
        lagging.push(`crates:${batch[offset]}@${version}`);
      }
    });
  }
  return lagging;
}

/** Public-registry state for the release tag before `requested`. */
export async function priorReleaseCompleteness(
  tags: readonly string[],
  npmPublished: readonly string[],
  query: CrateVersionQuery = queryCrateVersion,
  requested?: string,
): Promise<PriorReleaseCompleteness> {
  const version = priorReleaseVersion(tags, requested);
  if (version === null) return { version, incomplete: [], lagging: [] };
  return {
    version,
    incomplete: incompletePriorReleaseTargets(version, npmPublished),
    lagging: await laggingPriorReleaseCrates(version, query),
  };
}

function reportLagging({ version, lagging }: PriorReleaseCompleteness): void {
  if (lagging.length === 0) return;
  writeStderr(`v${version} is still missing on crates.io: ${lagging.join(", ")}\n`);
}

/** A cadence skip when the registry preflight cannot prove the prior release complete. */
export function cadenceRegistryDecision(completeness: PriorReleaseCompleteness | null) {
  if (completeness === null) {
    return { release: false, reason: "release registry preflight unavailable" };
  }
  if (completeness.incomplete.length === 0) return null;
  return {
    release: false,
    reason: `v${completeness.version} is incomplete in public registries`,
  };
}

async function priorReleaseIsComplete(
  tags: readonly string[],
  npmPublished: readonly string[],
  requested: string | undefined,
): Promise<boolean> {
  const completeness = await priorReleaseCompleteness(
    tags,
    npmPublished,
    queryCrateVersion,
    requested,
  );
  reportLagging(completeness);
  const { version, incomplete } = completeness;
  if (incomplete.length === 0) return true;
  writeStderr(
    `Refusing to cut a new version before v${version} is complete: ${incomplete.join(", ")}\n`,
  );
  return false;
}

/**
 * The version the next cut stamps. Every claimed version counts, so a prior
 * release still on its way to npm does not change the answer: only `cut`
 * refuses to go past it.
 */
export function nextStampVersion(
  current: string,
  tags: readonly string[],
  npmPublished: readonly string[],
): string | null {
  return nextReleaseVersion([current, ...tags, ...npmPublished]);
}

/** The requested version if it is still unclaimed, else the next minor. */
async function resolveVersion(
  current: string,
  requested: string | undefined,
): Promise<string | null> {
  const [tags, published] = await Promise.all([remoteTagVersions(), npmVersions()]);
  if (tags === null || published === null) {
    writeStderr("Failed to read release tags or npm versions\n");
    return null;
  }
  if (!(await priorReleaseIsComplete(tags, published, requested))) return null;
  const claimed = [current, ...tags, ...published];
  if (requested === undefined) return nextReleaseVersion(claimed);
  if (isUnclaimedVersion(requested, claimed)) return requested;
  writeStderr(
    isPublishableVersion(requested)
      ? `${requested} is not above every existing tag and npm version\n`
      : `${requested} is neither a stable version nor a numbered alpha, beta or rc\n`,
  );
  return null;
}

async function git(...args: string[]): Promise<boolean> {
  return (await run("git", args)) === 0;
}

/** Candidate refs are keyed by the main commit they stamp. */
export const candidateRef = (source: string) => `refs/release-candidates/${source}`;

/**
 * Stamps and commits the release version and pushes the commit to a candidate
 * ref. The tag is only pushed once every artifact is built, so a failed build
 * burns no version and the next run retries the same number. The crate quota
 * never refuses a cut: a refused budget defers only crates.io (npm-first).
 */
async function cut(current: string, requested: string | undefined): Promise<number> {
  const version = await resolveVersion(current, requested);
  if (version === null) return 1;
  const tag = `v${version}`;
  const source = (await collectStdout("git", ["rev-parse", "HEAD"])).stdout.trim();
  const ref = candidateRef(source);
  println(`Preparing ${tag} from ${source} (workspace manifests say ${current})`);
  if (!(await stampVersion(current, version))) return 1;
  const ok =
    (await git(
      "-c",
      "user.name=github-actions[bot]",
      "-c",
      "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "commit",
      "--all",
      "--quiet",
      "--no-verify",
      "-m",
      `chore(release): ${tag}`,
    )) && (await git("push", "--force", "origin", `HEAD:${ref}`));
  if (!ok) return fail(`Failed to commit or push ${ref}\n`);
  const sha = (await collectStdout("git", ["rev-parse", "HEAD"])).stdout.trim();
  const output = nonEmptyEnv("GITHUB_OUTPUT");
  if (output !== undefined) {
    appendFileSync(output, `version=${version}\ntag=${tag}\nsha=${sha}\nref=${ref}\n`);
  }
  println(`Pushed ${ref} at ${sha}`);
  return 0;
}

function finishCadence(
  decision: { release: boolean; reason: string },
  greenSha: string | null,
): number {
  println(`${decision.release ? "Releasing" : "Skipping"} ${greenSha ?? "-"}: ${decision.reason}`);
  const output = nonEmptyEnv("GITHUB_OUTPUT");
  if (output !== undefined) {
    appendFileSync(output, `release=${decision.release}\nsha=${greenSha ?? ""}\n`);
  }
  return 0;
}

/** Writes release=true|false and the green main sha for a scheduled run. */
async function cadence(): Promise<number> {
  const [tags, npmPublished] = await Promise.all([remoteTagVersions(), npmVersions()]);
  if (tags === null || npmPublished === null) {
    return finishCadence(cadenceRegistryDecision(null)!, null);
  }
  const completeness = await priorReleaseCompleteness(tags, npmPublished);
  reportLagging(completeness);
  const registryDecision = cadenceRegistryDecision(completeness);
  if (registryDecision !== null) return finishCadence(registryDecision, null);
  const highest = highestReleaseVersion(tags);
  const input = await readCadenceInput(highest === null ? null : `v${highest}`);
  const attempted =
    input.greenSha !== null &&
    (
      await collectStdout("git", ["ls-remote", "origin", candidateRef(input.greenSha)])
    ).stdout.trim() !== "";
  const decision = cadenceDecision({ ...input, attempted, running: await releaseRunning() });
  if (!decision.release) return finishCadence(decision, input.greenSha);
  const version = nextReleaseVersion([workspaceVersion() ?? "", ...tags, ...npmPublished]);
  if (version === null)
    return finishCadence(
      { release: false, reason: "next release version unavailable" },
      input.greenSha,
    );
  // The crate quota never holds a release: the Release run defers crates.io alone.
  return finishCadence(decision, input.greenSha);
}

export async function release(args: readonly string[]): Promise<number> {
  const [command, value, ...rest] = args;
  if (rest.length > 0) return fail(USAGE);
  const current = workspaceVersion();
  if (current === null) return fail("Failed to read the workspace version from Cargo.toml\n");
  switch (command) {
    case "next": {
      // Read-only: cache warmers stamp this while a prior release is still publishing.
      const [tags, published] = await Promise.all([remoteTagVersions(), npmVersions()]);
      if (tags === null || published === null)
        return fail("Failed to read release tags or npm versions\n");
      const version = nextStampVersion(current, tags, published);
      if (version === null) return 1;
      println(version);
      return 0;
    }
    case "cadence":
      return cadence();
    case "quota":
    case "quota-publication":
    case "quota-dry-run": {
      if (nonEmptyEnv("GITHUB_ACTIONS") !== "true" || value === undefined) return fail(USAGE);
      const report = await releaseQuota(value, command !== "quota-dry-run");
      if (command === "quota-publication")
        recordCratePublication(value, cratePublicationDecision(report));
      return quotaCommandStatus(command, report.kind);
    }
    case "stamp":
      if (value === undefined) return fail(USAGE);
      return (await stampVersion(current, value)) ? 0 : 1;
    case "cut":
      if (nonEmptyEnv("GITHUB_ACTIONS") !== "true") return fail("cut runs only in CI\n");
      return cut(current, value);
    case "dispatch": {
      if (value !== undefined && !isPublishableVersion(value)) return fail(USAGE);
      const inputs = value === undefined ? [] : ["-f", `version=${value}`];
      return run("gh", ["workflow", "run", "release.yml", "--ref", "main", ...inputs]);
    }
    default:
      return fail(USAGE);
  }
}

if (import.meta.main) {
  runMain(() => release(cliArgs()));
}
