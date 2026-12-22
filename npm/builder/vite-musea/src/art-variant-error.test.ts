import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import type { VariantCompileError } from "./art-variant-error.ts";
import { processMuseaArtFile } from "./plugin/art-processing.ts";
import { createLoad, type VirtualModuleState } from "./plugin/virtual.ts";

/** Loads the variant's module as Vite does, and returns the error it fails with. */
async function failure(source: string, variant: string) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "musea-variant-error-")));
  const file = path.join(root, "Button.art.vue");
  try {
    fs.writeFileSync(path.join(root, "Button.vue"), "<template><button /></template>");
    fs.writeFileSync(file, source);
    const art = await processMuseaArtFile(file, { root, command: "build" });
    assert.ok(art);
    const load = createLoad({
      artFiles: new Map([[file, art]]),
      getConfigRoot: () => root,
      getScanRoots: () => [root],
      getVueVersion: () => 3,
      getServer: () => null,
    } as unknown as VirtualModuleState);
    try {
      load(`\0musea-variant:${file}:${encodeURIComponent(variant)}?musea-virtual`);
    } catch (error) {
      const { message, id, loc, frame } = error as VariantCompileError;
      assert.equal(id, file);
      assert.equal(loc?.file ?? file, file);
      return {
        message: message.replaceAll(file, "Button.art.vue"),
        place: loc && `${loc.line}:${loc.column}`,
        frame,
      };
    }
    return assert.fail("the variant compiled");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const art = (first: string, second: string, end = "\n") =>
  [
    '<script setup lang="ts">',
    'import Button from "./Button.vue";',
    "</script>",
    "<art>",
    '  <variant name="Primary 雪🌸" default>',
    `    ${first}`,
    "  </variant>",
    '  <variant name="Other">',
    '    <Button label="雪🌸"/>',
    `    ${second}`,
    "  </variant>",
    "</art>",
    "<style scoped>",
    "p { color: red }",
    "</style>",
    "",
  ].join(end);

void test("a variant's mistake is shown at its place in the art file", async () => {
  // Musea stamps the scope on each tag and binds the target's props before it.
  assert.deepEqual(await failure(art("<Button />", "<p>雪🌸 {{ 1 + }}</p>"), "Other"), {
    message:
      '[musea] Failed to compile variant "Other" in Button.art.vue:\n' +
      "  - Error parsing JavaScript expression: Unexpected token (10:15)",
    place: "10:14",
    frame: [
      '8  |    <variant name="Other">',
      '9  |      <Button label="雪🌸"/>',
      "10 |      <p>雪🌸 {{ 1 + }}</p>",
      "   |                ^^^",
      "11 |    </variant>",
      "12 |  </art>",
    ].join("\n"),
  });
});

void test("the place is the same in a file with CRLF line ends", async () => {
  const { message, place } = await failure(
    art("<p v-else>x</p>", "<p>y</p>", "\r\n"),
    "Primary 雪🌸",
  );
  assert.equal(
    message,
    '[musea] Failed to compile variant "Primary 雪🌸" in Button.art.vue:\n' +
      "  - v-else/v-else-if has no adjacent v-if. (6:8)",
  );
  assert.equal(place, "6:7");
});

void test("a copy of the variant that is not an element is not its place", async () => {
  const mistake = "<p>{{ 1 + }}</p>";
  const copy = `<variant name="Other"><Button label="雪🌸"/>${mistake}</variant>`;
  const source = art("<p>x</p>", mistake);
  const expected = { place: "10:10", line: `10 |      ${mistake}` };
  const placed = async (changed: string) => {
    const { place, frame } = await failure(changed, "Other");
    return { place, line: frame?.split("\n").find((line) => line.startsWith("10 |")) };
  };
  // Each copy stays on an existing line, so the variant's own line is still 10.
  assert.deepEqual(await placed(source.replace("<art>", `<art><!-- ${copy} -->`)), expected);
  assert.deepEqual(
    await placed(source.replace("<script", `<!-- <art>${copy}</art> --><script`)),
    expected,
  );
  assert.deepEqual(
    await placed(
      source.replace("</script>", `const open = "<!--"; const copy = '${copy}';</script>`),
    ),
    expected,
  );
});

void test("a variant inside another variant is not its place", async () => {
  const mistake = "<p>{{ 1 + }}</p>";
  const nested = `<variant name="Other"><Button label="雪🌸"/>${mistake}</variant>`;
  const source = art(`<variant name="Empty" />${nested}${nested}`, mistake);
  assert.equal((await failure(source, "Other")).place, "10:10");
  // A wrapper that is not a variant does not hide the variants in it.
  const wrapped = source.replace("<art>", "<art><div>").replace("</art>", "</div></art>");
  assert.equal((await failure(wrapped, "Other")).place, "10:10");
});

void test("a copy after a nested template of the host is not its place", async () => {
  const mistake = "<p>{{ 1 + }}</p>";
  const copy = `<art title="Copy"><variant name="Other"><Button label="雪🌸"/>${mistake}</variant></art>`;
  const host = `<template><div><template #a>a</template><template #b />${copy}</div></template>`;
  const source = art("<p>x</p>", mistake).replace(
    "<art>",
    `${host}<art title="Button" component="./Button.vue">`,
  );
  assert.equal((await failure(source, "Other")).place, "10:10");
});

void test("a variant is found by its name attribute, quoted or bare", async () => {
  const mistake = "<p>{{ 1 + }}</p>";
  const source = art(`<Button label="雪🌸"/>${mistake}`, mistake);
  const quoting = source.replace("<variant name=", `<variant title='see name="Other"' name=`);
  assert.equal((await failure(quoting, "Other")).place, "10:10");
  const bare = source.replace('name="Other"', "name=Other");
  assert.equal((await failure(bare, "Other")).place, "10:10");
});

void test("a mistake outside the template keeps its message and claims no place", async () => {
  const source = art("<p>x</p>", "<p>y</p>").replace("</script>", "const a = ;\n</script>");
  const { message, place, frame } = await failure(source, "Other");
  assert.match(
    message,
    /^\[musea\] Failed to compile variant "Other" in Button\.art\.vue:\n {2}- /u,
  );
  assert.equal(place, undefined);
  assert.equal(frame, undefined);
});
