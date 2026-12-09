import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, globSync, readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";

type Configuration = {
  api: string;
  uploads: string;
  repository: string;
  token: string;
  tag: string;
  prerelease: boolean;
  notes: string;
};
type Asset = { id: number; name: string; size: number; state: string; digest?: string };
type Release = { id: number; tag_name: string; draft: boolean };
type File = { name: string; read: () => Uint8Array };
const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;

/** A dropped connection or a GitHub 5xx: nothing in the draft is wrong, so the pass may run again. */
export class TransientReleaseError extends Error {}

const transient = (error: unknown) =>
  error instanceof TransientReleaseError ||
  // undici reports a connection closed while reading a body as `TypeError: terminated`.
  error instanceof TypeError ||
  (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError"));

/**
 * Repeat the whole idempotent pass after a transient failure. A repeated pass finds the draft by
 * its tag, reuses every verified asset and replaces a half-written one, so no write is duplicated.
 */
export async function uploadDraftAssetsWithRetries(
  configuration: Configuration,
  files: File[],
  fetcher: typeof fetch = fetch,
  pause: (milliseconds: number) => Promise<unknown> = setTimeout,
  passes = 3,
): Promise<number> {
  for (let pass = 1; ; pass++) {
    try {
      return await uploadDraftAssets(configuration, files, fetcher, pause);
    } catch (error) {
      if (pass >= passes || !transient(error)) throw error;
      console.log(
        `Transient GitHub failure, repeating the upload pass ${pass + 1}/${passes}: ${String(error)}`,
      );
      await pause(30_000 * pass);
    }
  }
}

/** Reuse authenticated SHA-256 matches; pace every write, including replacement deletes. */
export async function uploadDraftAssets(
  configuration: Configuration,
  files: File[],
  fetcher: typeof fetch = fetch,
  pause: (milliseconds: number) => Promise<unknown> = setTimeout,
): Promise<number> {
  assert.ok(files.length > 0, "release asset inventory is empty");
  assert.equal(new Set(files.map((file) => file.name)).size, files.length, "duplicate asset names");
  for (const file of files) assert.equal(path.basename(file.name), file.name);
  const root = `${configuration.api}/repos/${configuration.repository}`;
  async function request(method: string, url: string, body?: string | Uint8Array) {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (method !== "GET") await pause(1_500);
      let response: Response;
      try {
        response = await fetcher(url, {
          method,
          headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${configuration.token}`,
            "content-type":
              typeof body === "string" ? "application/json" : "application/octet-stream",
            "x-github-api-version": "2022-11-28",
          },
          body: body as NonNullable<Parameters<typeof fetch>[1]>["body"],
          signal: AbortSignal.timeout(300_000),
        });
      } catch (error) {
        // A write may have landed before the connection dropped: only the whole pass may repeat it.
        if (method !== "GET" || attempt === 3)
          throw new TransientReleaseError(`GitHub ${method} ${url}: ${String(error)}`, {
            cause: error,
          });
        await pause(5_000 * 2 ** attempt);
        continue;
      }
      if (response.status >= 500) {
        if (method !== "GET" || attempt === 3)
          throw new TransientReleaseError(
            `GitHub ${method} ${url} failed: HTTP ${response.status}`,
          );
        await pause(5_000 * 2 ** attempt);
        continue;
      }
      const limited =
        response.status === 429 ||
        (response.status === 403 && /rate limit/iu.test(await response.clone().text()));
      if (!limited || attempt === 3) return response;
      const retry = Number(response.headers.get("retry-after"));
      await pause(Math.max(60_000 * 2 ** attempt, Number.isFinite(retry) ? retry * 1_000 : 0));
    }
    throw new Error("unreachable release request retry");
  }
  async function readJson<T>(response: Response, operation: string): Promise<T> {
    try {
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new TransientReleaseError(`GitHub ${operation}: invalid JSON response`, {
          cause: error,
        });
      throw error;
    }
  }
  async function json<T>(method: string, endpoint: string, body?: object): Promise<T> {
    const response = await request(method, `${root}/${endpoint}`, body && JSON.stringify(body));
    assert.ok(response.ok, `GitHub ${method} ${endpoint} failed: HTTP ${response.status}`);
    return readJson<T>(response, `${method} ${endpoint}`);
  }
  async function pages<T>(endpoint: string, found?: (row: T) => boolean, size = 100): Promise<T[]> {
    const result: T[] = [];
    // Keep the existing 10,000-row inventory bound while limiting release response bodies.
    for (let page = 1; page <= 10_000 / size; page++) {
      const rows = await json<T[]>("GET", `${endpoint}?per_page=${size}&page=${page}`);
      assert.ok(Array.isArray(rows), "GitHub inventory must be an array");
      result.push(...rows);
      if (rows.length < size || (found && rows.some(found))) return result;
    }
    throw new Error("GitHub inventory pagination exceeded its bound");
  }
  // The tag endpoint may return 404 for drafts. Listing also prevents duplicate drafts on retries.
  const tagged = await request(
    "GET",
    `${root}/releases/tags/${encodeURIComponent(configuration.tag)}`,
  );
  let release: Release | undefined;
  if (tagged.status === 404) {
    const matches = (
      await pages<Release>("releases", (row) => row.tag_name === configuration.tag, 10)
    ).filter((row) => row.tag_name === configuration.tag);
    assert.ok(matches.length <= 1, "multiple releases for the selected tag");
    release = matches[0];
  } else {
    assert.ok(tagged.ok, `GitHub release lookup failed: HTTP ${tagged.status}`);
    release = await readJson<Release>(tagged, "GET release tag");
  }
  const metadata = {
    tag_name: configuration.tag,
    body: configuration.notes,
    draft: true,
    prerelease: configuration.prerelease,
    make_latest: "false",
  };
  if (release) {
    assert.equal(release.tag_name, configuration.tag);
    assert.equal(release.draft, true, "published release assets are immutable");
    assert.ok(Number.isSafeInteger(release.id) && release.id > 0, "invalid release ID");
    release = await json<Release>("PATCH", `releases/${release.id}`, metadata);
  } else release = await json<Release>("POST", "releases", metadata);
  assert.equal(release.tag_name, configuration.tag);
  assert.equal(release.draft, true);
  assert.ok(Number.isSafeInteger(release.id) && release.id > 0, "invalid release ID");
  const releaseId = release.id;
  async function assetDigest(asset: Asset): Promise<string> {
    if (/^sha256:[a-f0-9]{64}$/u.test(asset.digest ?? "")) return asset.digest!;
    // Older uploaded assets may lack GitHub's digest. Read the authenticated bytes instead.
    const response = await fetcher(`${root}/releases/assets/${asset.id}`, {
      headers: {
        authorization: `Bearer ${configuration.token}`,
        accept: "application/octet-stream",
      },
      signal: AbortSignal.timeout(300_000),
    }).catch((error: unknown) => {
      throw new TransientReleaseError(`cannot read asset ${asset.name}: ${String(error)}`, {
        cause: error,
      });
    });
    if (response.status >= 500)
      throw new TransientReleaseError(`cannot read asset ${asset.name}: HTTP ${response.status}`);
    assert.ok(response.ok, `cannot verify existing asset ${asset.name}`);
    return digest(new Uint8Array(await response.arrayBuffer()));
  }
  const existing = await pages<Asset>(`releases/${releaseId}/assets`);
  assert.equal(new Set(existing.map((asset) => asset.name)).size, existing.length);
  const expected = new Map<string, { hash: string; size: number }>();
  for (const file of files) {
    const bytes = file.read();
    const hash = digest(bytes);
    expected.set(file.name, { hash, size: bytes.byteLength });
    const previous = existing.find((asset) => asset.name === file.name);
    if (
      previous?.state === "uploaded" &&
      previous.size === bytes.byteLength &&
      (await assetDigest(previous)) === hash
    ) {
      console.log(`Reusing verified asset ${file.name}`);
      continue;
    }
    if (previous) {
      const deleted = await request("DELETE", `${root}/releases/assets/${previous.id}`);
      assert.ok(deleted.ok, `cannot replace asset ${file.name}: HTTP ${deleted.status}`);
    }
    const uploaded = await request(
      "POST",
      `${configuration.uploads}/repos/${configuration.repository}/releases/${releaseId}/assets?name=${encodeURIComponent(file.name)}`,
      bytes,
    );
    assert.ok(uploaded.ok, `cannot upload asset ${file.name}: HTTP ${uploaded.status}`);
  }
  const final = await pages<Asset>(`releases/${releaseId}/assets`);
  assert.equal(
    final.length,
    expected.size,
    "draft asset inventory differs from the prepared files",
  );
  assert.equal(new Set(final.map((asset) => asset.name)).size, final.length);
  for (const asset of final) {
    const file = expected.get(asset.name);
    assert.ok(file, `unexpected draft asset ${asset.name}`);
    assert.equal(asset.state, "uploaded", `incomplete asset ${asset.name}`);
    assert.equal(asset.size, file.size, `wrong asset size: ${asset.name}`);
    assert.equal(await assetDigest(asset), file.hash, `wrong asset bytes: ${asset.name}`);
  }
  return releaseId;
}

async function main() {
  const {
    GITHUB_REPOSITORY,
    RELEASE_TAG,
    GH_TOKEN,
    RELEASE_NOTES_PATH,
    RELEASE_PRERELEASE,
    RELEASE_ASSET_FILES,
    GITHUB_OUTPUT,
  } = process.env;
  assert.ok(
    GITHUB_REPOSITORY &&
      RELEASE_TAG &&
      GH_TOKEN &&
      RELEASE_NOTES_PATH &&
      RELEASE_ASSET_FILES &&
      GITHUB_OUTPUT,
    "release upload configuration is required",
  );
  assert.ok(RELEASE_PRERELEASE === "true" || RELEASE_PRERELEASE === "false");
  const paths = [...new Set(globSync(RELEASE_ASSET_FILES.trim().split(/\r?\n/u)))].sort();
  const id = await uploadDraftAssetsWithRetries(
    {
      api: process.env.GITHUB_API_URL ?? "https://api.github.com",
      uploads: "https://uploads.github.com",
      repository: GITHUB_REPOSITORY,
      token: GH_TOKEN,
      tag: RELEASE_TAG,
      prerelease: RELEASE_PRERELEASE === "true",
      notes: readFileSync(RELEASE_NOTES_PATH, "utf8"),
    },
    paths.map((file) => ({ name: path.basename(file), read: () => readFileSync(file) })),
  );
  appendFileSync(GITHUB_OUTPUT, `id=${id}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]))
  await main();
