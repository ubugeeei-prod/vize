import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { decodeFrames } from "../../../../tests/differential/lsp-wire.ts";

export const HEAD = "b02207e1a35b3d81bcbd13cf12c75ff4ed13bbbe";
export const BASE = "e7a346ca8fe17740433b844d9bf6f2d7758ac6f0";
export const ROUNDS = 7;
export const WARMUP = 32;
export const SAMPLES = 512;
export const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const range = (line: number, character: number) => ({
  start: { line, character },
  end: { line, character: character + 6 },
});
export function inputs(root: string) {
  const directory = path.join(
    root,
    "tests/_fixtures/differential/lsp/pending-virtual-source-14369",
  );
  const art = fs.readFileSync(path.join(directory, "Warm.art.vue.txt"));
  assert.equal(sha256(art), "9ba194ddf4d076b3f9a0acc9474e8b067e7f15a0eda610d61bbac7e3634daf74");
  const sfc = Buffer.from(
    `<script setup lang="ts">\nconst shared = 'outer'\nconst rows = [shared]\n</script>\n<template>\n  <p>🧭{{ shared }}</p>\n  <footer>{{ shared }}</footer>\n</template>\n`,
  );
  const cases = [
    {
      name: "art",
      source: art,
      extension: "art.vue",
      languageId: "art-vue",
      ranges: [range(1, 6), range(2, 14), range(7, 8), range(10, 14), range(12, 33)],
    },
    {
      name: "sfc",
      source: sfc,
      extension: "vue",
      languageId: "vue",
      ranges: [range(1, 6), range(2, 14), range(5, 10), range(6, 13)],
    },
  ];
  for (const input of cases) {
    const lines = input.source.toString("utf8").split("\n");
    for (const value of input.ranges)
      assert.equal(
        lines[value.start.line]!.slice(value.start.character, value.end.character),
        "shared",
      );
  }
  return cases;
}
export type Input = ReturnType<typeof inputs>[number];
export function plans(input: Input) {
  return ["Warm", "Foreign"].flatMap((owner) =>
    [true, false].flatMap((includeDeclaration) =>
      [input.ranges[0]!, input.ranges[2]!].map(({ end: position }) => ({
        owner,
        position,
        includeDeclaration,
      })),
    ),
  );
}
export function expected(input: Input, plan: ReturnType<typeof plans>[number], workspace: string) {
  return input.ranges.slice(plan.includeDeclaration ? 0 : 1).map((value) => ({
    uri: `${workspace}/${plan.owner}.${input.extension}`,
    range: value,
  }));
}
export function verifyWire(client: Buffer, server: Buffer, input: Input, workspace: string): void {
  const sent = decodeFrames(client).messages;
  const received = decodeFrames(server).messages;
  const replies = received.filter((message) => message.method === undefined);
  const count = WARMUP + SAMPLES;
  const ids = Array.from({ length: count + 2 }, (_, index) => index + 1);
  assert.deepEqual(
    sent.filter(({ id }) => id !== undefined).map(({ id }) => id),
    ids,
  );
  assert.deepEqual(
    replies.map(({ id }) => id),
    ids,
  );
  assert.equal(
    received.filter(({ method, id }) => method !== undefined && id !== undefined).length,
    0,
    "no unplanned server RPCs",
  );
  assert.deepEqual(
    sent.filter(({ method, id }) => id === undefined).map(({ method }) => method),
    ["initialized", "textDocument/didOpen", "textDocument/didOpen", "exit"],
  );
  assert.deepEqual(sent[0]!.params?.initializationOptions, {
    editor: true,
    lint: false,
    typecheck: true,
  });
  assert.deepEqual(sent[0]!.params?.capabilities, {});
  assert.equal(sent[0]!.params?.rootUri, workspace);
  for (const [index, owner] of ["Foreign", "Warm"].entries())
    assert.deepEqual(sent[index + 2], {
      jsonrpc: "2.0",
      method: "textDocument/didOpen",
      params: {
        textDocument: {
          uri: `${workspace}/${owner}.${input.extension}`,
          languageId: input.languageId,
          version: 1,
          text: input.source.toString("utf8"),
        },
      },
    });
  assert.equal(sent.filter(({ method }) => method === "textDocument/didChange").length, 0);
  const schedule = plans(input);
  for (let index = 0; index < count; index++) {
    const plan = schedule[index % schedule.length]!;
    assert.deepEqual(replies[index + 1], {
      jsonrpc: "2.0",
      id: index + 2,
      result: expected(input, plan, workspace),
    });
    assert.deepEqual(
      sent.find(({ id }) => id === index + 2),
      {
        jsonrpc: "2.0",
        id: index + 2,
        method: "textDocument/references",
        params: {
          textDocument: { uri: `${workspace}/${plan.owner}.${input.extension}` },
          position: plan.position,
          context: { includeDeclaration: plan.includeDeclaration },
        },
      },
    );
  }
  assert.deepEqual(replies.at(-1), { jsonrpc: "2.0", id: count + 2, result: null });
}
export function percentile(values: number[], percent: number): number {
  assert(values.length > 0 && values.every((value) => Number.isFinite(value) && value > 0));
  return [...values].sort((a, b) => a - b)[
    Math.max(1, Math.ceil((percent / 100) * values.length)) - 1
  ]!;
}

export type ProcessImage = { pid: number; startTicks: string | undefined; sha256: string };
export function verifyImages(
  images: ProcessImage[],
  rootPid: number,
  cli: string,
  backend: string,
) {
  assert.equal(
    images.length,
    2,
    "one CLI and one shared-project native host; unexpected topology refuses",
  );
  assert.equal(new Set(images.map(({ pid }) => pid)).size, 2);
  for (const image of images) {
    assert(Number.isSafeInteger(image.pid) && image.pid > 0);
    assert(image.startTicks && /^[0-9]+$/.test(image.startTicks) && BigInt(image.startTicks) > 0n);
  }
  assert.equal(images.find(({ pid }) => pid === rootPid)?.sha256, cli);
  assert.equal(
    images.filter(({ pid, sha256 }) => pid !== rootPid && sha256 === backend).length,
    1,
    "exactly one pinned actual native host",
  );
}
export function verifyStableImages(before: ProcessImage[], after: ProcessImage[]) {
  const identity = (images: ProcessImage[]) =>
    images
      .map(({ pid, startTicks, sha256 }) => ({ pid, startTicks, sha256 }))
      .sort((a, b) => a.pid - b.pid);
  assert.deepEqual(
    identity(before),
    identity(after),
    "both CLI and native host must retain exact process/image identity across timing",
  );
}
