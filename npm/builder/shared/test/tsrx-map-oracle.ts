/** Independent Node v3 consumer over real native/bundler output. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import { requireTsrxMap } from "../tsrx-map.ts";

export const mappedTsrxSource =
  "export function MapBadge({ text }: { text: string }) @{\r\n" +
  '  const label = "é日本😀" + text;\r\n' +
  '  <p data-label="é日本😀">{label}</p>\r\n' +
  "}\r\n";

function position(text: string, at: number): [number, number] {
  assert.ok(at >= 0, "the actual generated/authored marker exists");
  const prefix = text.slice(0, at);
  return [prefix.split("\n").length - 1, at - prefix.lastIndexOf("\n") - 1];
}

export function assertOriginalTsrxPoint(
  code: string,
  value: unknown,
  builder: "vite" | "rollup" | "esbuild" | "rspack",
): void {
  const evidence = process.env.VIZE_TSRX_MAP_EVIDENCE_DIR;
  if (evidence) {
    fs.mkdirSync(evidence, { recursive: true });
    fs.writeFileSync(path.join(evidence, `${builder}.js`), code, { flag: "wx" });
    fs.writeFileSync(
      path.join(evidence, `${builder}.map`),
      typeof value === "string" ? value : (JSON.stringify(value) ?? "undefined"),
      { flag: "wx" },
    );
    fs.writeFileSync(path.join(evidence, `${builder}.tsrx`), mappedTsrxSource, { flag: "wx" });
  }
  const map = requireTsrxMap(value, code);
  assert.ok(map.sourcesContent, "full original source content is retained");
  const contents = map.sourcesContent.map((content) => {
    assert.equal(typeof content, "string");
    assert.ok(content !== null);
    return content;
  });
  const sourceIndex = contents.indexOf(mappedTsrxSource);
  assert.ok(sourceIndex >= 0, "exact UTF-8/CRLF original TSRX content is in the bundle map");
  const source = map.sources[sourceIndex];
  assert.ok(source && /(?:^|\/)MapBadge\.tsrx$/.test(source));
  const consumer = new SourceMap({
    ...map,
    file: map.file ?? "bundle.js",
    sourceRoot: "",
    sourcesContent: contents,
  });
  const [line, column] = position(code, code.indexOf("__props.text"));
  const entry = consumer.findEntry(line, column);
  assert.ok("originalSource" in entry, "the actual generated prop read has a source anchor");
  assert.equal(entry.originalSource, source);
  assert.deepEqual(
    [entry.originalLine, entry.originalColumn],
    position(mappedTsrxSource, mappedTsrxSource.indexOf("text;")),
  );
}
