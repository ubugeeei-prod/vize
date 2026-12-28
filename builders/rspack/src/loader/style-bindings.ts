import { sources, type Compiler, type LoaderContext } from "@rspack/core";
import { parseSfc } from "@vizejs/native";
import path from "node:path";
import { splitStyleSrc, escapeStyleEnd } from "../shared/style-src.ts";
import type { MappedModule } from "../shared/source-map.ts";
import type { VizeSfcLoaderOptions } from "../types/index.ts";

/**
 * Give native setup generation the bindings from external styles. Keep the
 * authored src on the block so CSS, imports and URLs still load from that file.
 */
export async function collectStyleBindings(
  loader: LoaderContext<VizeSfcLoaderOptions>,
  source: MappedModule,
  sourceMap: boolean,
): Promise<void> {
  const filename = loader.resourcePath;
  const { styles } = parseSfc(source.code, { filename, includeAttrs: true });
  const bytes = Buffer.from(source.code);
  const options: Parameters<Compiler["resolverFactory"]["get"]>[1] = { dependencyType: "esm" };
  const resolveStyle = loader.getResolve(options);
  // Apply edits backwards. Parser ranges are byte offsets in the unedited SFC.
  for (const { attrs, loc } of styles.reverse()) {
    const src = attrs?.find((attr) => attr.name === "src")?.value;
    if (!src) continue;
    const { request } = splitStyleSrc(src);
    const file = await resolveStyle(path.dirname(filename), request);
    if (!file || !path.isAbsolute(file)) continue;
    loader.addDependency(file);
    const css = await new Promise<string>((resolve, reject) => {
      loader.fs.readFile(file, (error, content) => {
        if (error) reject(error);
        else resolve(content?.toString() ?? "");
      });
    });
    if (!css.includes("v-bind(")) continue;

    if (sourceMap && !source.map) {
      source.map = new sources.OriginalSource(source.code, filename).map({ columns: true });
    }
    const start = bytes.subarray(0, loc.tagStart).toString().length;
    const end = bytes.subarray(0, loc.tagEnd).toString().length;
    const open = bytes
      .subarray(loc.tagStart, loc.start)
      .toString()
      .replace(/\/\s*>$/, ">");
    source.replace(start, end, `${open}${escapeStyleEnd(css)}</style>`);
  }
}
