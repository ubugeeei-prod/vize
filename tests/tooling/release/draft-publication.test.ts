import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parse } from "yaml";
import {
  isPublished,
  publishDraft,
} from "../../../.github/scripts/workflows/release/publication.ts";
import { readAutomationPrograms } from "../support/automation-source.ts";
import {
  uploadDraftAssets,
  uploadDraftAssetsWithRetries,
} from "../../../.github/scripts/workflows/release/upload-assets.ts";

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
  const inspect = steps.findIndex((step: { id?: string }) => step.id === "release-state");
  const upload = steps.findIndex((step: { id?: string }) => step.id === "draft-release");
  const publish = steps.findIndex(
    (step: { name?: string }) => step.name === "Publish completed draft release",
  );
  assert.ok(inspect >= 0 && upload > inspect && publish > upload);
  assert.match(steps[upload].run, /\$VIZE_CI_FILES\/upload-assets\.ts/u);
  assert.equal(steps[upload].env.RELEASE_PRERELEASE, "${{ needs.version.outputs.prerelease }}");
  assert.equal(steps[upload].env.RELEASE_NOTES_PATH, "${{ runner.temp }}/release-notes.md");
  assert.match(steps[upload].env.RELEASE_ASSET_FILES, /cli-artifacts\/\*\.tar\.gz/u);
  assert.equal(steps[publish].env.RELEASE_ID, "${{ steps.draft-release.outputs.id }}");
  assert.equal(steps[publish].env.RELEASE_MAKE_LATEST, "${{ needs.version.outputs.make_latest }}");
  for (const step of [steps[upload], steps[publish]]) {
    assert.equal(step.if, "steps.release-state.outputs.published != 'true'");
  }
  // The staged driver survives a checkout of a historical npm-resume tag.
  assert.match(steps[inspect].run, /\$VIZE_CI_FILES\/publication\.ts.*inspect/u);
  assert.match(steps[publish].run, /\$VIZE_CI_FILES\/publication\.ts.*publish/u);
});

const sha256 = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const uploadConfiguration = {
  ...configuration,
  uploads: "https://uploads.github.test",
  prerelease: false,
  notes: "Prepared release notes",
};
const assetFile = (name: string, text = "same") => ({ name, read: () => Buffer.from(text) });

function assetApi(
  options: {
    published?: boolean;
    prerelease?: boolean;
    create?: boolean;
    stale?: boolean;
    noDigest?: boolean;
    fullReleasePage?: boolean;
    limited?: boolean;
    missingFinal?: boolean;
    count?: number;
  } = {},
) {
  const bytes = Buffer.from(options.stale ? "past" : "same");
  let assets = Array.from({ length: options.count ?? 1 }, (_, i) => ({
    id: i + 1,
    name: `file-${i}.tgz`,
    size: bytes.length,
    state: "uploaded",
    digest: options.noDigest ? undefined : sha256(bytes),
  }));
  const calls: Array<{ method: string; path: string; body: unknown }> = [];
  const waits: number[] = [];
  let limited = options.limited;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({ method, path: url.pathname + url.search, body });
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-token");
    const response = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), { status });
    if (method === "GET" && url.pathname.includes("/releases/tags/"))
      return options.published ? response({ ...release, draft: false }) : response({}, 404);
    if (method === "GET" && url.pathname.endsWith("/releases"))
      return response(
        options.create
          ? []
          : options.fullReleasePage
            ? [
                release,
                ...Array.from({ length: 99 }, (_, i) => ({
                  ...release,
                  id: i + 100,
                  tag_name: `v0.0.${i}`,
                })),
              ]
            : [release],
      );
    if (method === "PATCH" || (method === "POST" && url.pathname.endsWith("/releases"))) {
      assert.deepEqual(body, {
        tag_name: configuration.tag,
        body: uploadConfiguration.notes,
        draft: true,
        prerelease: options.prerelease ?? false,
        make_latest: "false",
      });
      return response(release);
    }
    if (method === "GET" && url.pathname.endsWith("/42/assets")) {
      const page = Number(url.searchParams.get("page"));
      return response(assets.slice((page - 1) * 100, page * 100));
    }
    if (method === "GET" && /\/releases\/assets\/\d+$/u.test(url.pathname))
      return new Response(bytes);
    if (method === "DELETE") {
      if (limited) {
        limited = false;
        return new Response("secondary rate limit", {
          status: 403,
          headers: { "retry-after": "2" },
        });
      }
      const id = Number(url.pathname.split("/").at(-1));
      assets = assets.filter((asset) => asset.id !== id);
      return new Response(null, { status: 204 });
    }
    assert.equal(method, "POST");
    assert.equal(url.origin, uploadConfiguration.uploads);
    assert.ok(body instanceof Uint8Array);
    const asset = {
      id: 999,
      name: url.searchParams.get("name")!,
      size: body.byteLength,
      state: "uploaded",
      digest: sha256(body),
    };
    if (!options.missingFinal) assets.push(asset);
    return response(asset, 201);
  };
  return {
    fetcher,
    calls,
    waits,
    pause: async (ms: number) => {
      waits.push(ms);
    },
  };
}

