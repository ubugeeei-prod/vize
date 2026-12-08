import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { injectNuxtI18nHelpers } from "./i18n.ts";

void test("initializes helpers before evaluating authored composer options", () => {
  const input = `export default { setup(__props) {
  const { locale } = useI18n({ messages: { en: { label: $t("globalLabel") } } });
  return locale;
} };`;
  const output = injectNuxtI18nHelpers(input);
  const labels: string[] = [];
  assert.equal(
    runInNewContext(
      output.replace("export default", "const component =") + "component.setup({});",
      {
        useI18n: (options?: { messages: { en: { label: string } } }) => {
          if (!options) return { t: (key: string) => `global:${key}` };
          labels.push(options.messages.en.label);
          return { locale: "local composer" };
        },
      },
    ),
    "local composer",
  );
  assert.deepEqual(labels, ["global:globalLabel"]);
  assert.equal(
    output,
    input.replace("setup(__props) {", "setup(__props) {\nconst { t: $t } = useI18n();\n"),
  );
});

void test("detects an initializer use even after the same helper appears in a binding default", () => {
  const input = `export default { setup(__props) {
  const { locale = $t("fallback") } = useI18n({ messages: { en: { label: $t("globalLabel") } } });
  return locale;
} };`;
  const output = injectNuxtI18nHelpers(input);
  assert.equal(
    runInNewContext(
      output.replace("export default", "const component =") + "component.setup({});",
      {
        useI18n: (options?: unknown) => (options ? {} : { t: (key: string) => `global:${key}` }),
      },
    ),
    "global:fallback",
  );
  assert.equal(
    output,
    input.replace("setup(__props) {", "setup(__props) {\nconst { t: $t } = useI18n();\n"),
  );
});

void test("initializes helpers before an earlier sibling variable initializer", () => {
  const input = `export default { setup(__props) {
  const title = $t("heading"), { locale } = useI18n({ useScope: "local" });
  return title + "|" + locale;
} };`;
  const output = injectNuxtI18nHelpers(input);
  assert.equal(
    runInNewContext(
      output.replace("export default", "const component =") + "component.setup({});",
      {
        useI18n: (options?: unknown) =>
          options ? { locale: "en" } : { t: (key: string) => `global:${key}` },
      },
    ),
    "global:heading|en",
  );
  assert.equal(
    output,
    input.replace("setup(__props) {", "setup(__props) {\nconst { t: $t } = useI18n();\n"),
  );
});
