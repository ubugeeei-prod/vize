import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  legacyRouteWitnessPaths,
  removedLegacyManifests,
  retiredLegacyRouteWitnesses,
} from "./legacy-deletion-guard.ts";

export interface RetirementContext {
  event: string;
  githubSha: string;
  baseSha?: string;
  prHeadSha?: string;
  mergeGroupHeadSha?: string;
}

export interface RetirementPlan {
  schema: "vize.legacy-retirement-plan";
  version: 1;
  event: string;
  sourceRevision: string;
  sourceTree: string;
  baseRevision: string | null;
  baseTree: string | null;
  candidateRevision: string;
  candidateTree: string;
  removedManifests: string[];
  retiredRoutes: string[];
  retirement: boolean;
  retirementFull: boolean;
}

const sha = (value: string | undefined, label: string): string => {
  assert(value && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value), label);
  return value;
};

/** Failed Git reads are fatal; only a proven absent tree path is absent. */
export function planLegacyRetirement(
  context: RetirementContext,
  cwd = process.cwd(),
): RetirementPlan {
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  assert(
    ["pull_request", "merge_group", "push", "schedule", "workflow_dispatch"].includes(
      context.event,
    ),
  );
  const sourceRevision = sha(context.githubSha, "exact event source required");
  assert.equal(git("rev-parse", "HEAD"), sourceRevision, "physical source differs from event");
  const sourceTree = sha(git("rev-parse", `${sourceRevision}^{tree}`), "source tree required");
  const applicable = context.event === "pull_request" || context.event === "merge_group";
  let baseRevision: string | null = null;
  let baseTree: string | null = null;
  let candidateRevision = sourceRevision;
  const ensure = (revision: string) => {
    try {
      git("cat-file", "-e", `${revision}^{commit}`);
    } catch {
      git("fetch", "--no-tags", "--depth=1", "origin", revision);
      git("cat-file", "-e", `${revision}^{commit}`);
    }
  };
  if (applicable) {
    baseRevision = sha(context.baseSha, "exact retirement base required");
    candidateRevision = sha(
      context.event === "pull_request" ? context.prHeadSha : context.mergeGroupHeadSha,
      "exact authored PR or merge-group head required",
    );
    if (context.event === "merge_group") {
      assert.equal(
        candidateRevision,
        sourceRevision,
        "merge-group source must be the actual group head",
      );
      assert(!context.prHeadSha, "merge-group planning cannot use a PR head fallback");
    }
    ensure(baseRevision);
    ensure(candidateRevision);
    baseTree = sha(git("rev-parse", `${baseRevision}^{tree}`), "base tree required");
  }
  const candidateTree = sha(
    git("rev-parse", `${candidateRevision}^{tree}`),
    "candidate tree required",
  );
  const filesAt = (revision: string) =>
    Object.fromEntries(
      legacyRouteWitnessPaths().map((path) => {
        const present = git("ls-tree", "--name-only", revision, "--", path);
        assert(present === "" || present === path, "unexpected retirement tree path");
        return [path, present === "" ? undefined : git("show", `${revision}:${path}`)];
      }),
    );
  const removedManifests =
    baseRevision === null
      ? []
      : removedLegacyManifests(
          git("diff", "--name-status", "-M", baseRevision, candidateRevision, "--", "crates"),
        );
  const retiredRoutes =
    baseRevision === null
      ? []
      : retiredLegacyRouteWitnesses(filesAt(baseRevision), filesAt(candidateRevision));
  const retirement = removedManifests.length > 0 || retiredRoutes.length > 0;
  return {
    schema: "vize.legacy-retirement-plan",
    version: 1,
    event: context.event,
    sourceRevision,
    sourceTree,
    baseRevision,
    baseTree,
    candidateRevision,
    candidateTree,
    removedManifests,
    retiredRoutes,
    retirement,
    retirementFull: context.event === "merge_group" && retirement,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const plan = planLegacyRetirement({
    event: process.env.GITHUB_EVENT_NAME ?? "",
    githubSha: process.env.GITHUB_SHA ?? "",
    baseSha: process.env.EVENT_BASE_SHA,
    prHeadSha: process.env.PR_HEAD_SHA,
    mergeGroupHeadSha: process.env.MERGE_GROUP_HEAD_SHA,
  });
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `retirement=${plan.retirement}`,
        `retirement-full=${plan.retirementFull}`,
        `retirement-plan=${JSON.stringify(plan)}`,
      ].join("\n") + "\n",
    );
  process.stdout.write(JSON.stringify(plan) + "\n");
}
