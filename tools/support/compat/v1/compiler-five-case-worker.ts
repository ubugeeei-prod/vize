import assert from "node:assert/strict";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  lstatSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import path from "node:path";

import type { SfcCompileOptionsNapi, SfcCompileResultNapi } from "../../../../npm/native/index.js";
import { isEntrypoint } from "../../command-runtime.ts";
import type { V1Case } from "./support-matrix.ts";
import {
  compilerFilename,
  compilerFiveCaseConfiguration,
  compilerFiveCaseInputs,
  editInput,
  VDOM_MODES,
  VDOM_TOPOLOGIES,
  type InputEdit,
  type VdomSourceKind,
  type CompilerBackend,
} from "./compiler-five-case-plan.ts";
import {
  compilerDiagnostic,
  compilerRuntime,
  type RuntimePacket,
} from "./compiler-five-case-runtime.ts";
import {
  compilerJsxConsumer,
  emptyJsxConsumerPacket,
  type JsxConsumerPacket,
} from "./compiler-five-case-jsx.ts";

export interface CompilerObservation {
  id: string;
  topology: string;
  case: V1Case;
  mode: string;
  filename: string;
  source: string;
  filesystem: { symlink: boolean; resolved: string };
  inputEdit: InputEdit | null;
  native: SfcCompileResultNapi | null;
  nativeFailure: unknown;
  reference: { code: string | null; errors: unknown[] };
  authoredProbe: unknown;
  nativeRuntime: RuntimePacket | null;
  referenceRuntime: RuntimePacket | null;
  jsx?: JsxConsumerPacket;
  nativeOptions?: SfcCompileOptionsNapi;
}

