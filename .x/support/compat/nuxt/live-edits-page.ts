// What the browser and the server show of a live-edit application.
import assert from "node:assert/strict";
import type { Page } from "./host-types.ts";

export type Fields = Record<string, string | null>;
export interface Observation {
  fields: Fields;
  /** The document that loaded before the edit is still the one on screen. */
  samePage: boolean;
}

/** Fields read from the page; `color` is the scoped style as the browser applies it. */
const READ_PAGE = `(() => {
  const text = (id) => document.getElementById(id)?.textContent ?? null;
  const color = (id) => {
    const element = document.getElementById(id);
    return element ? getComputedStyle(element).color : null;
  };
  const ids = ["release", "whitespace", "template", "script", "shared", "note", "counter",
    "vapor-route", "vapor-template", "vapor-script", "vapor-store", "vapor-counter",
    "identities", "vdom-store", "plugin-order"];
  const fields = {};
  for (const id of ids) if (text(id) !== null) fields[id] = text(id);
  if (text("template") !== null) fields.color = color("template");
  if (text("plugin-order") !== null) {
    fields["plugin-color"] = color("plugin-order");
    fields["plugin-src"] = color("plugin-src");
  }
  if (text("vapor-template") !== null) fields.color = color("vapor-template");
  return { fields, samePage: globalThis.__liveEdits === true };
})()`;

export const HYDRATED = `(() => {
  const counter = document.getElementById("counter");
  return !!counter && Object.getOwnPropertySymbols(counter).some((key) => key.description === "_vei");
})()`;

export async function observe(page: Page): Promise<Observation> {
  // A reload that Vite starts can replace the document under the evaluation.
  return (await page.evaluate(READ_PAGE as never)) as Observation;
}

export async function settle(
  page: Page,
  expected: Observation,
  label: string,
  timeout = 30_000,
): Promise<Observation> {
  const deadline = Date.now() + timeout;
  let actual: unknown;
  let matched = 0;
  while (Date.now() < deadline) {
    try {
      const current = await observe(page);
      actual = current;
      assert.deepStrictEqual(current, expected);
      // Hold the whole observation briefly, so a late reload cannot pass.
      if (++matched === 4) return current;
    } catch (error) {
      matched = 0;
      if (!(error instanceof assert.AssertionError)) actual = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepStrictEqual(actual, expected, label);
  return expected;
}

export async function settleServer(url: string, expected: Fields, label: string): Promise<Fields> {
  const deadline = Date.now() + 30_000;
  let actual: unknown;
  while (Date.now() < deadline) {
    try {
      const html = await (await fetch(url, { signal: AbortSignal.timeout(5_000) })).text();
      const fields: Fields = {};
      for (const id of Object.keys(expected))
        fields[id] =
          new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>(.*?)</\\1>`, "s")
            .exec(html)?.[2]
            .replaceAll(/<[^>]*>/g, "") ?? null;
      actual = fields;
      assert.deepStrictEqual(fields, expected);
      return fields;
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) actual = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepStrictEqual(actual, expected, label);
  return expected;
}

/** The VDOM page of every host before any edit. */
export const HOME: Fields = {
  release: "release-one",
  whitespace: "ab",
  template: "template-one",
  script: "leaf script-one",
  shared: "shared-one",
  note: "note-one",
  counter: "0",
  color: "rgb(1, 2, 3)",
  // Each user plugin edits what the one before it returned.
  "plugin-order": "authored-pre-normal-post template-pre",
  "plugin-color": "rgb(10, 20, 30)",
  "plugin-src": "rgb(40, 50, 60)",
};

/** The route whose page is a Vapor component before any edit. */
export const VAPOR_ROUTE: Fields = {
  "vapor-route": "/vapor",
  "vapor-template": "vapor-template-one",
  "vapor-script": "vapor-script-one",
  "vapor-store": "0",
  "vapor-counter": "0",
  "vdom-store": "0",
  identities: "app true, router true, global true, vapor true, vdom true",
  color: "rgb(4, 5, 6)",
};

/** Fields that exist in the markup; state and applied styles exist only in the browser. */
export const SERVER_FIELDS: readonly string[] = [
  "release",
  "whitespace",
  "template",
  "script",
  "shared",
  "note",
  "plugin-order",
  "vapor-route",
  "vapor-template",
  "vapor-script",
  "identities",
];
