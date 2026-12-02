/** Verify actual carrier tables against emitted ASTs; never invent aliases. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import type {
  FrontendRoute,
  ImportPacket,
  ReferenceCase,
  NeutralUseGroup,
} from "./jsx-frontend-neutral-use-cases.ts";
import { sourceHash } from "./jsx-frontend-neutral-use-cases.ts";

const require = createRequire(new URL("../jsx-vapor-oracle/package.json", import.meta.url));
const { parse } = require("@babel/parser") as {
  parse(
    code: string,
    options: { sourceType: "module" },
  ): {
    program: {
      body: {
        type: string;
        source?: { value: string };
        specifiers?: {
          type: string;
          imported: { type: string; name?: string; value?: string };
          local: { name: string };
        }[];
      }[];
    };
  };
};
export function moduleImports(code: string) {
  return parse(code, { sourceType: "module" })
    .program.body.filter((node) => node.type === "ImportDeclaration")
    .flatMap((node) => {
      assert.ok(node.source && node.specifiers);
      return node.specifiers.map((specifier) => {
        assert.equal(specifier.type, "ImportSpecifier");
        const exported =
          specifier.imported.type === "Identifier"
            ? specifier.imported.name
            : specifier.imported.value;
        assert.equal(typeof exported, "string");
        return { module: node.source!.value, export: exported, alias: specifier.local.name };
      });
    });
}
export function carrierPrefix(packet: ImportPacket) {
  assert.deepEqual(packet.runtime, { kind: "module", name: "vue" });
  return packet.imports.length === 0
    ? ""
    : `import { ${packet.imports.map((row) => `${row.export} as ${row.alias}`).join(", ")} } from ${JSON.stringify(packet.runtime.name)}\n`;
}
function sourceMap(raw: string | null, source: string) {
  assert.equal(typeof raw, "string", "mapped route must have an actual composed map");
  const map = JSON.parse(raw!);
  assert.equal(map.version, 3);
  assert.deepEqual(
    map.sourcesContent,
    [source],
    "complete original source bytes, including CR/entity spelling",
  );
  assert.equal(map.sources.length, 1);
  assert.equal(typeof map.mappings, "string");
  assert.notEqual(map.mappings, "");
}
export function validateFrontendRoute(
  route: FrontendRoute,
  group: NeutralUseGroup,
  reference: ReferenceCase,
) {
  assert.deepEqual(
    Object.keys(route).sort(),
    [
      "group",
      "id",
      "source",
      "sourceSha256",
      "mapped",
      "code",
      "map",
      "diagnostics",
      "components",
      "domRuntimeImports",
      "panic",
    ].sort(),
  );
  assert.equal(route.group, group.id);
  assert.equal(route.id, reference.id);
  assert.equal(route.source, reference.source);
  assert.equal(route.sourceSha256, sourceHash(reference.source));
  assert.equal(route.panic, null);
  assert.deepEqual(route.diagnostics, [], "no valid original source may acquire a refusal");
  assert.notEqual(route.components.length, 0);
  assert.equal(
    route.domRuntimeImports.length,
    route.components.length,
    "every root must carry actual imports",
  );
  const imports: ReturnType<typeof moduleImports> = [];
  const seen = new Set<string>();
  for (const [index, packet] of route.domRuntimeImports.entries()) {
    assert.equal(packet.rootIndex, index);
    const prefix = Buffer.from(carrierPrefix(packet));
    assert.equal(packet.preambleImportsLen, prefix.length);
    assert.deepEqual(
      Buffer.from(route.components[index]!.preamble).subarray(0, prefix.length),
      prefix,
    );
    assert.deepEqual(
      moduleImports(route.components[index]!.preamble),
      packet.imports.map((row) => ({ module: packet.runtime.name, ...row })),
    );
    for (const row of packet.imports) {
      assert.deepEqual(Object.keys(row).sort(), ["alias", "export"]);
      const key = JSON.stringify([packet.runtime.name, row.export, row.alias]);
      if (!seen.has(key)) {
        seen.add(key);
        imports.push({ module: packet.runtime.name, ...row });
      }
    }
    if (route.mapped) sourceMap(route.components[index]!.map, reference.source);
    else assert.equal(route.components[index]!.map, null);
  }
  assert.deepEqual(
    moduleImports(route.code),
    imports,
    "actual ordered import union must match the emitted module",
  );
  if (route.mapped) sourceMap(route.map, reference.source);
  else assert.equal(route.map, null);
}
export function sameRouteWithMap(unmapped: FrontendRoute, mapped: FrontendRoute) {
  assert.equal(unmapped.mapped, false);
  assert.equal(mapped.mapped, true);
  for (const key of ["group", "id", "source", "sourceSha256", "code", "panic"] as const)
    assert.equal(mapped[key], unmapped[key]);
  assert.deepEqual(mapped.diagnostics, unmapped.diagnostics);
  assert.deepEqual(mapped.domRuntimeImports, unmapped.domRuntimeImports);
  assert.deepEqual(
    mapped.components.map(({ code, preamble }) => ({ code, preamble })),
    unmapped.components.map(({ code, preamble }) => ({ code, preamble })),
  );
}
