import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyVitePluginRequest } from "@vizejs/native";
import { RESOLVED_CSS_MODULE } from "../virtual.ts";
import { isForeignVueMacroRequest } from "./macro-ownership.ts";

void test("the foreign macro gate preserves the native raw query contract", () => {
  for (const query of [
    "macro=true",
    "macro=false",
    "macro=true&macro=false",
    "macro=false&macro=true",
    "macro=%74rue",
    "%6dacro=true",
    "macro",
    "definePage",
    "definePage=0",
    "definePageMeta",
    "vize-page-meta=1&macro=true",
    "macro=true&vize-page-meta=2",
  ]) {
    const id = `\0virtual:pages/host.vue?${query}`;
    const native = classifyVitePluginRequest(id);
    assert.equal(
      isForeignVueMacroRequest(id),
      native.isMacroVirtualId && native.isVueSfcPath,
      query,
    );
  }
});

void test("unrelated style, custom-block, JavaScript and nonmacro ids keep their existing pipelines", () => {
  for (const id of [
    RESOLVED_CSS_MODULE,
    "\0/project/Page.vue?vue&type=style&index=0",
    "\0/project/Page.vue?vue&type=i18n&index=0",
    "\0/project/module.js?macro=true",
    "\0virtual:pages/host.vue?nuxt_component",
    "\0/project/Page.vue.ts",
    "/project/Page.vue?macro=true",
    "/project/Page.vue?vue&vize",
  ])
    assert.equal(isForeignVueMacroRequest(id), false, id);
});
