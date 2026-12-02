/** Reference-as-input controls exercise the harness, never the candidate compiler. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  neutralUseGroups,
  readNeutralUsePacket,
  sourceHash,
  supportedAliasExports,
  type FrontendInput,
  type FrontendRoute,
  type ImportPacket,
} from "./jsx-frontend-neutral-use-cases.ts";
import { carrierPrefix, moduleImports } from "./jsx-frontend-neutral-use-metadata.ts";
const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { transformSync } = require("@babel/core");
const jsx = require("@vue/babel-plugin-jsx");

export function referenceAsInput(): FrontendInput {
  const routes: FrontendRoute[] = [];
  for (const group of neutralUseGroups)
    for (const row of readNeutralUsePacket(group).cases) {
      const transformed = transformSync(row.source, {
        configFile: false,
        babelrc: false,
        sourceMaps: true,
        filename: `${row.id}.jsx`,
        sourceFileName: `${row.id}.jsx`,
        plugins: [[jsx.default ?? jsx, { optimize: false }]],
      });
      assert.equal(transformed.code, row.reference);
      assert.deepEqual(transformed.map.sourcesContent, [row.source]);
      // This synthetic control table comes from Babel's actual import AST, not
      // guessed canonical aliases; real candidate tables come only from Rust.
      const imports = moduleImports(row.reference).map(({ module, export: exported, alias }) => {
        assert.equal(module, "vue");
        assert.equal(typeof exported, "string");
        return { export: exported!, alias };
      });
      const packet: ImportPacket = {
        rootIndex: 0,
        runtime: { kind: "module", name: "vue" },
        imports,
        preambleImportsLen: 0,
      };
      const preamble = carrierPrefix(packet);
      packet.preambleImportsLen = Buffer.byteLength(preamble);
      for (const mapped of [false, true])
        routes.push({
          group: group.id,
          id: row.id,
          source: row.source,
          sourceSha256: sourceHash(row.source),
          mapped,
          code: row.reference,
          map: mapped ? JSON.stringify(transformed.map) : null,
          diagnostics: [],
          panic: null,
          components: [
            { code: row.reference, preamble, map: mapped ? JSON.stringify(transformed.map) : null },
          ],
          domRuntimeImports: [structuredClone(packet)],
        });
    }
  return {
    schema: "vize.jsx-frontend-neutral-uses/v1",
    kind: "reference-as-input",
    groups: neutralUseGroups,
    helperAliasExports: supportedAliasExports,
    routes,
  };
}
