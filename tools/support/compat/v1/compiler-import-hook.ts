import assert from "node:assert/strict";
import {
  copyFileSync,
  readFileSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import * as modules from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Route imports in unmodified compiled modules to the exact fixture dependencies. */
export function pinCompilerImport(
  specifier: "vue" | "@vizejs/native" | "/vue-jsx-vapor/vapor",
  file: string,
  directory: string,
) {
  if (process.versions.bun) {
    // Bun does not support Node's module.registerHooks. Each capture has
    // its own output directory and process, including its module cache.
    if (specifier === "/vue-jsx-vapor/vapor") {
      // Resolve the JSX compiler's configured package import next to the
      // emitted module and share its Vue runtime. Keep the helper unmodified.
      const pkg = path.join(directory, "node_modules/vue-jsx-vapor");
      mkdirSync(pkg, { recursive: true });
      const entry = path.join(pkg, "vapor.js");
      copyFileSync(file, entry);
      const resolved = modules
        .createRequire(path.join(directory, "index.js"))
        .resolve("vue-jsx-vapor/vapor");
      assert.deepEqual(readFileSync(resolved), readFileSync(file));
      return;
    }
    if (specifier === "vue") {
      const pkg = path.join(directory, "node_modules", "vue");
      mkdirSync(pkg, { recursive: true });
      writeFileSync(
        path.join(pkg, "package.json"),
        JSON.stringify({ name: "vue", type: "module", main: "./index.js" }),
        { flag: "wx" },
      );
      symlinkSync(file, path.join(pkg, "index.js"), "file");
    }
    const resolved = modules.createRequire(path.join(directory, "index.js")).resolve(specifier);
    assert.equal(realpathSync(resolved), realpathSync(file));
    return;
  }
  return modules.registerHooks({
    resolve(request, context, next) {
      return request === specifier
        ? { url: pathToFileURL(file).href, shortCircuit: true }
        : next(request, context);
    },
  });
}
