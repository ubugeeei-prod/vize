import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { V1_CASES } from "./support-matrix.ts";
import {
  compilerFilename,
  compilerFiveCaseConfiguration,
  compilerFiveCaseInputs,
  expectedCompilerFailure,
  VDOM_MODES,
  VDOM_TOPOLOGIES,
  type VdomSourceKind,
  type CompilerBackend,
} from "./compiler-five-case-plan.ts";
import { assertCompilerErrors } from "./compiler-five-case-runtime.ts";
import type { captureCompilerFiveCases } from "./compiler-five-case-worker.ts";
import { emptyJsxConsumerPacket } from "./compiler-five-case-jsx.ts";
import { sfcJsxFailureSite } from "./compiler-five-case-sfc-jsx.ts";
import { locateJsxErrors, locatedJsxFailure } from "./compiler-five-case-jsx-errors.ts";

export type CompilerPacket = Awaited<ReturnType<typeof captureCompilerFiveCases>>;
export type CompilerOracle = Pick<CompilerPacket, "schema" | "versions" | "observations">;

export function fileSha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

interface FixtureManifest {
  schema: string;
  sourceKind?: VdomSourceKind;
  backend?: CompilerBackend;
  files: Record<string, string>;
  oracle: { path: string; sha256: string };
  baseline: { version: string; source: string; tag: string; nativeSha256: string };
}

