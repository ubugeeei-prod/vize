import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { vueTscProviderIdentity } from "./support/vue-tsc-provider-identity.ts";

test("oracle identity follows the CLI's TypeScript and the fixture's Vue and whole authored files", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vue-tsc-provider-identity-"));
  const write = (name: string, value: string) => {
    const file = path.join(directory, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
    return fs.realpathSync(file);
  };
  try {
    const cli = write("cli/bin/vue-tsc.js", "// original Vue compiler entry\n");
    write("cli/package.json", JSON.stringify({ name: "vue-tsc", version: "3.3.11" }));
    write(
      "cli/node_modules/typescript/package.json",
      JSON.stringify({ name: "typescript", version: "5.9.3" }),
    );
    const compiler = write("cli/node_modules/typescript/lib/_tsc.js", "// CLI-owned TypeScript\n");
    write(
      "fixture/node_modules/typescript/package.json",
      JSON.stringify({ name: "typescript", version: "0.0.0-decoy" }),
    );
    write(
      "fixture/node_modules/vue/package.json",
      JSON.stringify({ name: "vue", version: "3.5.28", types: "dist/vue.d.ts" }),
    );
    const declarations = write("fixture/node_modules/vue/dist/vue.d.ts", "// fixture-owned Vue\n");
    write("fixture/Empty.vue", '<script setup lang="ts">useCssModule()</script>\n');
    write("fixture/tsconfig.json", '{"include":["*.vue","*.ts"]}\n');
    const argv = ["--single-threaded", cli, "--noEmit", "--pretty", "false"];
    const identity = vueTscProviderIdentity(cli, path.join(directory, "fixture"), argv);
    assert.equal(identity.node.executable, fs.realpathSync(process.execPath));
    assert.equal(identity.node.version, process.version);
    assert.deepEqual(identity.node.argv, argv);
    argv.push("--authored-after-capture");
    assert.deepEqual(identity.node.argv, argv.slice(0, -1));
    argv.pop();
    assert.equal(identity.typescript.package.version, "5.9.3");
    assert.equal(identity.typescript.compiler.path, compiler);
    assert.equal(identity.vue.declarations.path, declarations);
    assert.equal(
      identity.typescript.compiler.sha256,
      createHash("sha256").update(fs.readFileSync(compiler)).digest("hex"),
    );
    assert.deepEqual(
      identity.inputs.map((input) => input.name),
      ["Empty.vue", "tsconfig.json"],
    );
    fs.unlinkSync(compiler);
    assert.throws(
      () => vueTscProviderIdentity(cli, path.join(directory, "fixture"), argv),
      /typescript\/lib\/_tsc\.js/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
