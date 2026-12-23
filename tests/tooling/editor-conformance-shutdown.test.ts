import assert from "node:assert/strict";
import { test } from "node:test";

import { evaluate, type Entry, type Scenario } from "../editor-conformance/conformance.ts";
import { driver as helix } from "../editor-conformance/drivers/helix.ts";
import { driver as neovim } from "../editor-conformance/drivers/neovim.ts";
import { driver as vscode } from "../editor-conformance/drivers/vscode.ts";
import { negativeControl } from "../editor-conformance/negative-control.ts";
import { renderTable, type ClientResult } from "../editor-conformance/report.ts";

const root = "/work/space";
const scenario: Scenario = {
  suite: "shutdown-shape",
  document: "src/Scenario.vue",
  languageId: "vue",
  initializationOptions: {},
  steps: [
    { id: "open", label: "open", kind: "open", expect: "a" },
    { id: "shutdown", label: "shutdown", kind: "shutdown", expect: { exitCode: 0 } },
  ],
};

function transcript({ answered = true, exit = true, code = 0 }): Entry[] {
  const uri = `file://${root}/${scenario.document}`;
  const document = { uri, languageId: "vue", version: 0, text: "a" };
  const entries: Entry[] = [
    {
      session: 1,
      t: 0,
      dir: "c2s",
      msg: { method: "textDocument/didOpen", params: { textDocument: document } },
    },
    { session: 1, t: 1, dir: "c2s", msg: { id: 2, method: "shutdown" } },
  ];
  if (answered) entries.push({ session: 1, t: 2, dir: "s2c", msg: { id: 2, result: null } });
  if (exit) entries.push({ session: 1, t: 3, dir: "c2s", msg: { method: "exit" } });
  entries.push({ session: 1, t: 4, event: "exit", code });
  return entries;
}

const shutdown = (entries: Entry[], unreliableExit?: string) =>
  evaluate(scenario, entries, [root], unreliableExit).steps[1]!;

void test("only Helix may quit before its exit notification is written", () => {
  assert.equal(typeof helix.unreliableExit, "string");
  assert.deepEqual([neovim.unreliableExit, vscode.unreliableExit], [undefined, undefined]);
  assert.equal(shutdown(transcript({ exit: false })).pass, false);
  assert.deepEqual(shutdown(transcript({})), {
    id: "shutdown",
    label: "shutdown",
    pass: true,
    detail: "",
  });
});

void test("a missing exit notification passes only as a recorded absence", () => {
  const reason = helix.unreliableExit;
  assert.equal(shutdown(transcript({}), reason).note, "`exit` seen");
  const absent = shutdown(transcript({ exit: false }), reason);
  assert.deepEqual([absent.pass, absent.note], [true, `\`exit\` not seen: ${reason}`]);

  // The answer and the exit code are still required.
  assert.equal(shutdown(transcript({ exit: false, answered: false }), reason).pass, false);
  assert.equal(shutdown(transcript({ exit: false, code: 1 }), reason).pass, false);
  assert.deepEqual(negativeControl(scenario, transcript({ exit: false }), [root], reason), []);
});

void test("the results table says that the notification was not seen", () => {
  const result: ClientResult = {
    id: "helix",
    client: "Helix",
    version: "1",
    mode: "editor",
    seconds: 1,
    driverError: null,
    evaluation: evaluate(scenario, transcript({ exit: false }), [root], helix.unreliableExit),
    corruptedExpectationsAccepted: [],
  };
  const row = renderTable(scenario, [result])
    .split("\n")
    .find((line) => line.startsWith("| shutdown "));
  assert.equal(row, "| shutdown | pass (`exit` not seen: Helix can quit before it is written) |");
});
