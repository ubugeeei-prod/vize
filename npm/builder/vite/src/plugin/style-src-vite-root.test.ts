import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { resolveStyleVirtualId } from "./style-request.ts";

void test("a dev <style src> URL resolves from the root Vite serves", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-style-src-root-"));
  try {
    const app = path.join(root, "app");
    for (const directory of [path.join(root, "shared"), path.join(app, "shared")]) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(path.join(directory, "both.css"), "");
    }
    fs.writeFileSync(path.join(app, "shared", "served.css"), "");
    fs.writeFileSync(path.join(root, "shared", "project.css"), "");
    const query = `?vue=&type=style&index=0&vize-file=${encodeURIComponent(path.join(app, "App.vue"))}&lang.css`;
    const emitted = `?vue=&type=style&index=0&vize-root-relative=&vize-file=%2Fapp%2FApp%2Evue&lang.css`;
    const resolved = (file: string, search: string, viteRoot?: string) => {
      const id = resolveStyleVirtualId(`${file}${search}`, root, viteRoot);
      assert.equal(id.slice(-search.length), search);
      return path.relative(root, id.slice(0, -search.length)).split(path.sep).join("/");
    };
    assert.deepEqual(
      {
        served: resolved("/shared/served.css", query, app),
        both: resolved("/shared/both.css", query, app),
        // Nuxt's inline style entries name project files.
        project: resolved("/shared/project.css", query, app),
        absolute: resolved(path.join(app, "shared", "served.css"), query, app),
        // A production import is relative to the project.
        emitted: resolved("/shared/both.css", emitted, app),
        oneRoot: resolved("/shared/both.css", query),
      },
      {
        served: "app/shared/served.css",
        both: "app/shared/both.css",
        project: "shared/project.css",
        absolute: "app/shared/served.css",
        emitted: "shared/both.css",
        oneRoot: "shared/both.css",
      },
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
