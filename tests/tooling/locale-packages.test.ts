import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";

import {
  catalogPackageCopy,
  catalogSource,
  generateLocalePackages,
  OPT_IN_LOCALES,
} from "../../tools/commands/generate/locale-packages.ts";

// The opt-in locale packages ship the exact catalog the Rust crate owns: only
// English is built into the binaries, and @vizejs/locale-<code> carries the rest.

const root = path.resolve(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

function workspaceVersion(): string {
  const version = /^version = "(.+)"$/mu.exec(read("Cargo.toml"))?.[1];
  assert.ok(version, "workspace version");
  return version;
}

test("every locale package ships a byte-identical copy of its crate catalog", () => {
  assert.equal(generateLocalePackages(["--check"]), 0);
  for (const code of OPT_IN_LOCALES) {
    assert.deepEqual(
      fs.readFileSync(path.join(root, catalogPackageCopy(code))),
      fs.readFileSync(path.join(root, catalogSource(code))),
      code,
    );
  }
});

test("each catalog is one flat object of message texts", () => {
  for (const code of OPT_IN_LOCALES) {
    const catalog = JSON.parse(read(catalogPackageCopy(code))) as unknown;
    assert.ok(catalog !== null && typeof catalog === "object" && !Array.isArray(catalog), code);
    const entries = Object.entries(catalog);
    assert.ok(entries.length > 1000, `${code} catalog holds the complete message set`);
    for (const [key, text] of entries) {
      assert.equal(typeof text, "string", `${code} ${key}`);
      assert.notEqual(key.trim(), "", `${code} has an empty key`);
    }
  }
});

test("each locale package publishes exactly its entry, types and catalog", () => {
  const version = workspaceVersion();
  for (const code of OPT_IN_LOCALES) {
    const packageDirectory = path.dirname(catalogPackageCopy(code));
    const directory = path.join(root, packageDirectory);
    const manifest = JSON.parse(read(`${packageDirectory}/package.json`)) as {
      name: string;
      version: string;
      files: string[];
      exports: Record<string, unknown>;
      publishConfig?: { access?: string };
    };
    assert.equal(manifest.name, `@vizejs/locale-${code}`);
    assert.equal(manifest.version, version);
    assert.deepEqual(manifest.files, ["index.js", "index.d.ts", "messages.json"]);
    assert.deepEqual(manifest.exports["."], { types: "./index.d.ts", default: "./index.js" });
    assert.equal(manifest.exports["./messages.json"], "./messages.json");
    assert.equal(manifest.publishConfig?.access, "public");

    const entry = require(path.join(directory, "index.js")) as {
      locale: string;
      messagesPath: string;
    };
    assert.equal(entry.locale, code);
    assert.equal(entry.messagesPath, path.join(directory, "messages.json"));
    assert.ok(fs.statSync(entry.messagesPath).isFile());
  }
});

test("the native package resolves the workspace catalogs it loads at runtime", () => {
  for (const code of OPT_IN_LOCALES) {
    const resolved = require.resolve(`@vizejs/locale-${code}/messages.json`, {
      paths: [path.join(root, "npm", "native")],
    });
    assert.equal(fs.realpathSync(resolved), path.join(root, catalogPackageCopy(code)));
  }
});
