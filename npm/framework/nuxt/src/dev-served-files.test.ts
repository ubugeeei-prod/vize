import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import { sanitizeNuxtDevStylesheetLinks } from "./dev-html.ts";
import { createServedFileProbe } from "./dev-served-files.ts";

const link = (href: string) => `<link rel="stylesheet" href="${href}" crossorigin>`;

/** A source directory with the stylesheets a Nuxt project links outside `assets/`. */
function sourceDirectory(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-served-"));
  for (const file of [
    "styles/global.css",
    "styles/theme.scss",
    "components/with-css-import.css",
    "components/Og.takumi.vue",
    "node_modules/pkg/dist/style.css",
  ]) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), "");
  }
  return root;
}

void test("stylesheets the dev server serves from its root keep their links", () => {
  const root = sourceDirectory();
  try {
    const served = [
      "/_nuxt/styles/global.css",
      "/_nuxt/styles/theme.scss",
      "/_nuxt/components/with-css-import.css",
      "/_nuxt/node_modules/pkg/dist/style.css",
      // A host-compiled SFC that the compiler excludes keeps @vitejs/plugin-vue's style request.
      "/_nuxt/components/Og.takumi.vue?vue&type=style&index=0&scoped=7a7a37b1&lang.css",
      "/_nuxt/styles/global.css?v=1#layer",
    ];
    const html = `<head>${served.map(link).join("")}</head>`;

    assert.equal(
      sanitizeNuxtDevStylesheetLinks(html, "/_nuxt/", createServedFileProbe(root)),
      html,
    );
    // Without the root the same links are indistinguishable from unresolved requests.
    assert.equal(sanitizeNuxtDevStylesheetLinks(html), "<head></head>");
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

void test("requests the dev server cannot serve are still dropped with a root", () => {
  const root = sourceDirectory();
  try {
    const probe = createServedFileProbe(root);
    for (const href of [
      // A bare package request and an absolute path joined onto the assets directory.
      "/_nuxt/pkg/style.css",
      `/_nuxt${root}/styles/global.css`,
      // A directory, and paths that leave the root.
      "/_nuxt/styles",
      "/_nuxt/styles/../styles/global.css",
      "/_nuxt/styles/%2e%2e/styles/global.css",
      "/_nuxt/styles/%00global.css",
    ]) {
      assert.equal(sanitizeNuxtDevStylesheetLinks(link(href), "/_nuxt/", probe), "", href);
    }
  } finally {
    fs.rmSync(root, { recursive: true });
  }
});

void test("the probe answers for files inside the served root only", () => {
  const root = sourceDirectory();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-outside-"));
  fs.writeFileSync(path.join(outside, "secret.css"), "");
  try {
    const probe = createServedFileProbe(root);
    assert.deepEqual(
      [
        "styles/global.css",
        "node_modules/pkg/dist/style.css",
        "styles",
        "styles/missing.css",
        "styles/global.css/nested.css",
        "",
        path.join(outside, "secret.css"),
        path.relative(root, path.join(outside, "secret.css")),
      ].map(probe),
      [true, true, false, false, false, false, false, false],
    );
    assert.equal(createServedFileProbe(undefined)("styles/global.css"), false);
    assert.equal(createServedFileProbe("")("styles/global.css"), false);
  } finally {
    fs.rmSync(root, { recursive: true });
    fs.rmSync(outside, { recursive: true });
  }
});
