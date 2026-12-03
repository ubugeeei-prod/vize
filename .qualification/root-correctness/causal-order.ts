import assert from "node:assert/strict";
import { evidence, type Evidence, type Event } from "./causal-journal.ts";
import { decode, wireInventory, type Message } from "./packets.ts";
import { PHASES } from "./layouts.ts";
import { sha } from "./common.ts";

export type Plan = { documents: string[]; target: string };
type Server = Extract<Event, { type: "server" }>;
type Call = Extract<Event, { type: "call" }>;
const notification = (p: Message) => typeof p.method === "string" && !Object.hasOwn(p, "id");
const response = (p: Message) => p.method === undefined && Object.hasOwn(p, "id");

export function causalBounds(
  value: Evidence,
  clientBytes: Buffer,
  serverBytes: Buffer,
  plan: Plan,
) {
  evidence(value);
  const client = decode(clientBytes),
    server = decode(serverBytes);
  wireInventory(client, server);
  const received = value.events.filter((e): e is Server => e.type === "server");
  assert.deepEqual(
    received.map((e) => e.packet),
    server,
  );
  let offset = 0;
  for (const [ordinal, e] of received.entries()) {
    assert.equal(e.ordinal, ordinal);
    assert.equal(e.start, offset);
    assert.ok(e.end > e.start);
    assert.deepEqual(decode(serverBytes.subarray(e.start, e.end)), [e.packet]);
    offset = e.end;
    assert.equal(sha(serverBytes.subarray(e.start, e.end)), e.hash);
  }
  assert.equal(offset, serverBytes.length);
  const calls = value.events.filter((e): e is Call => e.type === "call");
  assert.equal(client[0]?.method, "initialize");
  assert.equal(client[1]?.method, "initialized");
  assert.equal(client.at(-2)?.method, "shutdown");
  assert.equal(client.at(-1)?.method, "exit");
  assert.equal(calls.length, client.length - 4);
  const bound = new Map<Call, Message>();
  for (const [index, call] of calls.entries()) {
    const packet = client[index + 2];
    assert.ok(packet);
    const expected: Message = { jsonrpc: "2.0", method: call.method, params: call.params };
    if (call.request) {
      assert.ok(typeof packet.id === "string" || typeof packet.id === "number");
      expected.id = packet.id;
    }
    assert.deepEqual(
      packet,
      expected,
      "entire authored call binds to one exact original client frame",
    );
    bound.set(call, packet);
    if (call.request) {
      const reply = received.find((e) => response(e.packet) && e.packet.id === packet.id);
      assert.ok(reply && reply.seq > call.seq, "response must follow authored request enqueue");
    }
  }
  const begins = value.events.filter((e) => e.type === "begin");
  const expected = [
    ...plan.documents.map((uri, index) => ({ phase: `open-${index}`, uri, version: 1 })),
    ...PHASES.map((phase, index) => ({ phase, uri: plan.target, version: index + 2 })),
  ];
  assert.equal(new Set(plan.documents).size, plan.documents.length);
  assert.ok(plan.documents.includes(plan.target));
  assert.deepEqual(
    begins.map((e) => ({ phase: e.phase, uri: e.uri, version: e.version })),
    expected,
  );
  const publications = received.filter((e) => notification(e.packet));
  const allowed = new Map<number, number>();
  const owned = new Set<number>();
  let previousEnd = -1;
  for (const begin of begins) {
    assert.ok(begin.seq > previousEnd);
    const ends = value.events.filter((e) => e.type === "end" && e.phase === begin.phase);
    const selections = value.events.filter((e) => e.type === "selected" && e.phase === begin.phase);
    assert.equal(ends.length, 1);
    assert.equal(selections.length, 1);
    const end = ends[0],
      selection = selections[0];
    assert.ok(end && selection);
    assert.equal(end.type, "end");
    assert.ok(selection.type === "selected");
    assert.ok(end.seq > begin.seq && selection.seq > begin.seq && selection.seq < end.seq);
    previousEnd = end.seq;
    assert.equal(begin.cursor, publications.filter((e) => e.seq < begin.seq).length);
    const phaseCalls = calls.filter((e) => e.phase === begin.phase);
    const opening = begin.version === 1;
    const roles = opening
      ? ["open", "action"]
      : [
          "before",
          ...(begin.phase === "initial" ? [] : ["watch"]),
          "change",
          "following",
          "action",
          ...plan.documents.filter((uri) => uri !== plan.target).map(() => "sibling"),
        ];
    assert.deepEqual(
      phaseCalls.map((e) => e.role),
      roles,
    );
    const one = (role: string): Call => {
      const found = phaseCalls.filter((e) => e.role === role);
      assert.equal(found.length, 1);
      const item = found[0];
      assert.ok(item);
      return item;
    };
    const change = one(opening ? "open" : "change");
    assert.equal(change.request, false);
    assert.equal(change.method, opening ? "textDocument/didOpen" : "textDocument/didChange");
    const changePacket = bound.get(change);
    assert.ok(changePacket);
    const params = changePacket.params;
    assert.ok(params && !Array.isArray(params) && typeof params === "object");
    const document = params.textDocument;
    assert.ok(document && !Array.isArray(document) && typeof document === "object");
    assert.equal(document.uri, begin.uri);
    assert.equal(document.version, begin.version);
    assert.ok(change.seq > begin.seq);
    const action = one("action");
    assert.equal(action.method, "textDocument/codeAction");
    assert.equal(action.request, true);
    const targetUri = (call: Call): void => {
      const params = call.params;
      assert.ok(params && !Array.isArray(params) && typeof params === "object");
      const doc = params.textDocument;
      assert.ok(doc && !Array.isArray(doc) && typeof doc === "object");
      assert.equal(doc.uri, begin.uri);
    };
    targetUri(action);
    const selected = publications[selection.notificationOrdinal];
    assert.ok(selected);
    assert.ok(selection.notificationOrdinal >= begin.cursor);
    assert.ok(
      selected.seq > change.seq && selected.seq < action.seq && selected.seq < selection.seq,
    );
    assert.ok(action.seq > selection.seq && action.seq < end.seq);
    const selectedParams = selected.packet.params;
    assert.ok(
      selectedParams && !Array.isArray(selectedParams) && typeof selectedParams === "object",
    );
    assert.equal(selected.packet.method, "textDocument/publishDiagnostics");
    assert.equal(selectedParams.uri, begin.uri);
    assert.equal(selectedParams.version, begin.version);
    let following: Server | undefined;
    if (!opening) {
      const before = one("before"),
        after = one("following");
      assert.equal(before.method, "textDocument/documentSymbol");
      assert.equal(after.method, before.method);
      assert.equal(before.request, true);
      assert.equal(after.request, true);
      targetUri(before);
      targetUri(after);
      const beforeId = bound.get(before)?.id,
        followingId = bound.get(after)?.id;
      const priorReply = received.find((e) => response(e.packet) && e.packet.id === beforeId);
      following = received.find((e) => response(e.packet) && e.packet.id === followingId);
      assert.ok(priorReply && priorReply.seq < begin.seq);
      assert.ok(
        after.seq > change.seq &&
          following &&
          following.seq < selection.seq &&
          following.seq < action.seq,
      );
    }
    for (const [n, publication] of publications.entries()) {
      const p = publication.packet.params;
      if (
        publication.packet.method !== "textDocument/publishDiagnostics" ||
        !p ||
        Array.isArray(p) ||
        typeof p !== "object" ||
        p.uri !== begin.uri ||
        p.version !== begin.version
      )
        continue;
      // Version 1 is shared by unchanged multi-root siblings: only its authored
      // open selection is claimed. New target versions have a closed phase.
      if (opening && n !== selection.notificationOrdinal) continue;
      assert.ok(
        publication.seq > change.seq && publication.seq < end.seq,
        "publication is inside its exact authored version phase",
      );
      owned.add(publication.ordinal);
      if (following && n >= begin.cursor && publication.seq < action.seq)
        allowed.set(publication.ordinal, following.ordinal);
    }
    for (const call of phaseCalls) {
      if (call.role !== "before") assert.ok(call.seq > begin.seq && call.seq < end.seq);
      if (call.request && call.role !== "before") {
        const id = bound.get(call)?.id;
        assert.ok(
          received.some((e) => response(e.packet) && e.packet.id === id && e.seq < end.seq),
        );
      }
    }
  }
  assert.equal(value.events.filter((e) => e.type === "selected").length, expected.length);
  assert.equal(value.events.filter((e) => e.type === "end").length, expected.length);
  for (const call of calls) assert.ok(expected.some((e) => e.phase === call.phase));
  for (const publication of received)
    if (publication.packet.method === "textDocument/publishDiagnostics") {
      const p = publication.packet.params;
      assert.ok(p && !Array.isArray(p) && typeof p === "object");
      assert.ok(
        typeof p.uri === "string" && plan.documents.includes(p.uri),
        "foreign publication URI",
      );
      assert.ok(
        p.version === 1 || owned.has(publication.ordinal),
        "stale, future or unowned publication version",
      );
    }
  return { server, allowed };
}

