import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const fixture = path.resolve(
  import.meta.dirname,
  "../../../../tests/_fixtures/differential/typechecker/component-tag-navigation-14311",
);
export const unsavedComponent = path.join(fixture, "Parent.vue.txt");

export function prepareComponentTarget(directory: string) {
  fs.mkdirSync(directory, { recursive: true });
  fs.copyFileSync(path.join(fixture, "MyCard.vue.txt"), path.join(directory, "MyCard.vue"));
}

function range(line: number, character: number, length: number) {
  return { start: { line, character }, end: { line, character: character + length } };
}

// Judge the actual tap independently of the editor driver. Only the overlay
// imports MyCard. Disk reads cannot produce these edits.
export function assertUnsavedComponent(transcript: string, file: string) {
  const entries = fs
    .readFileSync(transcript, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const uri = pathToFileURL(file).href;
  const target = pathToFileURL(path.join(path.dirname(fs.realpathSync(file)), "MyCard.vue")).href;
  assert.ok(!fs.readFileSync(file, "utf8").includes("MyCard"));
  const sent = entries.filter(
    ({ dir, msg }) => dir === "c2s" && msg?.params?.textDocument?.uri === uri,
  );
  const opened = sent.filter(({ msg }) => msg.method === "textDocument/didOpen");
  assert.equal(opened.length, 1);
  assert.equal(opened[0].msg.params.textDocument.languageId, "vue");
  const change = sent.findLast(({ msg }) => msg.method === "textDocument/didChange");
  assert.ok(change);
  assert.equal(change.session, opened[0].session);
  const expected = fs.readFileSync(unsavedComponent, "utf8");
  const parts: { text: string }[] = change.msg.params.contentChanges;
  assert.equal(parts.at(-1)?.text, expected);
  const requests = sent.slice(sent.indexOf(change) + 1);
  assert.ok(!requests.some(({ msg }) => msg.method === "textDocument/didSave"));
  function result(method: string, position: { line: number; character: number }) {
    const matches = requests.filter(({ msg }) => msg.method === "textDocument/" + method);
    assert.equal(matches.length, 1, method);
    const request = matches[0];
    assert.equal(request.session, change.session);
    assert.deepEqual(request.msg.params.position, position);
    if (method === "rename") assert.equal(request.msg.params.newName, "NewName");
    if (method === "references") assert.equal(request.msg.params.context.includeDeclaration, true);
    const replies = entries
      .slice(entries.indexOf(request) + 1)
      .filter(
        ({ session, dir, msg }) =>
          session === request.session && dir === "s2c" && msg?.id === request.msg.id && !msg.method,
      );
    assert.equal(replies.length, 1, method);
    assert.equal(replies[0].msg.error, undefined);
    return replies[0].msg.result;
  }
  assert.deepEqual(result("definition", { line: 5, character: 6 }), {
    uri: target,
    range: range(0, 0, 0),
  });
  const ranges = [
    range(1, 7, 6),
    range(4, 3, 6),
    range(4, 16, 6),
    range(5, 3, 7),
    range(5, 14, 7),
    range(6, 3, 6),
  ];
  const position = { line: 1, character: 9 };
  assert.deepEqual(
    result("references", position),
    ranges.map((range) => ({ uri, range })),
  );
  assert.deepEqual(result("rename", position), {
    changes: {
      [uri]: ranges.map((range) => ({
        range,
        newText: range.start.line === 5 ? "new-name" : "NewName",
      })),
    },
  });
}
