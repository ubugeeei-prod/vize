import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite-plus";
import { hasNativeStyleRules } from "./native-style.js";

/** One canonical SFC compiled into an application or runtime package. */
export interface CompiledNativeSource {
  readonly file: string;
  readonly sha256: string;
}

type NativeCompiler = typeof import("@vizejs/native");

/** Loads the installed compiler through its normal package loader. */
export function nativeCompiler(): NativeCompiler {
  return createRequire(import.meta.url)("@vizejs/native") as NativeCompiler;
}

/** Uses the real SFC compiler and refuses unsupported CSS before any output is emitted. */
export function nativeSfcPlugin(
  root: string,
  compiler: NativeCompiler | (() => NativeCompiler),
  sources: Map<string, CompiledNativeSource>,
): Plugin {
  return {
    name: "vize-native-runtime:sfc",
    enforce: "pre",
    load(id) {
      if (!id.endsWith(".vue")) return undefined;
      const native = typeof compiler === "function" ? compiler() : compiler;
      const authored = readFileSync(id, "utf8");
      const logicalFile = path.relative(root, id).split(path.sep).join("/");
      const descriptor = native.parseSfc(authored, { filename: id, includeAttrs: true });
      if (
        !descriptor.template ||
        !descriptor.scriptSetup ||
        descriptor.script ||
        descriptor.styles.length !== 1
      )
        throw new Error(
          "Native components require canonical template, script setup, and style sections.",
        );
      if (descriptor.styles.some(({ content }) => hasNativeStyleRules(content)))
        throw new Error(
          "The native runtime supports typed primitive layout; native CSS is not implemented.",
        );
      const output = native.compileSfc(authored, {
        filename: id,
        sourceMap: false,
        customRenderer: true,
        customElements: ["native-view", "native-text", "native-button"],
        scopeId: `data-v-${createHash("sha256").update(logicalFile).digest("hex").slice(0, 12)}`,
        vapor: false,
        ssr: false,
        inlineTemplate: true,
        isProd: true,
        isTs: false,
      });
      if (output.errors.length || output.warnings.length)
        throw new Error(
          `Native SFC compilation failed: ${[...output.errors, ...output.warnings].join("\n")}`,
        );
      if (hasNativeStyleRules(output.css ?? ""))
        throw new Error("The native runtime cannot install generated CSS.");
      sources.set(id, {
        file: logicalFile,
        sha256: createHash("sha256").update(authored).digest("hex"),
      });
      return output.code;
    },
  };
}