test("draft retries reuse all 101 verified assets across pagination without replacement writes", async () => {
  const api = assetApi({ count: 101, fullReleasePage: true });
  const files = Array.from({ length: 101 }, (_, i) => assetFile(`file-${i}.tgz`));
  assert.equal(await uploadDraftAssets(uploadConfiguration, files, api.fetcher, api.pause), 42);
  assert.deepEqual(
    api.calls.filter((call) => call.method !== "GET").map((call) => call.method),
    ["PATCH"],
  );
  assert.ok(api.calls.some((call) => call.path.endsWith("assets?per_page=100&page=2")));
  assert.equal(api.calls.filter((call) => /\/releases\?per_page=/u.test(call.path)).length, 1);
  assert.deepEqual(api.waits, [1500]);
});

test("equal names and sizes cannot hide changed bytes; deletes and uploads are paced and rate limits back off", async () => {
  const api = assetApi({ stale: true, limited: true });
  await uploadDraftAssets(uploadConfiguration, [assetFile("file-0.tgz")], api.fetcher, api.pause);
  assert.deepEqual(
    api.calls.filter((call) => call.method !== "GET").map((call) => call.method),
    ["PATCH", "DELETE", "DELETE", "POST"],
  );
  assert.deepEqual(api.waits, [1500, 1500, 60000, 1500, 1500]);
});

test("older assets without GitHub digests require authenticated byte equality before reuse", async () => {
  const api = assetApi({ noDigest: true });
  await uploadDraftAssets(uploadConfiguration, [assetFile("file-0.tgz")], api.fetcher, api.pause);
  assert.equal(api.calls.filter((call) => call.path.endsWith("/releases/assets/1")).length, 2);
  assert.equal(
    api.calls.filter((call) => call.method === "POST" || call.method === "DELETE").length,
    0,
  );
});

test("a new draft is created with prepared notes and a complete verified inventory", async () => {
  const api = assetApi({ create: true, count: 0 });
  assert.equal(
    await uploadDraftAssets(uploadConfiguration, [assetFile("file-0.tgz")], api.fetcher, api.pause),
    42,
  );
  assert.deepEqual(
    api.calls.filter((call) => call.method !== "GET").map((call) => call.method),
    ["POST", "POST"],
  );
});

test("published releases, duplicate names and incomplete final uploads cannot become publishable", async () => {
  const published = assetApi({ published: true });
  await assert.rejects(
    uploadDraftAssets(
      uploadConfiguration,
      [assetFile("file-0.tgz")],
      published.fetcher,
      published.pause,
    ),
    /immutable/u,
  );
  assert.ok(published.calls.every((call) => call.method === "GET"));
  const unused = assetApi();
  await assert.rejects(
    uploadDraftAssets(
      uploadConfiguration,
      [assetFile("a"), assetFile("a")],
      unused.fetcher,
      unused.pause,
    ),
    /duplicate/u,
  );
  assert.deepEqual(unused.calls, []);
  const missing = assetApi({ count: 0, missingFinal: true });
  await assert.rejects(
    uploadDraftAssets(
      uploadConfiguration,
      [assetFile("file-0.tgz")],
      missing.fetcher,
      missing.pause,
    ),
    /inventory/u,
  );
});

