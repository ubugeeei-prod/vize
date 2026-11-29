import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { nativeCompiler, nativeSfcPlugin } from "./compiler.js";
import type { CompiledNativeSource } from "./compiler-source.js";

/** Installed-project build options; no checkout or source-image override is required. */
export interface NativeApplicationBuildOptions {
  /** Application project directory. @default process.cwd() */
  readonly root?: string;
  /** Entry module importing the application's canonical SFC. @default "src/main.ts" */
  readonly entry?: string;
  /** App-owned directory for index.html and application.js. @default "ios/Resources" */
  readonly output?: string;
}

/** Actual application output and the normal installed compiler's identity. */
export interface NativeApplicationBuildResult {
  readonly output: string;
  readonly bytes: number;
  readonly gzipBytes: number;
  readonly sha256: string;
  readonly compilerBuildToken: string;
  readonly sources: readonly CompiledNativeSource[];
}

/** Builds a self-contained classic bundle with installed package APIs and app-owned resources. */
export async function buildNativeApplication(
  options: NativeApplicationBuildOptions = {},
): Promise<NativeApplicationBuildResult> {
  const { build } = await import("vite-plus");
  const root = realpathSync(path.resolve(options.root ?? process.cwd()));
  const entry = path.resolve(root, options.entry ?? "src/main.ts");
  const output = path.resolve(root, options.output ?? "ios/Resources");
  const native = nativeCompiler();
  const compilerBuildToken = native.getNativeBuildToken();
  if (typeof compilerBuildToken !== "string" || !/^[0-9a-f]{32}$/.test(compilerBuildToken))
    throw new Error("The installed native compiler must provide its build invocation token.");
  const sources = new Map<string, CompiledNativeSource>();
  const previous = process.env.NODE_ENV;
  let result;
  try {
    result = await build({
      configFile: false,
      root,
      mode: "production",
      logLevel: "warn",
      define: {
        "process.env.NODE_ENV": JSON.stringify("production"),
        __VUE_OPTIONS_API__: "false",
        __VUE_PROD_DEVTOOLS__: "false",
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
      },
      plugins: [nativeSfcPlugin(root, native, sources)],
      build: {
        target: "es2022",
        minify: true,
        sourcemap: false,
        write: false,
        emptyOutDir: false,
        lib: {
          entry,
          name: "VizeNativeApplication",
          formats: ["iife"],
          fileName: () => "application.js",
        },
      },
    });
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
  const builds = Array.isArray(result) ? result : [result];
  const emitted = builds[0];
  if (builds.length !== 1 || !emitted || !("output" in emitted))
    throw new Error("Expected one native application build.");
  const chunks = emitted.output.filter((item) => item.type === "chunk");
  const chunk = chunks[0];
  if (
    emitted.output.length !== 1 ||
    chunks.length !== 1 ||
    !chunk ||
    chunk.imports.length ||
    chunk.dynamicImports.length
  )
    throw new Error("A native application requires one offline bundle without external chunks.");
  if (sources.size === 0)
    throw new Error("A native application requires at least one canonical SFC.");
  const bytes = Buffer.byteLength(chunk.code);
  const gzipBytes = gzipSync(chunk.code, { level: 9 }).byteLength;
  if (gzipBytes > 64 * 1024)
    throw new Error("The native application exceeds the 64 KiB gzip qualification budget.");
  const index = readFileSync(new URL("../resources/index.html", import.meta.url), "utf8");
  mkdirSync(output, { recursive: true });
  writeFileSync(path.join(output, "application.js"), chunk.code);
  writeFileSync(path.join(output, "index.html"), index);
  return {
    output,
    bytes,
    gzipBytes,
    sha256: createHash("sha256").update(chunk.code).digest("hex"),
    compilerBuildToken,
    sources: [...sources.values()].sort((left, right) => left.file.localeCompare(right.file)),
  };
}
