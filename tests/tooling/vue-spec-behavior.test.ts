import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

// `vue-spec.test.ts` checks that the answers are what the official Vue does. This
// checks that the cases ask what they mean to ask.

interface Moment {
  after?: string;
  html: string;
  log?: string[];
  warnings?: string[];
}

interface Case {
  id: string;
  group: string;
  input: string;
  files?: Record<string, string>;
  steps?: string[];
  targets?: string[];
  moments?: Moment[];
  vapor?: Moment[];
  vdom?: Moment[];
}

const json = path.resolve(import.meta.dirname, "../../spec/behavior/json");
const read = (release: string): Case[] =>
  fs
    .readdirSync(path.join(json, release), { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".json") && file !== "release.json")
    .sort()
    .flatMap((file) => JSON.parse(fs.readFileSync(path.join(json, release, file), "utf8")));
const before = read("vue-3.5");
const after = read("vue-3.6");
const answers = ({ moments, vapor, vdom }: Case): Moment[][] =>
  [moments, vapor, vdom].filter((answer) => answer !== undefined);

test("both lines of Vue have every case", () => {
  const ids = after.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    before.map(({ id }) => id),
    ids,
  );
});

test("an answer has the start and every step", () => {
  for (const item of [...before, ...after]) {
    assert.equal(answers(item).length, item.moments ? 1 : 2, item.id);
    for (const moments of answers(item)) {
      const [start, ...rest] = moments;
      assert.equal(start!.after, undefined, item.id);
      assert.deepEqual(
        rest.map((moment) => moment.after),
        item.steps ?? [],
        item.id,
      );
    }
  }
});

test("group 9 is exactly the inputs that Vue warns about", () => {
  const warns = (item: Case): boolean =>
    answers(item).some((moments) => moments.some(({ warnings }) => warnings !== undefined));
  for (const [index, item] of after.entries()) {
    const warned = warns(item) || warns(before[index]!);
    assert.equal(/-9\d\d$/u.test(item.id), warned, item.id);
    assert.equal(item.group === "Warnings", warned, item.id);
  }
});

test("no case is about Vize", () => {
  for (const { id, input, files } of after) {
    assert.doesNotMatch([input, ...Object.values(files ?? {})].join("\n"), /vize/iu, id);
  }
});
