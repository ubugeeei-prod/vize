import assert from "node:assert/strict";
import { test } from "node:test";

import { injectNuxtI18nHelpers } from "./i18n.ts";

void test("keeps useI18n options and sibling declarations when adding a helper", () => {
  const input = `export default {
  setup(__props) {
    let { locale } = useI18n({ useScope: "local", messages }), count = 1;
    return $t("hello") + locale + count;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale }", "{ locale, t: $t }"));
});

void test("keeps composer type arguments and binding type annotations", () => {
  const input = `export default {
  setup(__props) {
    const { locale }: Composer = useI18n<MessageSchema, "en">({ locale: "en" });
    return $d(new Date()) + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale }", "{ locale, d: $d }"));
});

void test("adds helpers without duplicating a trailing binding comma", () => {
  const input = `export default {
  setup(__props) {
    const { locale, } = useI18n({ useScope: "local" });
    return $t("hello") + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale, }", "{ locale, t: $t, }"));
});

void test("keeps comments in an authored composer declaration", () => {
  const input = `export default {
  setup(__props) {
    var { locale /* active language */ } = useI18n(/* local composer */ options);
    return $n(1) + locale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("{ locale /*", "{ locale, n: $n /*"));
});

void test("inserts new helpers before a rest binding", () => {
  const input = `export default {
  setup(__props) {
    const { locale, ...composer } = useI18n({ useScope: "local" });
    return $t("hello") + locale + composer.fallbackLocale;
  }
}`;
  assert.equal(injectNuxtI18nHelpers(input), input.replace("...composer", "t: $t, ...composer"));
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
