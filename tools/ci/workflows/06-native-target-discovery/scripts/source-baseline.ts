import assert from "node:assert/strict";

interface BaselineIdentity {
  eventName?: string;
  eventSource?: string;
  eventRef?: string;
  requestedBase?: string;
  event?: unknown;
}
export interface SourceBaseline {
  readonly authority: "pull-request-merge-parents" | "explicit-dispatch";
  readonly source: string;
  readonly eventBase: string;
  readonly actualBase: string;
  readonly eventHead: string | null;
  readonly eventRef: string | null;
  readonly pullRequest: number | null;
}

function sha(value: unknown): asserts value is string {
  assert(typeof value === "string" && /^[a-f\d]{40}$/u.test(value), "exact Git SHA required");
}
function object(value: unknown): Record<string, unknown> {
  assert(value && typeof value === "object" && !Array.isArray(value), "event object required");
  return value as Record<string, unknown>;
}

/** A PR baseline comes from the authenticated checked-out merge, never a moving branch. */
export function selectSourceBaseline(
  source: string,
  identity: BaselineIdentity,
  git: (args: readonly string[]) => string,
): SourceBaseline {
  sha(source);
  const eventBase = identity.requestedBase;
  sha(eventBase);
  if (identity.eventName === "workflow_dispatch")
    return {
      authority: "explicit-dispatch",
      source,
      eventBase,
      actualBase: eventBase,
      eventHead: null,
      eventRef: identity.eventRef ?? null,
      pullRequest: null,
    };
  assert.equal(
    identity.eventName,
    "pull_request",
    "only PR merges or explicit dispatch are admitted",
  );
  sha(identity.eventSource);
  assert.equal(source, identity.eventSource, "checkout must equal the event source");
  assert.equal(
    git(["rev-parse", "HEAD"]).trim(),
    source,
    "actual checkout must equal the selected source",
  );
  const event = object(identity.event);
  const pull = object(event.pull_request);
  const number = event.number;
  assert(typeof number === "number" && Number.isSafeInteger(number) && number > 0);
  assert.equal(pull.number, number, "event and pull request numbers must agree");
  const eventRef = `refs/pull/${number}/merge`;
  assert.equal(identity.eventRef, eventRef, "the actual event must be a PR merge");
  assert.equal(object(pull.base).sha, eventBase, "explicit baseline must equal the event base");
  const eventHead = object(pull.head).sha;
  sha(eventHead);
  assert.equal(
    git(["rev-parse", `refs/remotes/pull/${number}/merge^{commit}`]).trim(),
    source,
    "the fetched PR merge reference must identify this exact checkout",
  );
  const parents = git(["show", "-s", "--format=%P", source]).trim().split(" ");
  assert.equal(parents.length, 2, "exactly two actual merge parents required");
  const [actualBase, actualHead] = parents;
  sha(actualBase);
  sha(actualHead);
  assert.equal(actualHead, eventHead, "the second merge parent must equal the explicit PR head");
  git(["merge-base", "--is-ancestor", eventBase, actualBase]);
  return {
    authority: "pull-request-merge-parents",
    source,
    eventBase,
    actualBase,
    eventHead,
    eventRef,
    pullRequest: number,
  };
}
