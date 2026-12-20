import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import {
  assertUnsavedComponent,
  prepareComponentTarget,
  unsavedComponent,
} from "../../tools/support/compat/editor-e2e/unsaved-component.ts";

test("unsaved component transcripts require paired replies and every authored tag", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "editor-overlay-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "Modern.vue");
  const transcript = path.join(directory, "transcript.jsonl");
  prepareComponentTarget(directory);
  fs.writeFileSync(file, "<template>original</template>\n");
  const text = fs.readFileSync(unsavedComponent, "utf8");
  const uri = pathToFileURL(file).href;
  const target = pathToFileURL(fs.realpathSync(path.join(directory, "MyCard.vue"))).href;
  const edits = text.split("\n").flatMap((line, index) =>
    [...line.matchAll(/\b(?:MyCard|my-card)\b(?!\.vue)/gu)].map((match) => ({
      newText: match[0] === "MyCard" ? "NewName" : "new-name",
      range: {
        start: { line: index, character: match.index },
        end: { line: index, character: match.index + match[0].length },
      },
    })),
  );
  const send = (method: string, id: number, params: object) => ({
    session: 1,
    dir: "c2s",
    msg: { id, method: "textDocument/" + method, params: { textDocument: { uri }, ...params } },
  });
  const receive = (id: number, result: unknown) => ({
    session: 1,
    dir: "s2c",
    msg: { id, result },
  });
  const position = { line: 1, character: 9 };
  const zero = { line: 0, character: 0 };
  const open = (languageId: string) => ({
    session: 1,
    dir: "c2s",
    msg: { method: "textDocument/didOpen", params: { textDocument: { uri, languageId } } },
  });
  const start = [
    open("vue"),
    send("didChange", 0, { contentChanges: [{ text }] }),
    send("definition", 1, { position: { line: 5, character: 6 } }),
    receive(1, { uri: target, range: { start: zero, end: zero } }),
    send("references", 2, { position, context: { includeDeclaration: true } }),
    receive(
      2,
      edits.map(({ range }) => ({ uri, range })),
    ),
    send("rename", 3, { position, newName: "NewName" }),
  ];
  const response = receive(3, { changes: { [uri]: edits } });
  function check(entries: unknown[]) {
    fs.writeFileSync(transcript, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
    assertUnsavedComponent(transcript, file);
  }
  check([...start, response]);
  assert.throws(() => check([open("vize-vue"), ...start.slice(1), response]));
  assert.throws(() => check([...start, { ...response, session: 2 }]));
  assert.throws(() => check([...start, response, response]));
  assert.throws(() => check([...start, response, send("didSave", 4, {})]));
  assert.throws(() =>
    check([
      ...start,
      receive(3, { changes: { [uri]: edits.filter((edit) => edit.newText !== "new-name") } }),
    ]),
  );
  fs.writeFileSync(file, text);
  assert.throws(() => check([...start, response]));
});