export function readCompilerOracle(
  root: string,
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
) {
  const configuration = compilerFiveCaseConfiguration(sourceKind, backend);
  const directory = path.join(root, configuration.fixture);
  const manifestFile = path.join(directory, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as FixtureManifest;
  assert.equal(manifest.schema, configuration.fixtureSchema);
  assert.equal(manifest.backend ?? "vdom", backend, "closed fixture renderer");
  assert.equal(manifest.sourceKind ?? "sfc-js", sourceKind, "closed fixture source language");
  assert.equal(manifest.baseline.version, configuration.baselineVersion);
  assert.match(manifest.baseline.source, /^[0-9a-f]{40}$/u);
  assert.match(manifest.baseline.tag, /^[0-9a-f]{40}$/u);
  assert.match(manifest.baseline.nativeSha256, /^[0-9a-f]{64}$/u);
  assert.deepEqual(Object.keys(manifest.files).toSorted(), [
    "boundary.vue.txt",
    "positive.vue.txt",
    "runtime/package-lock.json",
    "runtime/package.json",
  ]);
  for (const [file, expected] of Object.entries(manifest.files))
    assert.equal(fileSha256(path.join(directory, file)), expected, `fixture custody: ${file}`);
  assert.equal(manifest.oracle.path, "oracle.json");
  const oracleFile = path.join(directory, manifest.oracle.path);
  assert.equal(fileSha256(oracleFile), manifest.oracle.sha256, "closed whole-packet oracle");
  const captured = JSON.parse(readFileSync(oracleFile, "utf8")) as CompilerOracle;
  const oracle = locateJsxErrors(captured);
  assertCompilerObservations(root, oracle, sourceKind, backend);
  return {
    manifest,
    oracle,
    fixtureSha256: createHash("sha256").update(readFileSync(manifestFile)).digest("hex"),
  };
}

/** Check independently specified runtime, diagnostic and topology laws before any golden comparison. */
export function assertCompilerObservations(
  root: string,
  packet: CompilerOracle,
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
  bun = false,
): void {
  const configuration = compilerFiveCaseConfiguration(sourceKind, backend);
  assert.equal(packet.schema, configuration.observationSchema);
  assert.deepEqual(packet.versions, {
    compiler: configuration.vapor ? "3.6.0-rc.19" : "3.5.35",
    vue: configuration.vapor ? "3.6.0-rc.19" : "3.5.42",
    happyDom: "21.0.4",
    ...(configuration.vapor ? { compilerVapor: "3.6.0-rc.19" } : {}),
    ...(configuration.jsx
      ? configuration.vapor
        ? { vueJsxVapor: "3.2.26" }
        : { babel: "7.29.0", vueJsx: "2.0.1", syntaxTypescript: "7.28.6" }
      : {}),
  });
  const ids = VDOM_TOPOLOGIES.flatMap((topology) =>
    V1_CASES.flatMap((kind) => VDOM_MODES.map((mode) => `${topology}/${kind}/${mode}`)),
  );
  assert.deepEqual(
    packet.observations.map(({ id }) => id),
    ids,
    "all thirty ordered attempts",
  );
  for (const row of packet.observations) {
    const topology = VDOM_TOPOLOGIES.find((value) => value === row.topology);
    assert.ok(topology);
    const inputs = compilerFiveCaseInputs(root, topology, sourceKind, backend);
    const expectedSource =
      row.case === "negative"
        ? inputs.negative
        : row.case === "boundary"
          ? inputs.boundary
          : row.case === "malformed-edit"
            ? inputs.malformed
            : inputs.positive;
    assert.equal(row.filename, compilerFilename(topology));
    assert.equal(row.source, expectedSource, `${row.id}: whole authored input`);
    assert.deepEqual(row.filesystem, {
      symlink: topology === "symlink",
      resolved: topology === "symlink" ? "target/Probe.vue" : row.filename,
    });
    assert.deepEqual(
      row.inputEdit,
      row.case === "malformed-edit"
        ? inputs.malformedEdit
        : row.case === "repair"
          ? inputs.repairEdit
          : null,
    );
    assert.equal(row.nativeFailure, null, `${row.id}: unexpected native exception`);
    assert.ok(row.native, `${row.id}: actual native result`);
    // Script-only JSX is parsed by the product JSX pass after SFC assembly.
    const vaporJsx = configuration.vapor && configuration.jsx;
    if (vaporJsx) {
      assert.deepEqual(row.native.errors, []);
      assert.deepEqual(row.native.warnings, []);
      assert.equal(row.native.errorDetails, undefined);
    } else assertCompilerErrors(row.source, row.case, row.native, backend);
    if (configuration.vapor) {
      assert.deepEqual(
        row.nativeOptions,
        {
          filename: row.filename,
          sourceMap: true,
          templateSourceMap: true,
          inlineTemplate: true,
          isProd: row.mode === "production",
          vapor: true,
        },
        "actual Vapor compiler request",
      );
    } else assert.equal(row.nativeOptions, undefined, "VDOM oracle remains unchanged");
    assert.ok(row.authoredProbe && typeof row.authoredProbe === "object");
    assert.deepEqual(
      Object.keys(row.authoredProbe),
      ["value"],
      `${row.id}: bidirectional authored mapping`,
    );
    assert.equal(row.reference.errors.length > 0, expectedCompilerFailure(row.case));
    if (configuration.jsx) {
      assert.ok(row.jsx, `${row.id}: actual JSX consumer observations`);
      if (expectedCompilerFailure(row.case) && !vaporJsx)
        assert.deepEqual(row.jsx, emptyJsxConsumerPacket(), `${row.id}: SFC refusal precedes JSX`);
      else {
        assert.equal(row.jsx.referenceFailure, null);
        assert.deepEqual(row.jsx.nativeMessages, []);
        assert.equal(row.jsx.nativeSfcCalls.length, 1, "one actual product SFC compile");
        const sfc = row.jsx.nativeSfcCalls[0]!;
        assert.equal(sfc.source, row.source);
        assert.equal(sfc.failure, null);
        assert.ok(sfc.result?.map);
        assert.deepEqual(sfc.result.errors, []);
        assert.deepEqual(sfc.result.warnings, []);
        assert.equal(row.jsx.compiledModule?.code, sfc.result.code);
        assert.equal(row.jsx.compiledModule?.map, sfc.result.map);
        assert.deepEqual(row.jsx.assemblyOptions, {
          isProduction: row.mode === "production",
          isDev: false,
          ssr: false,
          extractCss: false,
          customElement: false,
          filePath: row.filename,
        });
        assert.ok(row.jsx.assembledModule?.map);
        assert.match(
          row.jsx.assembledModule.code,
          vaporJsx && expectedCompilerFailure(row.case)
            ? /export default \(\) =>/u
            : /const _sfc_main =/u,
        );
        const exported = vaporJsx
          ? /\n_sfc_main\.__vapor = true\nexport default _sfc_main$/u
          : /export default _sfc_main;/u;
        assert.match(row.jsx.assembledModule.code, exported);
        // A refusal compiles the authored script once more to find its place.
        const refused = expectedCompilerFailure(row.case);
        assert.equal(row.jsx.nativeCalls.length, refused ? 2 : 1, "actual native JSX calls");
        const call = row.jsx.nativeCalls[0]!;
        if (vaporJsx) {
          assert.equal(sfc.options?.vapor, true);
          assert.equal(call.source, row.jsx.assembledModule.code.replace(exported, ""));
        } else assert.match(call.source, /<span>\{count.value\}<\/span>/u);
        assert.deepEqual(call.options, {
          filename: row.filename,
          lang: sourceKind === "sfc-tsx" ? "tsx" : "jsx",
          jsxMode: backend,
          jsxCompat: "native",
          vapor: configuration.vapor,
          sourceMap: true,
        });
        assert.equal(call.failure, null);
        assert.ok(call.result);
        if (vaporJsx && expectedCompilerFailure(row.case)) {
          const negative = row.case === "negative";
          const message = negative
            ? "Expected corresponding JSX closing tag for 'span'."
            : "Unexpected token";
          const lang = sourceKind.slice(4);
          if (!negative) {
            assert.ok(call.result.map);
            const map = JSON.parse(call.result.map);
            assert.equal(map.file, "module." + lang);
            assert.deepEqual(map.sources, [map.file]);
            assert.deepEqual(map.sourcesContent, [call.source]);
            assert.ok(map.mappings.length > 0);
          }
          assert.deepEqual(call.result, {
            code: negative ? "" : call.source,
            ...(!negative ? { map: call.result.map } : {}),
            errors: [message],
            errorDetails: call.result.errorDetails,
            warnings: [],
            scopedStyles: [],
          });
          const located = locatedJsxFailure(row, call);
          assert.deepEqual(call.result.errorDetails, located.errorDetails);
          assert.deepEqual(row.jsx.nativeCalls[1], located.authoredCall);
          assert.equal(row.reference.errors.length, 1);
          assert.equal(
            (row.reference.errors[0] as { reasonCode: string }).reasonCode,
            negative ? "MissingClosingTagElement" : "UnexpectedToken",
          );
          assert.equal(row.reference.code, null);
          assert.deepEqual(row.jsx.nativeFailure, {
            ...(bun ? bunVaporJsxError(root, row.jsx.nativeFailure) : {}),
            ...located.failure,
          });
          assert.equal(row.jsx.nativeModule, null);
          assert.equal(row.jsx.referenceModule, null);
          assert.equal(row.jsx.nativeProbe, null);
          assert.equal(row.nativeRuntime, null);
          assert.equal(row.referenceRuntime, null);
          continue;
        }
        assert.equal(row.jsx.nativeFailure, null);
        assert.deepEqual(call.result.errors, []);
        assert.deepEqual(call.result.warnings, []);
        assert.deepEqual(call.result.scopedStyles, []);
        assert.ok(call.result.map);
        assert.ok(row.jsx.nativeModule?.code && row.jsx.nativeModule.map);
        assert.match(row.jsx.nativeModule.code, /const _sfc_main =/u);
        assert.match(row.jsx.nativeModule.code, exported);
        assert.ok(row.jsx.referenceModule?.code && row.jsx.referenceModule.map);
        assert.ok(row.jsx.nativeProbe && typeof row.jsx.nativeProbe === "object");
        assert.deepEqual(Object.keys(row.jsx.nativeProbe), ["value"], "final authored mapping");
      }
    } else assert.equal(row.jsx, undefined, "non-JSX oracle remains unchanged");
    if (expectedCompilerFailure(row.case)) {
      assert.equal(row.nativeRuntime, null);
      assert.equal(row.referenceRuntime, null);
    } else {
      const title = row.case === "boundary" ? ' title="雪🌸"' : "";
      const child = (value: number) =>
        configuration.jsx ? `<span>${value}</span>${value}` : String(value);
      const expected = {
        mounted: `<button${title}>${child(1)}</button>`,
        clicked: `<button${title}>${child(2)}</button>`,
        unmounted: "",
        warnings: [],
        error: null,
      };
      assert.deepEqual(row.nativeRuntime, expected, `${row.id}: native lifecycle`);
      assert.deepEqual(row.referenceRuntime, expected, `${row.id}: independent Vue lifecycle`);
    }
  }
}

function bunVaporJsxError(root: string, observed: unknown) {
  const site = sfcJsxFailureSite(root);
  // Bun also reports the line in its own transpiled text. That text only drops
  // lines, and any edit to the plugin moves it, so bound it instead of pinning it.
  assert.ok(observed && typeof observed === "object" && "originalLine" in observed);
  const { originalLine } = observed;
  assert.ok(typeof originalLine === "number" && Number.isInteger(originalLine));
  assert.ok(originalLine >= 1 && originalLine <= site.line, "Bun's transpiled line");
  return { ...site, originalLine, originalColumn: 34 };
}

// JavaScriptCore attaches these engine coordinates in addition to Vue's
// authored loc. Pin them on the expected side and retain the full raw errors.
export function bunCompilerOracle(
  root: string,
  kind: VdomSourceKind,
  oracle: CompilerOracle,
  backend: CompilerBackend = "vdom",
  observed?: CompilerOracle,
) {
  const { fixture, jsx, vapor } = compilerFiveCaseConfiguration(kind, backend);
  const expected = structuredClone(oracle);
  const sourceURL = path.join(
    root,
    fixture,
    "runtime/node_modules/@vue/compiler-core/dist/compiler-core.cjs.js",
  );
  for (const [index, row] of expected.observations.entries()) {
    if (vapor && jsx && row.jsx) {
      const failure = row.jsx.nativeFailure;
      if (failure && typeof failure === "object") {
        const actual = observed?.observations[index]?.jsx?.nativeFailure ?? { originalLine: 1 };
        Object.assign(failure, bunVaporJsxError(root, actual));
      }
      if (row.jsx.referenceModule) {
        // Bun loads the identical runtime via an explicit package import.
        const reference = row.jsx.referenceModule;
        assert.equal(reference.code.split('from "/vue-jsx-vapor/vapor"').length, 2);
        reference.code = reference.code.replace(
          'from "/vue-jsx-vapor/vapor"',
          'from "vue-jsx-vapor/vapor"',
        );
      }
    }
    for (const error of row.reference.errors) {
      assert.ok(error && typeof error === "object" && "loc" in error);
      Object.assign(
        error,
        vapor
          ? jsx
            ? {
                sourceURL: path.join(
                  root,
                  fixture,
                  "runtime/node_modules/@babel/parser/lib/index.js",
                ),
                originalLine: 1019,
                originalColumn: 32,
                line: 369,
                column: 23,
              }
            : { sourceURL, originalLine: 1535, originalColumn: 99, line: 1678, column: 20 }
          : jsx
            ? { line: 0, column: 0 }
            : { sourceURL, originalLine: 1200, originalColumn: 99, line: 1378, column: 21 },
      );
    }
  }
  return expected;
}

export function assertCompilerOracle(
  root: string,
  packet: CompilerPacket,
  oracle: CompilerOracle,
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
): void {
  assert.equal(packet.sourceKind, sourceKind, "actual observed source language");
  assert.equal(packet.backend ?? "vdom", backend, "actual observed renderer");
  assertCompilerObservations(root, packet, sourceKind, backend, !!packet.environment.bun);
  assert.deepEqual(
    { schema: packet.schema, versions: packet.versions, observations: packet.observations },
    packet.environment.bun ? bunCompilerOracle(root, sourceKind, oracle, backend, packet) : oracle,
    "complete compiler packet changed",
  );
}
