import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

export function nativeConsumer() {
  const installed = process.argv[2] === "--installed";
  const consumer = createRequire(path.resolve("package.json"));
  const entry = installed ? consumer.resolve("@vizejs/native") : process.argv[2]!;
  const native = consumer(entry) as typeof import("../../../../npm/native/index.js");
  const binary = realpathSync(installed ? createRequire(entry).resolve(process.argv[3]!) : entry);
  if (installed) {
    for (const file of [realpathSync(entry), binary])
      assert.ok(file.startsWith(realpathSync("node_modules") + path.sep), file);
    assert.ok(
      consumer.cache[binary],
      "the installed platform package must supply the loaded image",
    );
  }
  return { native, binary, installed };
}
