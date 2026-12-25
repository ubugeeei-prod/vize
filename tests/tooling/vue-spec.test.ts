import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { generateVueSpec } from "../../.x/commands/generate/vue-spec.ts";

// `spec` is meant to be read by other projects, so what it says about Vue has to
// be exactly what the official compilers do, and nothing else.

interface Case {
  file: string;
  id: string;
  group: string;
  input: string;
  errors: { message: string }[];
  code?: string;
  render?: string;
}

const spec = path.resolve(import.meta.dirname, "../../spec/compiler");
const outputs = ["vue-3.5/ssr", "vue-3.5/vdom", "vue-3.6/ssr", "vue-3.6/vapor", "vue-3.6/vdom"];
const results = new Map(
  outputs.map((output): [string, Case[]] => {
    const directory = path.join(spec, "json", output);
    const files = fs.readdirSync(directory, { recursive: true, encoding: "utf8" });
    return [
      output,
      files
        .filter((file) => file.endsWith(".json"))
        .sort()
        .flatMap((file) =>
          (JSON.parse(fs.readFileSync(path.join(directory, file), "utf8")) as Case[]).map(
            (item) => ({ ...item, file }),
          ),
        ),
    ];
  }),
);
const all = [...results].flatMap(([output, cases]) => cases.map((item) => ({ output, item })));

test("the Vue spec is what the official tools return today", async () => {
  assert.equal(await generateVueSpec(["--check"]), 0);
});

test("the spec has these outputs, and each has every case it can have", () => {
  const directories = fs
    .globSync("vue-*/*", { cwd: path.join(spec, "json") })
    .map((directory) => directory.split(path.sep).join("/"))
    .filter((directory) => !directory.endsWith(".json"));
  assert.deepEqual(directories.sort(), outputs);

  // The virtual DOM has every case. The others leave out what they do not have:
  // patch flags and the like, and in Vapor the Options API.
  const ids = (output: string): string[] => results.get(output)!.map(({ id }) => id);
  const every = ids("vue-3.5/vdom");
  assert.equal(new Set(every).size, every.length);
  assert.deepEqual(ids("vue-3.6/vdom"), every);
  const general = every.filter((id) => !/^(?:patch-flag|hoisting|handler-cache)-/u.test(id));
  assert.deepEqual(ids("vue-3.5/ssr"), general);
  assert.deepEqual(ids("vue-3.6/ssr"), general);
  const plainScript = new Set(
    results
      .get("vue-3.5/vdom")!
      .filter(({ file }) => file.startsWith("05-sfc"))
      .filter(({ input }) => /^<script(?![^>]*\bsetup\b)/mu.test(input))
      .filter(({ input }) => !/^<script[^>]*\bsetup\b/mu.test(input))
      .map(({ id }) => id),
  );
  assert.deepEqual(
    ids("vue-3.6/vapor"),
    general.filter((id) => !plainScript.has(id)),
  );
});

test("group 9 is exactly the inputs that a Vue compiler rejects", () => {
  // Not every compiler rejects the same inputs: some are errors only in Vapor.
  const rejected = new Set(
    all.filter(({ item }) => item.errors.length > 0).map(({ item }) => item.id),
  );
  for (const { id, group } of results.get("vue-3.5/vdom")!) {
    assert.equal(/-9\d\d$/u.test(id), rejected.has(id), id);
    assert.equal(group === "Errors", rejected.has(id), id);
  }
});

test("a case has either errors or output", () => {
  for (const { output, item } of all) {
    const written = item.code !== undefined || item.render !== undefined;
    assert.equal(written, item.errors.length === 0, `${output} ${item.id}`);
  }
});

test("no case is about Vize", () => {
  for (const { item } of all) assert.doesNotMatch(item.input, /vize/iu, item.id);
});
