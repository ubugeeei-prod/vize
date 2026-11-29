import assert from "node:assert/strict";
import { test } from "node:test";
import { unavailableSdkArgs } from "./support/native-beta-unavailable-sdk-warning-fixture.ts";
import { at } from "./support/native-beta-root-warning-fixture.ts";
import {
  observeExplicitIoOverlap,
  registerExplicitIoSpan,
} from "./support/native-beta-dto/native-completion-order.ts";
import { observeRegisteredUnavailableSdkRootWarning } from "./support/native-beta-dto/historical-registered-unavailable-root-warning.ts";

type Args = Awaited<ReturnType<typeof unavailableSdkArgs>>;
const ack = (args: Args) =>
  args[3].find(
    (row) =>
      row.fd === 1 &&
      Buffer.from(row.data).includes(Buffer.from('{"jsonrpc":"2.0","id":4,"result":null}')),
  )!;

test("overlap refuses coherent endpoint changes despite retained authentic handles", async () => {
  const mutations: Array<[string, (args: Args) => void]> = [
    [
      "coherent ACK return line",
      (a) => {
        ack(a).line += 100;
        ack(a).completion!.returnedBy!.line += 100;
        a[5].unknownWrites[0]!.line += 100;
        a[5].unknownWrites[0]!.startedLine! += 100;
      },
    ],
    [
      "coherent EOF return line",
      (a) => {
        a[4][0]!.line += 100;
        a[4][0]!.completion!.returnedBy!.line += 100;
      },
    ],
    [
      "ACK entry line",
      (a) => {
        ack(a).startedLine = 1;
      },
    ],
    [
      "EOF entry line",
      (a) => {
        a[4][0]!.startedLine = 1;
      },
    ],
    [
      "ACK thread",
      (a) => {
        ack(a).tid = 44;
      },
    ],
    [
      "EOF thread",
      (a) => {
        a[4][0]!.tid = 44;
      },
    ],
    [
      "ACK entry time still inside overlap",
      (a) => {
        ack(a).at = at(38);
      },
    ],
    [
      "EOF entry time still inside overlap",
      (a) => {
        a[4][0]!.at = at(41);
      },
    ],
    [
      "coherent ACK return time still inside overlap",
      (a) => {
        ack(a).completion!.returnedAt = at(43);
        ack(a).completion!.returnedBy!.at = at(43);
      },
    ],
    [
      "coherent EOF return time still inside overlap",
      (a) => {
        a[4][0]!.completion!.returnedAt = at(44);
        a[4][0]!.completion!.returnedBy!.at = at(44);
      },
    ],
    [
      "cloned ACK completion container",
      (a) => {
        ack(a).completion = { ...ack(a).completion! };
      },
    ],
    [
      "cloned EOF completion container",
      (a) => {
        a[4][0]!.completion = { ...a[4][0]!.completion! };
      },
    ],
  ];
  for (const [name, mutate] of mutations) {
    const args = await unavailableSdkArgs();
    mutate(args);
    assert.throws(
      () => observeExplicitIoOverlap(ack(args), args[4][0]!),
      assert.AssertionError,
      name,
    );
    assert.throws(
      () => observeRegisteredUnavailableSdkRootWarning(...args),
      assert.AssertionError,
      name,
    );
  }
});

test("borrowed same-capture endpoint capabilities cannot rebind an original row", async () => {
  for (const target of ["ACK", "EOF"] as const) {
    const args = await unavailableSdkArgs();
    const borrowed = args[3].find((row) => row.fd === 1 && row !== ack(args))!;
    const row = target === "ACK" ? ack(args) : args[4][0]!;
    row.mergedEntry = borrowed.mergedEntry;
    row.completion = borrowed.completion;
    assert.throws(() => observeExplicitIoOverlap(ack(args), args[4][0]!), assert.AssertionError);
    assert.throws(() => observeRegisteredUnavailableSdkRootWarning(...args), assert.AssertionError);
  }
});

test("duplicate endpoint registration refuses without replacing its original binding", async () => {
  const args = await unavailableSdkArgs();
  for (const row of [ack(args), args[4][0]!]) {
    assert.throws(() => registerExplicitIoSpan(row), /one original endpoint binding/);
    assert.throws(
      () => registerExplicitIoSpan({ ...row, at: at(1), startedLine: 1, line: 999 }),
      /one original endpoint binding/,
    );
  }
  assert.equal(observeRegisteredUnavailableSdkRootWarning(...args).nativeQualification, false);
});