export async function captureCompilerFiveCases(
  root: string,
  nativeDirectory: string,
  output: string,
  sourceKind: VdomSourceKind = "sfc-js",
  backend: CompilerBackend = "vdom",
) {
  const configuration = compilerFiveCaseConfiguration(sourceKind, backend);
  mkdirSync(output, { recursive: true });
  const require = createRequire(path.join(nativeDirectory, "package.json"));
  const native = require("./index.js") as typeof import("../../../../npm/native/index.js");
  const images = Object.keys(require.cache).filter(
    (file) => file.endsWith(".node") && path.basename(file).startsWith("vize-vitrine."),
  );
  assert.equal(images.length, 1, "exactly one actual compiler image must be loaded");
  const image = realpathSync(images[0]!);
  const nativeIdentity = {
    path: image,
    sha256: createHash("sha256").update(readFileSync(image)).digest("hex"),
    token: native.getNativeBuildToken(),
  };
  const report = process.report.getReport() as { header: { glibcVersionRuntime?: string } };
  const environment = {
    node: process.version,
    ...(process.versions.bun ? { bun: process.versions.bun } : {}),
    platform: process.platform,
    architecture: process.arch,
    glibc: report.header.glibcVersionRuntime ?? null,
  };
  const exceptionStacks: string[] = [];
  const runtime = await compilerRuntime(
    path.join(root, configuration.fixture, "runtime"),
    path.join(output, "modules"),
    exceptionStacks,
    backend,
  );
  const jsxConsumer = configuration.jsx
    ? await compilerJsxConsumer(
        root,
        nativeDirectory,
        native,
        path.join(root, configuration.fixture, "runtime"),
        exceptionStacks,
      )
    : null;
  const inputRoot = path.join(output, "inputs");
  const modules = path.join(output, "modules");
  mkdirSync(modules, { recursive: true });
  const observations: CompilerObservation[] = [];
  try {
    for (const topology of VDOM_TOPOLOGIES) {
      const filename = compilerFilename(topology);
      const input = path.join(inputRoot, filename);
      mkdirSync(path.dirname(input), { recursive: true });
      if (topology === "symlink") {
        const target = path.join(inputRoot, "target/Probe.vue");
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, "");
        symlinkSync("../target/Probe.vue", input);
      }
      const inputs = compilerFiveCaseInputs(root, topology, sourceKind, backend);
      const write = (source: string) => writeFileSync(input, source);
      const read = () => readFileSync(input, "utf8");
      async function observe(kind: V1Case, inputEdit: InputEdit | null = null) {
        const source = read();
        const filesystem = {
          symlink: lstatSync(input).isSymbolicLink(),
          resolved: path.relative(inputRoot, realpathSync(input)).split(path.sep).join("/"),
        };
        assert.equal(filesystem.symlink, topology === "symlink");
        assert.equal(source.includes("\r\n"), topology === "crlf");
        for (const mode of VDOM_MODES) {
          let result: SfcCompileResultNapi | null = null;
          let nativeFailure: unknown = null;
          const options: SfcCompileOptionsNapi = {
            filename,
            sourceMap: true,
            templateSourceMap: true,
            inlineTemplate: true,
            isProd: mode === "production",
            ...(configuration.vapor ? { vapor: true } : {}),
          };
          const nativeOptions = configuration.vapor ? structuredClone(options) : null;
          try {
            result = native.compileSfc(source, options);
          } catch (error) {
            nativeFailure = compilerDiagnostic(error, exceptionStacks);
          }
          let authoredProbe: unknown = null;
          if (result) {
            try {
              authoredProbe = { value: runtime.sourceMap(source, filename, result) };
            } catch (error) {
              authoredProbe = { error: compilerDiagnostic(error, exceptionStacks) };
            }
          }
          const reference = runtime.reference(source, filename, mode === "production");
          const id = `${topology}/${kind}/${mode}`;
          let nativeRuntime: RuntimePacket | null = null;
          let referenceRuntime: RuntimePacket | null = null;
          const stem = path.join(modules, id.replaceAll("/", "-"));
          const jsx = jsxConsumer ? emptyJsxConsumerPacket() : null;
          if (result && result.errors.length === 0) {
            if (jsx && jsxConsumer) {
              jsxConsumer.lowerNative(jsx, filename, sourceKind, source, mode === "production");
              if (jsx.nativeModule) {
                try {
                  jsx.nativeProbe = {
                    value: runtime.sourceMap(source, filename, {
                      code: jsx.nativeModule.code,
                      map: JSON.stringify(jsx.nativeModule.map),
                    }),
                  };
                } catch (error) {
                  jsx.nativeProbe = { error: compilerDiagnostic(error, exceptionStacks) };
                }
                nativeRuntime = await runtime.mount(jsx.nativeModule.code, `${stem}-native.mjs`);
              }
            } else nativeRuntime = await runtime.mount(result.code, `${stem}-native.mjs`);
          }
          if (reference.code !== null && reference.errors.length === 0) {
            if (jsx && jsxConsumer) {
              jsxConsumer.lowerReference(jsx, filename, sourceKind, reference.code);
              if (jsx.referenceModule)
                referenceRuntime = await runtime.mount(
                  jsx.referenceModule.code,
                  `${stem}-vue.${configuration.referenceExtension}`,
                );
            } else
              referenceRuntime = await runtime.mount(
                reference.code,
                `${stem}-vue.${configuration.referenceExtension}`,
              );
          }
          observations.push({
            id,
            topology,
            case: kind,
            mode,
            filename,
            source,
            filesystem,
            inputEdit,
            native: result,
            nativeFailure,
            reference,
            authoredProbe,
            nativeRuntime,
            referenceRuntime,
            ...(jsx ? { jsx } : {}),
            ...(nativeOptions ? { nativeOptions } : {}),
          });
        }
      }
      write(inputs.positive);
      await observe("positive");
      write(inputs.negative);
      await observe("negative");
      write(inputs.boundary);
      await observe("boundary");
      write(inputs.positive);
      write(editInput(read(), inputs.malformedEdit));
      assert.equal(read(), inputs.malformed);
      await observe("malformed-edit", inputs.malformedEdit);
      // Repair the actual malformed file; do not replace it with a fresh fixture.
      write(editInput(read(), inputs.repairEdit));
      assert.equal(read(), inputs.positive);
      await observe("repair", inputs.repairEdit);
    }
    assert.equal(observations.length, 30);
    return {
      schema: configuration.observationSchema,
      sourceKind,
      ...(configuration.vapor ? { backend } : {}),
      versions: { ...runtime.versions, ...jsxConsumer?.versions },
      nativeIdentity,
      environment,
      exceptionStacks,
      observations,
    };
  } finally {
    jsxConsumer?.close();
    runtime.close();
  }
}

if (isEntrypoint(import.meta.url)) {
  const [root, nativeDirectory, output, kind = "sfc-js", target = "vdom"] = process.argv.slice(2);
  assert.ok(root && nativeDirectory && output);
  const configuration = compilerFiveCaseConfiguration(kind, target);
  const packet = await captureCompilerFiveCases(
    root,
    nativeDirectory,
    output,
    configuration.sourceKind,
    configuration.backend,
  );
  writeFileSync(path.join(output, "packet.json"), `${JSON.stringify(packet, null, 2)}\n`);
  console.log(`Captured ${packet.observations.length} actual compiler observations`);
}
