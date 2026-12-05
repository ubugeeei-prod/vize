import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import {
  isPublished,
  prepareDraft,
  publishDraft,
} from "../../../.github/scripts/workflows/release/publication.ts";
import { readAutomationPrograms } from "../support/automation-source.ts";

const configuration = {
  repository: "owner/repository",
  tag: "v1.2.3",
  token: "test-token",
  api: "https://api.github.test",
};
const release = { id: 42, tag_name: configuration.tag, draft: true };

function github(responses: Array<{ status?: number; body?: unknown }>) {
  const requests: Array<{ url: string; method: string; body: unknown }> = [];
  const fetcher: typeof fetch = async (input, options) => {
    const body = options?.body;
    assert.ok(body == null || typeof body === "string", "release requests use JSON strings");
    requests.push({
      url: typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      method: options?.method ?? "GET",
      body: body ? JSON.parse(body) : null,
    });
    const next = responses.shift();
    assert.ok(next, "unexpected GitHub request");
    return new Response(next.body == null ? null : JSON.stringify(next.body), {
      status: next.status ?? 200,
    });
  };
  return { fetcher, requests };
}

test("inspection distinguishes absent, draft and published releases without writing", async () => {
  for (const [response, expected] of [
    [{ status: 404 }, false],
    [{ body: release }, false],
    [{ body: { ...release, draft: false } }, true],
  ] as const) {
    const api = github([response]);
    assert.equal(await isPublished(configuration, api.fetcher), expected);
    assert.deepEqual(
      api.requests.map((request) => request.method),
      ["GET"],
    );
  }
});

test("API failures and malformed release state cannot authorize mutation", async () => {
  for (const response of [
    { status: 403 },
    { status: 500 },
    { body: { ...release, draft: undefined } },
    { body: { ...release, tag_name: "v9.9.9" } },
  ]) {
    const api = github([response]);
    await assert.rejects(isPublished(configuration, api.fetcher));
    assert.deepEqual(
      api.requests.map((request) => request.method),
      ["GET"],
    );
  }
});

test("publication only clears the draft state and applies the selected latest policy", async () => {
  for (const makeLatest of ["true", "false", "legacy"]) {
    const api = github([{ body: release }, { body: { ...release, draft: false } }]);
    await publishDraft(configuration, "42", makeLatest, api.fetcher);
    assert.deepEqual(
      api.requests.map((request) => [request.method, request.body]),
      [
        ["GET", null],
        ["PATCH", { draft: false, make_latest: makeLatest }],
      ],
    );
    assert.ok(api.requests.every((request) => request.url.endsWith("/releases/42")));
  }
});

test("a missing release is prepared as a non-latest draft with the exact candidate and notes", async () => {
  for (const prerelease of ["true", "false"]) {
    const source = "a".repeat(40);
    const api = github([{ status: 404 }, { body: release }]);
    assert.equal(
      await prepareDraft(configuration, source, "Release notes", prerelease, api.fetcher),
      42,
    );
    assert.deepEqual(
      api.requests.map(({ method, body }) => [method, body]),
      [
        ["GET", null],
        [
          "POST",
          {
            tag_name: configuration.tag,
            target_commitish: source,
            name: configuration.tag,
            body: "Release notes",
            generate_release_notes: false,
            draft: true,
            prerelease: prerelease === "true",
            make_latest: "false",
          },
        ],
      ],
    );
  }
});

test("resuming an existing draft preserves its release identity and notes", async () => {
  const api = github([{ body: release }]);
  assert.equal(
    await prepareDraft(configuration, "b".repeat(40), "New notes", "false", api.fetcher),
    42,
  );
  assert.deepEqual(
    api.requests.map((request) => request.method),
    ["GET"],
  );
});

test("preparation cannot mutate a published release or turn API errors into a new draft", async () => {
  for (const response of [
    { status: 403 },
    { status: 500 },
    { body: { ...release, draft: false } },
    { body: { ...release, tag_name: "unexpected" } },
  ]) {
    const api = github([response]);
    await assert.rejects(
      prepareDraft(configuration, "c".repeat(40), "Notes", "false", api.fetcher),
    );
    assert.deepEqual(
      api.requests.map((request) => request.method),
      ["GET"],
    );
  }
  const unused = github([]);
  await assert.rejects(prepareDraft(configuration, "main", "Notes", "false", unused.fetcher));
  await assert.rejects(prepareDraft(configuration, "a".repeat(40), "Notes", "", unused.fetcher));
  assert.deepEqual(unused.requests, []);
});

test("a published release stays read-only on recovery or a repeated publish step", async () => {
  const api = github([{ body: { ...release, draft: false } }]);
  await publishDraft(configuration, "42", "true", api.fetcher);
  assert.deepEqual(
    api.requests.map((request) => request.method),
    ["GET"],
  );
});

