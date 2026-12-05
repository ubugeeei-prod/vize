import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import { injectNuxtI18nHelpers } from "./i18n.ts";

void test("keeps useI18n options and sibling declarations when adding a helper", () => {
  const input = `export default {
  setup(__props) {
    let { locale } = useI18n({ useScope: "local", messages }), count = 1;
    return $t("hello") + locale + count;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale }", "{ t: $t, locale }"));
});

void test("keeps composer type arguments and binding type annotations", () => {
  const input = `export default {
  setup(__props) {
    const { locale }: Composer = useI18n<MessageSchema, "en">({ locale: "en" });
    return $d(new Date()) + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale }", "{ d: $d, locale }"));
});

void test("adds helpers without duplicating a trailing binding comma", () => {
  const input = `export default {
  setup(__props) {
    const { locale, } = useI18n({ useScope: "local" });
    return $t("hello") + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale, }", "{ t: $t, locale, }"));
});

void test("keeps comments in an authored composer declaration", () => {
  const input = `export default {
  setup(__props) {
    var { locale /* active language */ } = useI18n(/* local composer */ options);
    return $n(1) + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale /*", "{ n: $n, locale /*"));
});

void test("inserts new helpers before a rest binding", () => {
  const input = `export default {
  setup(__props) {
    const { locale, ...composer } = useI18n({ useScope: "local" });
    return $t("hello") + locale + composer.fallbackLocale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale", "{ t: $t, locale"));
});

void test("fills an empty composer binding without replacing its options", () => {
  const input = `export default {
  setup(__props) {
    const {} = useI18n({ useScope: "local" });
    return $t("hello");
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{}", "{ t: $t }"));
});

void test("initializes injected helpers before an authored binding default", () => {
  const input = `export default { setup(__props) {
  const { locale = $t("fallback") } = useI18n({ useScope: "local" });
  return locale;
} };`;
  const output = injectNuxtI18nHelpers(input);
  assert.equal(
    runInNewContext(
      output.replace("export default", "const component =") + "component.setup({});",
      {
        useI18n: () => ({ t: (key: string) => `local:${key}` }),
      },
    ),
    "local:fallback",
  );
  assert.equal(output, input.replace("{ locale", "{ t: $t, locale"));
});

void test("initializes injected helpers before an authored computed binding key", () => {
  const input = `export default { setup(__props) {
  const { [$t("field")]: label } = useI18n({ useScope: "local" });
  return label;
} };`;
  const output = injectNuxtI18nHelpers(input);
  assert.equal(
    runInNewContext(
      output.replace("export default", "const component =") + "component.setup({});",
      {
        useI18n: () => ({ t: (key: string) => key, field: "local value" }),
      },
    ),
    "local value",
  );
  assert.equal(output, input.replace("{ [$t", "{ t: $t, [$t"));
});

void test("keeps a leading binding comment before a rest binding", () => {
  const input = `export default { setup(__props) {
  const { /* authored comment */ locale, ...composer } = useI18n(options);
  return $t("hello") + locale + composer.fallbackLocale;
} };`;
  assert.equal(
    injectNuxtI18nHelpers(input),
    input.replace("{ /* authored", "{ t: $t, /* authored"),
  );
});
