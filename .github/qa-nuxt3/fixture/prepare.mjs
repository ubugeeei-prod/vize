import assert from "node:assert/strict";
import fs from "node:fs";

const version = process.argv[2];
assert.match(version ?? "", /^\d+\.\d+\.\d+$/, "pass the exact public package version");
fs.writeFileSync(new URL("./package.json", import.meta.url), JSON.stringify({
  name: "public-vize-nuxt3-page-meta-consumer",
  private: true,
  type: "module",
  dependencies: { "@vizejs/nuxt": version, nuxt: "3.19.3", vue: "3.5.43" },
  devDependencies: { "@playwright/test": "1.65.0" },
  overrides: { "@nuxt/cli": "3.29.0" },
}, null, 2) + "\n");