test("publication rejects invalid IDs, unexpected tags and unsuccessful finalization", async () => {
  const unused = github([]);
  await assert.rejects(publishDraft(configuration, "", "true", unused.fetcher));
  await assert.rejects(publishDraft(configuration, "42", "invalid", unused.fetcher));
  assert.deepEqual(unused.requests, []);
  const wrongTag = github([{ body: { ...release, tag_name: "v9.9.9" } }]);
  await assert.rejects(publishDraft(configuration, "42", "true", wrongTag.fetcher));
  assert.equal(wrongTag.requests.length, 1);
  const failed = github([{ body: release }, { status: 500 }]);
  await assert.rejects(publishDraft(configuration, "42", "true", failed.fetcher));
});

test("stable and prerelease assets upload to drafts before publication; published reruns skip writes", () => {
  const workflow = parse(readAutomationPrograms(".github", "workflows", "release.yml"));
  const steps = workflow.jobs["github-release"].steps;
  const publication = readFileSync(
    new URL("../../../.github/scripts/workflows/release/publication.ts", import.meta.url),
    "utf8",
  );
  assert.match(publication, /readFileSync\(process\.env\.RELEASE_NOTES_PATH, "utf8"\)/u);
  assert.match(publication, /body: notes,/u);
  assert.match(publication, /generate_release_notes: false,/u);
  const inspect = steps.findIndex((step: { id?: string }) => step.id === "release-state");
  const upload = steps.findIndex((step: { id?: string }) => step.id === "draft-release");
  const publish = steps.findIndex(
    (step: { name?: string }) => step.name === "Publish completed draft release",
  );
  assert.ok(inspect >= 0 && upload > inspect && publish > upload);
  assert.equal(steps[upload].env.GH_TOKEN, "${{ github.token }}");
  assert.equal(steps[upload].env.RELEASE_PRERELEASE, "${{ needs.version.outputs.prerelease }}");
  assert.match(steps[upload].run, /\$VIZE_CI_FILES\/upload-release-assets\.sh/u);
  assert.equal(steps[publish].env.RELEASE_ID, "${{ steps.draft-release.outputs.id }}");
  assert.equal(steps[publish].env.RELEASE_MAKE_LATEST, "${{ needs.version.outputs.make_latest }}");
  for (const step of [steps[upload], steps[publish]]) {
    assert.equal(step.if, "steps.release-state.outputs.published != 'true'");
  }
  // The staged driver survives a checkout of a historical npm-resume tag.
  assert.match(steps[inspect].run, /\$VIZE_CI_FILES\/publication\.ts.*inspect/u);
  assert.match(steps[publish].run, /\$VIZE_CI_FILES\/publication\.ts.*publish/u);
});

type Job = {
  env?: Record<string, string>;
  steps?: Array<{
    name?: string;
    env?: Record<string, string>;
    uses?: string;
    run?: string;
    with?: Record<string, unknown>;
  }>;
};

test("the workflow publishes only the prepared body for the release tag commit", () => {
  const workflow = parse(
    readFileSync(new URL("../../../.github/workflows/release.yml", import.meta.url), "utf8"),
  ) as { jobs: Record<string, Job> };
  const job = workflow.jobs["github-release"];
  const steps = job.steps ?? [];
  const node = steps.findIndex((step) => step.uses?.startsWith("actions/setup-node@"));
  const notes = steps.findIndex((step) => step.name === "Generate release notes");
  const create = steps.findIndex((step) => step.name === "Upload assets to draft release");
  assert.equal(
    steps[notes]?.run,
    'node tools/support/release/github_release_notes.ts "$RELEASE_TAG" "$RELEASE_SHA" "$RUNNER_TEMP/release-notes.md"',
  );
  assert.equal(job.env?.RELEASE_SHA, "${{ needs.version.outputs.sha }}");
  assert.equal(steps[create]?.env?.RELEASE_NOTES_PATH, "${{ runner.temp }}/release-notes.md");
  assert.match(steps[create]?.run ?? "", /\$VIZE_CI_FILES\/upload-release-assets\.sh/u);
  assert.ok(node >= 0 && node < notes && notes < create);
  const read = (file: string) => readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
  const preflight = read(".github/workflows/release-contracts.yml");
  const tests = read(".github/scripts/workflows/release-contracts/test-release-pipeline.sh");
  for (const file of ["release/release-notes", "drop-in-claim-scope"])
    assert.ok(tests.includes(`  tests/tooling/${file}.test.ts \\\n`), file);
  for (const input of [
    ".github/workflows/release*.yml",
    ".github/release-notes/drop-in-scope.md",
    "tests/tooling/drop-in-claim-scope.test.ts",
  ]) {
    assert.ok(preflight.includes(`      - "${input}"\n`));
  }
  const scope = readFileSync(
    new URL("../../../.github/release-notes/drop-in-scope.md", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(scope, /0\.\d+\.\d+|^## (?!Drop-in scope$)/m);
});