export function compareCausal(
  actual: { client: Buffer; serverBytes: Buffer; causal: Evidence },
  original: { client: Buffer; serverBytes: Buffer; causal: Evidence },
  plan: Plan,
): void {
  assert.deepEqual(actual.client, original.client, "every original client byte");
  const a = causalBounds(actual.causal, actual.client, actual.serverBytes, plan);
  const b = causalBounds(original.causal, original.client, original.serverBytes, plan);
  compareOrderedServer(a.server, b.server, a.allowed, b.allowed);
}

// This pure server-word check is also exercised by the preserved historical
// A/A diagnostic fixture. Only causalBounds can supply runtime phase authority.
export function compareOrderedServer(
  actual: Message[],
  original: Message[],
  allowedA: ReadonlyMap<number, number>,
  allowedB: ReadonlyMap<number, number>,
): void {
  const a = { server: actual, allowed: allowedA },
    b = { server: original, allowed: allowedB };
  const channels = (packets: Message[]) => [
    packets.filter(response),
    packets.filter(notification),
    packets.filter((p) => !response(p) && !notification(p)),
  ];
  assert.deepEqual(
    channels(a.server),
    channels(b.server),
    "whole ordered response, notification and server-request streams",
  );
  const label = (packets: Message[]) => {
    const counts = [0, 0, 0];
    return packets.map((p) => {
      const k = response(p) ? 0 : notification(p) ? 1 : 2;
      const count = counts[k];
      assert.ok(count !== undefined);
      counts[k] = count + 1;
      return `${k}:${count}`;
    });
  };
  const labelsA = label(a.server),
    labelsB = label(b.server);
  const positionsA = new Map(labelsA.map((label, index) => [label, index]));
  for (let i = 0; i < labelsB.length; i++)
    for (let j = i + 1; j < labelsB.length; j++) {
      const left = labelsB[i],
        right = labelsB[j];
      assert.ok(left && right);
      const x = positionsA.get(left),
        y = positionsA.get(right);
      assert.ok(x !== undefined && y !== undefined);
      if (x < y) continue;
      assert.ok(
        (b.allowed.get(i) === j && a.allowed.get(x) === y) ||
          (b.allowed.get(j) === i && a.allowed.get(y) === x),
        "only same-phase following-symbol response/publication interleaving may invert",
      );
    }
}
