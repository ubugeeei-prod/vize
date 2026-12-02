/** External parent-reviewed source identities; this file grants no Cargo authorization. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { env, object, parseJson, roles, sha, sourceSha, string } from "./protocol.ts";
import type { Role } from "./protocol.ts";
export interface SourceBindings {
  sources: Record<Role, string>;
  sdkProviders: Record<Role, unknown>;
  sha256: string;
  authority: string;
  raw: unknown;
}
export function parseSourceBindings(bytes: Buffer, expectedSha256: string): SourceBindings {
  assert.equal(sha(bytes), expectedSha256);
  const raw = object(parseJson(bytes.toString("utf8")));
  assert.equal(raw.schema, "vize.reviewedLegalSdkSources.v1");
  assert.equal(raw.reviewed, true);
  assert.equal(raw.status, "root-reviewed-source-pair");
  const source = object(raw.sources),
    providers = object(raw.sdkProviders);
  const sources = { base: sourceSha(string(source.base)), head: sourceSha(string(source.head)) };
  assert.notEqual(sources.base, sources.head);
  for (const role of roles) {
    const provider = object(providers[role]);
    assert.equal(provider.source, sources[role]);
    assert.equal(provider.declarationCount, 18);
  }
  assert.ok(string(raw.legalRepinAuthority).length);
  return {
    sources,
    sdkProviders: { base: providers.base, head: providers.head },
    sha256: expectedSha256,
    authority: string(raw.legalRepinAuthority),
    raw,
  };
}
export function readSourceBindings(): SourceBindings {
  return parseSourceBindings(
    fs.readFileSync(env("SOURCE_BINDINGS")),
    env("SOURCE_BINDINGS_SHA256"),
  );
}
