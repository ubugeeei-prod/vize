import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { materialize, sha256 } from "./lsp-cases.ts";
import { array, object, parse, type Json, type ObjectValue } from "./lsp-session.ts";
export interface FrozenRequest {
  params: ObjectValue;
  baseExpected: Json;
  headExpected: Json;
}
export interface Revision {
  id: string;
  version: number;
  source: string;
  sourceSha256: string;
  targetDiagnostics: Json[];
  requests: FrozenRequest[];
}
export const revisionPacketSha256 =
  "765f57a536fe4311d1f3540b61400aa01501801896ce2c60b3017b361722a78c";
export function loadRevisions(
  repo: string,
  packetKind: "current" | "historical" = "current",
): Map<string, Revision[]> {
  const bytes = readFileSync(
    join(
      repo,
      packetKind === "historical"
        ? ".qualification/oracles/lsp-revisions.json"
        : ".qualification/oracles/lsp-revisions-current-609.json",
    ),
  );
  assert.equal(
    sha256(bytes),
    packetKind === "historical"
      ? "7040388ec2588e08003949d9c95ce3ed011783f6f8da5e7e9e361f5b75da1314"
      : revisionPacketSha256,
  );
  const packet = object(parse(bytes.toString("utf8")));
  for (const value of array(packet.jsxDiagnosticSourcePins)) {
    const pin = object(value);
    assert.equal(typeof pin.path, "string");
    assert.equal(sha256(readFileSync(join(repo, pin.path as string))), pin.sha256);
  }
  const rows = array(packet.scenarios);
  assert.equal(rows.length, 8);
  const scenarios = new Map<string, Revision[]>();
  for (const row of rows) {
    const scenario = object(row);
    assert.equal(typeof scenario.id, "string");
    const revisions = array(scenario.revisions).map((value) => {
      const revision = object(value);
      assert.equal(typeof revision.id, "string");
      assert.equal(typeof revision.version, "number");
      assert.equal(typeof revision.source, "string");
      assert.equal(sha256(revision.source as string), revision.sourceSha256);
      const requests = array(revision.requests).map((value) => {
        const request = object(value);
        array(request.baseExpected);
        array(request.headExpected);
        return {
          params: object(request.params),
          baseExpected: request.baseExpected,
          headExpected: request.headExpected,
        };
      });
      return {
        id: revision.id as string,
        version: revision.version as number,
        source: revision.source as string,
        sourceSha256: revision.sourceSha256 as string,
        targetDiagnostics: array(revision.targetDiagnostics),
        requests,
      };
    });
    assert.deepEqual(
      revisions.map((row) => row.version),
      [7, 8, 1],
    );
    assert.equal(new Set(revisions.map((row) => row.sourceSha256)).size, 3);
    assert.ok(!scenarios.has(scenario.id as string));
    scenarios.set(scenario.id as string, revisions);
  }
  return scenarios;
}
export function revisionExpected(
  request: FrozenRequest,
  side: "base" | "head",
  workspaceUri: string,
): Json {
  return materialize(side === "base" ? request.baseExpected : request.headExpected, workspaceUri);
}
