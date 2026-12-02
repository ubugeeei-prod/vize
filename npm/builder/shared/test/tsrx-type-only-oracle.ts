/** Real native/module oracles precede the type-only module's legal tree shaking. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { composeTsrxMap } from "../tsrx-map-compose.ts";
import { readTsrxMapMappings, requireOriginalTsrxMap, requireTsrxMap } from "../tsrx-map.ts";
import type { CompileTsrxFn } from "../tsrx.ts";
import { stripTypeScript } from "../../unplugin/src/strip-types.ts";

export const typeOnlyTsrxSource = "type Only = { x: string };\r\n";
export const typeOnlyEntry = 'import "./OnlyTypes.tsrx"; export const kept = 42;\n';
type Builder = "vite" | "rollup" | "esbuild" | "rspack";

function save(builder: Builder, suffix: string, value: string): void {
  const evidence = process.env.VIZE_TSRX_MAP_EVIDENCE_DIR;
  if (!evidence) return;
  fs.mkdirSync(evidence, { recursive: true });
  fs.writeFileSync(path.join(evidence, `type-only-${builder}.${suffix}`), value, { flag: "wx" });
}

export async function assertTypeOnlyModuleMaps(
  compileTsrx: CompileTsrxFn,
  filename: string,
  builder: Builder,
): Promise<void> {
  save(builder, "tsrx", typeOnlyTsrxSource);
  for (const eraseTypes of [false, true]) {
    const options = { filename, target: "dom" as const, eraseTypes };
    const plain = compileTsrx(typeOnlyTsrxSource, { ...options, sourceMap: false });
    const native = compileTsrx(typeOnlyTsrxSource, { ...options, sourceMap: true });
    save(builder, `native-${eraseTypes}.json`, JSON.stringify({ plain, native }));
    assert.deepEqual(plain.errors, []);
    assert.deepEqual(native.errors, []);
    assert.equal(typeof native.code, "string");
    assert.ok(typeof native.code === "string" && typeof native.map === "string");
    assert.equal(native.code, plain.code, "requested maps preserve actual native output bytes");
    const map = requireOriginalTsrxMap(native.map, filename, typeOnlyTsrxSource, native.code);
    if (eraseTypes) {
      assert.ok(
        readTsrxMapMappings(map, native.code).every((line) =>
          line.every((segment) => segment.length === 1),
        ),
      );
    } else {
      const stripped = await stripTypeScript(filename, native.code, true);
      save(builder, "strip.json", JSON.stringify(stripped));
      const moduleMap = composeTsrxMap(filename, { code: native.code, map: native.map }, stripped);
      save(builder, "module.js", stripped.code);
      save(builder, "module.map", JSON.stringify(moduleMap));
      assert.deepEqual(moduleMap.sourcesContent, [typeOnlyTsrxSource]);
      assert.ok(
        readTsrxMapMappings(moduleMap, stripped.code).every((line) =>
          line.every((segment) => segment.length === 1),
        ),
      );
    }
  }
}

export async function assertTypeOnlyBundle(
  root: string,
  code: string,
  value: unknown,
  builder: Builder,
  vueRuntime: string,
): Promise<void> {
  save(builder, "bundle.js", code);
  save(
    builder,
    "bundle.map",
    typeof value === "string" ? value : (JSON.stringify(value) ?? "undefined"),
  );
  requireTsrxMap(value, code);
  // A final bundle may prune OnlyTypes and its source entirely; the entry must still run.
  const runtime = code.replace(
    /((?:from|import)\s*)["']vue["']/g,
    (_match: string, prefix: string) => prefix + JSON.stringify(pathToFileURL(vueRuntime).href),
  );
  const file = path.join(root, "type-only-result.mjs");
  fs.writeFileSync(file, runtime);
  const executed: unknown = await import(pathToFileURL(file).href);
  assert.ok(executed && typeof executed === "object" && "kept" in executed);
  assert.equal(executed.kept, 42);
}
