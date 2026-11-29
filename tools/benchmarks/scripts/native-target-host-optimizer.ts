/** Read the actual optimizer outputs through Vite's HTTP server, retaining every raw byte. */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import {
  retainBlob,
  vueImports,
  type AstNode,
  type OptimizerProof,
  type Parser,
} from "./native-target-host-identity.ts";

const prefix = "/node_modules/.vite/deps/";
function references(code: string, parse: Parser): string[] {
  const values: string[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const node = value as AstNode;
    if (
      [
        "ImportDeclaration",
        "ExportNamedDeclaration",
        "ExportAllDeclaration",
        "ImportExpression",
      ].includes(node.type) &&
      node.source
    ) {
      assert.equal(
        typeof node.source.value,
        "string",
        "optimizer imports must have static payload bindings",
      );
      values.push(node.source.value as string);
    }
    if (node.type === "NewExpression") {
      const callee = node.callee as AstNode | undefined;
      const args = node.arguments as AstNode[] | undefined;
      if (callee?.type === "Identifier" && callee.name === "URL" && args?.length === 2) {
        const base = args[1];
        if (
          base?.type === "MemberExpression" &&
          (base.object as AstNode | undefined)?.type === "MetaProperty"
        ) {
          assert.equal(
            typeof args[0]?.value,
            "string",
            "optimizer assets must have static payload bindings",
          );
          values.push(args[0]!.value as string);
        }
      }
    }
    for (const entry of Object.values(node)) visit(entry);
  };
  visit(parse(code));
  const map = /(?:^|\n)\/\/[#@] sourceMappingURL=([^\r\n]+)\s*$/u.exec(code)?.[1];
  if (map && !map.startsWith("data:")) values.push(map.trim());
  return values;
}

export async function captureOptimizer(
  root: string,
  directory: string,
  origin: string,
  rows: Record<string, string[]>,
  parse: Parser,
  runtimeVue: () => unknown,
): Promise<OptimizerProof> {
  const start = performance.now(),
    cpu = process.cpuUsage();
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  assert.equal(new URL(origin).protocol, "http:");
  assert.equal(fs.realpathSync(root), root);
  const spans = Object.fromEntries(
    Object.entries(rows).map(([environment, codes]) => [
      environment,
      codes.map((code) => vueImports(code, parse, environment === "client")),
    ]),
  );
  const url = spans.client?.[0]?.[0]?.value;
  assert(url);
  const nonce = /^\/node_modules\/\.vite\/deps\/vue\.js\?v=([a-f0-9]{8})$/u.exec(url)?.[1];
  assert(nonce);
  for (const entry of spans.client ?? []) assert.equal(entry[0]?.value, url);
  const fetched = new Map<string, { bytes: Buffer; map: string | null }>();
  const request = async (requestUrl: string) => {
    const saved = fetched.get(requestUrl);
    if (saved) return saved;
    const response = await fetch(new URL(requestUrl, origin), {
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: { "Accept-Encoding": "identity" },
    });
    assert.equal(response.status, 200, `actual optimizer response: ${requestUrl}`);
    assert.equal(response.url, new URL(requestUrl, origin).href);
    const value = {
      bytes: Buffer.from(await response.arrayBuffer()),
      map: response.headers.get("SourceMap") ?? response.headers.get("X-SourceMap"),
    };
    fetched.set(requestUrl, value);
    return value;
  };
  // This is an extra real HTTP request, included in the complete child's CPU/wall.
  // Vite must finish and serve its optimizer before metadata or payloads can qualify.
  await request(url);
  const cache = path.join(root, "node_modules/.vite/deps");
  assert.equal(fs.realpathSync(cache), cache);
  const metadataBytes = fs.readFileSync(path.join(cache, "_metadata.json"));
  const metadata = JSON.parse(metadataBytes.toString("utf8")) as {
    browserHash: string;
    optimized: Record<string, { file: string }>;
    chunks: Record<string, { file: string }>;
  };
  assert.equal(metadata.optimized.vue?.file, "vue.js");
  const bindingBytes = Buffer.from(JSON.stringify(runtimeVue()));
  const binding = JSON.parse(bindingBytes.toString("utf8")) as {
    browserHash: string;
    file: string;
  };
  assert.equal(
    binding.browserHash,
    nonce,
    "actual live Vue metadata authenticates its import nonce",
  );
  assert.equal(binding.file, path.join(cache, "vue.js"));
  const files: string[] = [];
  const visit = (directory: string) => {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name),
        info = fs.lstatSync(file);
      assert(!info.isSymbolicLink(), "optimizer payload cannot escape through symlinks");
      if (info.isDirectory()) visit(file);
      else {
        assert(info.isFile());
        const relative = path.relative(cache, file).split(path.sep).join("/");
        if (relative !== "_metadata.json") files.push(relative);
      }
    }
  };
  visit(cache);
  files.sort();
  for (const entry of [...Object.values(metadata.optimized), ...Object.values(metadata.chunks)])
    assert(files.includes(entry.file), "all metadata payload bindings must exist");
  const payloads: OptimizerProof["files"] = [];
  for (const file of files) {
    assert(/^[a-zA-Z0-9_./-]+$/u.test(file) && !file.split("/").includes(".."));
    const requestUrl: string = prefix + file + (file.endsWith(".js") ? `?v=${nonce}` : "");
    const served = await request(requestUrl);
    const dependencies = file.endsWith(".js")
      ? references(served.bytes.toString("utf8"), parse)
      : [];
    if (served.map && !served.map.startsWith("data:")) dependencies.push(served.map);
    for (const dependency of dependencies) {
      const resolved: URL = new URL(dependency, new URL(requestUrl, origin));
      assert.equal(resolved.origin, new URL(origin).origin);
      assert(
        resolved.pathname.startsWith(prefix),
        "transitive optimizer payload remains inside the owned cache",
      );
      assert(resolved.search === "" || resolved.search === `?v=${nonce}`);
      assert.equal(resolved.hash, "");
      assert(
        files.includes(resolved.pathname.slice(prefix.length)),
        `retain transitive payload ${resolved.pathname}`,
      );
    }
    payloads.push({
      file,
      url: requestUrl,
      disk: retainBlob(directory, fs.readFileSync(path.join(cache, file))),
      served: retainBlob(directory, served.bytes),
    });
  }
  // Neither optimizer completion nor HTTP requests may silently rewrite the metadata.
  assert(metadataBytes.equals(fs.readFileSync(path.join(cache, "_metadata.json"))));
  const delta = process.cpuUsage(cpu);
  return {
    root,
    url,
    nonce,
    metadata: retainBlob(directory, metadataBytes),
    binding: retainBlob(directory, bindingBytes),
    files: payloads,
    spans,
    wallMs: performance.now() - start,
    processCpuMs: (delta.user + delta.system) / 1000,
  };
}