test("reads retry a GitHub 5xx in place; a dropped write repeats the whole idempotent pass", async () => {
  const flaky = assetApi();
  let failedList = false;
  const listing: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!failedList && /\/releases\?per_page=/u.test(url)) {
      failedList = true;
      return new Response("bad gateway", { status: 502 });
    }
    return flaky.fetcher(input, init);
  };
  assert.equal(
    await uploadDraftAssets(uploadConfiguration, [assetFile("file-0.tgz")], listing, flaky.pause),
    42,
  );
  assert.deepEqual(flaky.waits, [5000, 1500]);

  // The upload lands, then the connection drops before the response: the next pass reuses it.
  const dropped = assetApi({ count: 0 });
  let closed = false;
  const closing: typeof fetch = async (input, init) => {
    const response = await dropped.fetcher(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!closed && init?.method === "POST" && url.startsWith(uploadConfiguration.uploads)) {
      closed = true;
      throw new TypeError("terminated");
    }
    return response;
  };
  assert.equal(
    await uploadDraftAssetsWithRetries(
      uploadConfiguration,
      [assetFile("file-0.tgz")],
      closing,
      dropped.pause,
    ),
    42,
  );
  assert.equal(dropped.calls.filter((call) => call.method === "POST").length, 1);
  assert.ok(dropped.waits.includes(30000));

  // Wrong release state is not transient: one pass, no repetition.
  const published = assetApi({ published: true });
  await assert.rejects(
    uploadDraftAssetsWithRetries(
      uploadConfiguration,
      [assetFile("file-0.tgz")],
      published.fetcher,
      published.pause,
    ),
    /immutable/u,
  );
  assert.equal(published.calls.filter((call) => call.path.includes("/releases/tags/")).length, 1);
});

test("prerelease drafts keep the channel and do not become the latest stable release", async () => {
  const api = assetApi({ create: true, count: 0, prerelease: true });
  await uploadDraftAssets(
    { ...uploadConfiguration, prerelease: true },
    [assetFile("file-0.tgz")],
    api.fetcher,
    api.pause,
  );
});

type Job = {
  env?: Record<string, string>;
  steps?: Array<{
    name?: string;
    uses?: string;
    run?: string;
    env?: Record<string, string>;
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
  assert.match(steps[create]?.run ?? "", /\$VIZE_CI_FILES\/upload-assets\.ts/u);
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

await test("release inventory uses bounded pages and follows the draft onto page two", async () => {
  const api = assetApi();
  const pages: string[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    if (url.pathname.endsWith("/releases") && (init?.method ?? "GET") === "GET") {
      pages.push(url.search);
      assert.equal(url.searchParams.get("per_page"), "10");
      const body =
        url.searchParams.get("page") === "1"
          ? Array.from({ length: 10 }, (_, index) => ({
              ...release,
              id: index + 100,
              tag_name: `v0.0.${index}`,
            }))
          : [release];
      return Response.json(body);
    }
    return api.fetcher(input, init);
  };
  assert.equal(
    await uploadDraftAssets(uploadConfiguration, [assetFile("file-0.tgz")], fetcher, api.pause),
    42,
  );
  assert.deepEqual(pages, ["?per_page=10&page=1", "?per_page=10&page=2"]);
  assert.equal(api.calls.filter((call) => call.method === "POST").length, 0);
});

await test("empty and truncated successful JSON responses repeat the idempotent pass", async () => {
  for (const body of ["", '{"id":']) {
    const api = assetApi();
    let damaged = false;
    const fetcher: typeof fetch = async (input, init) => {
      const response = await api.fetcher(input, init);
      if (!damaged && init?.method === "PATCH") {
        damaged = true;
        return new Response(body, { status: 200 });
      }
      return response;
    };
    assert.equal(
      await uploadDraftAssetsWithRetries(
        uploadConfiguration,
        [assetFile("file-0.tgz")],
        fetcher,
        api.pause,
      ),
      42,
    );
    assert.equal(api.calls.filter((call) => call.method === "PATCH").length, 2);
    assert.equal(api.calls.filter((call) => call.method === "POST").length, 0);
    assert.equal(api.calls.filter((call) => call.method === "DELETE").length, 0);
    assert.deepEqual(api.waits, [1500, 30000, 1500]);
  }
});

await test("persistently truncated tag metadata exhausts the bounded passes without writes", async () => {
  let requests = 0;
  const waits: number[] = [];
  const fetcher: typeof fetch = async (_input, init) => {
    assert.equal(init?.method, "GET");
    requests++;
    return new Response('{"id":', { status: 200 });
  };
  await assert.rejects(
    uploadDraftAssetsWithRetries(
      uploadConfiguration,
      [assetFile("file-0.tgz")],
      fetcher,
      async (milliseconds) => {
        waits.push(milliseconds);
      },
    ),
    /invalid JSON response/u,
  );
  assert.equal(requests, 3);
  assert.deepEqual(waits, [30000, 60000]);
});
