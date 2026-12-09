import assert from "node:assert/strict";
import { createHash } from "node:crypto";
export const configuration = {
  repository: "owner/repository",
  tag: "v1.2.3",
  token: "test-token",
  api: "https://api.github.test",
};
export const release = { id: 42, tag_name: configuration.tag, draft: true };
const sha256 = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
export const uploadConfiguration = {
  ...configuration,
  uploads: "https://uploads.github.test",
  prerelease: false,
  notes: "Prepared release notes",
};
export const assetFile = (name: string, text = "same") => ({ name, read: () => Buffer.from(text) });

export function assetApi(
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
