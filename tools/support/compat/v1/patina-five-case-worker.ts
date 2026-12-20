import assert from "node:assert/strict";
import { nativeLibc } from "./native-libc.ts";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { capturePatinaRegistry } from "./patina-rule-registry.ts";
import { nativeConsumer } from "./native-consumer.ts";
import path from "node:path";
import { isEntrypoint } from "../../command-runtime.ts";
import { observePatina, type PatinaRows } from "./patina-five-case.ts";

export interface PatinaCapture {
  node: string;
  bun?: string;
  os: string;
  architecture: string;
  glibc: string | null;
  muslLoader?: string;
  binary: string;
  sha256: string;
  token: string | null;
  registry: ReturnType<typeof capturePatinaRegistry>;
  rows: PatinaRows;
}

function main() {
  const { native, binary, installed } = nativeConsumer();
  if (installed) {
    mkdirSync("patina");
    process.chdir("patina");
  }
  mkdirSync("real");
  mkdirSync("unicode 雪🌸");
  mkdirSync("crlf");
  symlinkSync("real", "symlink", "dir");
  assert.ok(lstatSync("symlink").isSymbolicLink());
  assert.throws(() => native.lintPatinaSfc("", { vueVersion: "invalid" }), /unknown vue.version/u);
  const rows = observePatina((input, options) => {
    const { filename } = options;
    writeFileSync(filename, input);
    if (filename.startsWith("symlink/")) {
      assert.equal(
        realpathSync(filename),
        realpathSync(path.join("real", path.basename(filename))),
      );
    }
    const result = native.lintPatinaSfc(readFileSync(filename, "utf8"), options);
    assert.equal(
      readFileSync(filename, "utf8"),
      input,
      "lintPatinaSfc must leave the input untouched",
    );
    return result;
  });
  // Require a dialect-sensitive control for each extension. An ignored
  // option or a rule that never visits this syntax cannot qualify Vue 2.7.
  const controls = rows.filter(
    (row) => row.id.startsWith("native-linter-vue27/") && row.id.endsWith("/positive"),
  );
  assert.equal(controls.length, 33);
  for (const { text, options } of controls) {
    const { vueVersion, ...defaults } = options;
    assert.equal(vueVersion, "2.7");
    const modern = native.lintPatinaSfc(text, { ...options, vueVersion: "3" });
    assert.deepEqual(native.lintPatinaSfc(text, defaults), modern);
    assert.equal(modern.errorCount, 1, options.filename);
    assert.equal(modern.diagnostics.length, 1);
    assert.equal(
      modern.diagnostics[0].rule,
      /\.(?:vue|html?)$/u.test(options.filename)
        ? "vue/no-deprecated-v-on-native-modifier"
        : "script/no-deprecated-destroyed-lifecycle",
    );
  }
  const capture: PatinaCapture = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    os: process.platform,
    architecture: process.arch,
    ...nativeLibc(),
    binary,
    sha256: createHash("sha256").update(readFileSync(binary)).digest("hex"),
    token: native.getNativeBuildToken(),
    registry: capturePatinaRegistry(native.getPatinaRules()),
    rows,
  };
  writeFileSync("patina.json", JSON.stringify(capture, null, 2), { flag: "wx" });
}
if (isEntrypoint(import.meta.url)) main();
