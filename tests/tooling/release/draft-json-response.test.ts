import assert from "node:assert/strict";
import { test } from "node:test";
import {
  uploadDraftAssets,
  uploadDraftAssetsWithRetries,
} from "../../../.github/scripts/workflows/release/upload-assets.ts";
import { release, uploadConfiguration, assetFile, assetApi } from "./draft-assets-support.ts";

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
