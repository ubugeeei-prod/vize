import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

// `vue-spec.test.ts` checks that the answers are what the official tools say. This
// checks that the cases ask what they mean to ask.

interface Case {
  id: string;
  group: string;
  input: string;
  files?: Record<string, string>;
  errors: { start: number; end: number }[];
  types: { name: string; type: string; start: number; end: number }[];
}

const json = path.resolve(import.meta.dirname, "../../spec/types/json");
const releases = ["vue-3.5", "vue-3.6"].map((release): [string, Case[]] => [
  release,
  fs
    .readdirSync(path.join(json, release), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".json") && file !== "release.json")
    .sort()
    .flatMap((file) => JSON.parse(fs.readFileSync(path.join(json, release, file), "utf8"))),
]);
const all = releases.flatMap(([release, cases]) =>
  cases.map((item) => ({ ...item, at: `${release} ${item.id}` })),
);

test("a later line of Vue has every case of the one before it", () => {
  const [before, after] = releases.map(([, cases]) => cases.map(({ id }) => id));
  assert.equal(new Set(after).size, after!.length);
  assert.deepEqual(
    before!.filter((id) => !after!.includes(id)),
    [],
  );
});

test("group 9 is exactly the inputs with a type error", () => {
  for (const { at, id, group, errors } of all) {
    assert.equal(/-9\d\d$/u.test(id), errors.length > 0, at);
    assert.equal(group === "Errors", errors.length > 0, at);
  }
});

test("every question has an answer about a name that the author wrote", () => {
  for (const { at, input, types } of all) {
    assert.equal(types.length, input.split("^?").length - 1, at);
    for (const { name, type, start, end } of types) {
      assert.equal(input.slice(start, end), name, at);
      assert.doesNotMatch(type, /__VLS_/u, at);
    }
  }
});

test("no case is about Vize", () => {
  for (const { at, input, files } of all) {
    assert.doesNotMatch([input, ...Object.values(files ?? {})].join("\n"), /vize/iu, at);
  }
});
