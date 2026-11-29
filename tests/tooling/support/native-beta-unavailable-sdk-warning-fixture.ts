import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { inflightArgs, inflightFixture } from "./native-beta-inflight-warning-fixture.ts";
import { at, type Packet } from "./native-beta-root-warning-fixture.ts";
import { nativeFrames } from "./native-beta-dto/native-frames.ts";

const directory = new URL(
  "../../_fixtures/differential/typechecker/native-beta-diagnostic-dto-10731/stable-registered-unavailable-sdk-46202777829/",
  import.meta.url,
);

/** Whole original RPC streams; constructed actor timing only, never actual trace replay. */
export function unavailableSdkArgs() {
  const identity = JSON.parse(fs.readFileSync(new URL("identity.json", directory), "utf8"));
  assert.equal(identity.qualified, false);
  assert.equal(identity.artifact.id, 15288313237);
  assert.equal(
    identity.artifact.sha256,
    "85eebe63af61bc5e27b6fc7f8462d7d946266c5fb7a9beb8815fffaede9cabb4",
  );
  const streams = identity.files.map((file: { path: string; bytes: number; sha256: string }) => {
    const bytes = fs.readFileSync(new URL(file.path, directory));
    assert.equal(bytes.length, file.bytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), file.sha256);
    return nativeFrames(bytes) as Packet[];
  });
  assert.deepEqual(
    streams.map((rows: Packet[]) => rows.length),
    [7, 27, 2, 2],
  );
  const fixture = inflightFixture();
  fixture.context = identity.context;
  fixture.client = streams[0]!.map((packet: Packet, index: number) => ({
    at: at([1, 2, 15, 16, 17, 29, 32][index]!),
    packet,
  }));
  fixture.server = streams[1]!.map((packet: Packet, index: number) => ({
    at: at(index < 23 ? index + 10 : index + 22),
    packet,
  }));
  fixture.stderr = [];
  fixture.api = {
    client: streams[2]!,
    server: streams[3]!,
    precedingNonProtocolBytes: identity.apiPrecedingNonProtocolBytes,
  };
  fixture.eof[0]!.at = at(40);
  fixture.eof[0]!.line = 101;
  fixture.eof[0]!.completion = {
    returnedAt: at(45),
    returnedBy: { at: at(45), line: 101, basis: "explicit-resume" },
  };
  fixture.owner.unknownWrites[0]!.at = at(50);
  fixture.owner.unknownWrites[0]!.line = 303;
  fixture.owner.unknownWrites[0]!.startedLine = 303;
  fixture.owner.exitGroups[0]!.at = at(60);
  for (const exit of fixture.owner.threadExits) exit.at = at(70);
  return inflightArgs(fixture);
}
