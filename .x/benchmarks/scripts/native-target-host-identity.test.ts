import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  retainBlob,
  sameBytes,
  sameDevIdentity,
  vueImports,
  type DevIdentity,
  type Parser,
} from "./native-target-host-identity.ts";

function fixture(directory: string, nonce: string): DevIdentity {
  const url = `/node_modules/.vite/deps/vue.js?v=${nonce}`;
  // The authored lookalike is deliberately before the real import. Production
  // gets these AST positions from pinned Rolldown; the public control exercises it.
  const code = `const authored="/node_modules/.vite/deps/vue.js?v=aaaaaaaa";\nimport { ref } from "${url}";\nexport const value=ref(1);`;
  const start = code.indexOf(`"${url}"`, code.indexOf("import {"));
  const parser: Parser = () => ({
    type: "Program",
    body: [
      {
        type: "ImportDeclaration",
        source: {
          type: "Literal",
          value: url,
          start,
          end: start + url.length + 2,
        },
      },
    ],
  });
  const payload = (bytes: string) => retainBlob(directory, Buffer.from(bytes));
  return {
    snapshots: { initial: { client: [code], ssr: ["export const ssr=1;"] } },
    optimizer: {
      initial: {
        root: "/owned/consumer",
        url,
        nonce,
        metadata: payload(
          JSON.stringify({
            hash: "stable",
            configHash: "config",
            lockfileHash: "lock",
            browserHash: "stable-disk-hash",
            optimized: {
              vue: {
                src: "../../vue/dist/vue.runtime.esm-bundler.js",
                file: "vue.js",
                fileHash: "file",
                needsInterop: false,
              },
            },
            chunks: {},
          }),
        ),
        binding: payload(
          JSON.stringify({
            browserHash: nonce,
            file: "/owned/consumer/node_modules/.vite/deps/vue.js",
            src: "/owned/consumer/node_modules/vue/dist/vue.runtime.esm-bundler.js",
            fileHash: "file",
            needsInterop: false,
          }),
        ),
        files: ["chunk.js", "logo.svg", "vue.js", "vue.js.map"].map((file) => ({
          file,
          url: `/node_modules/.vite/deps/${file}` + (file.endsWith(".js") ? `?v=${nonce}` : ""),
          disk: payload(`complete ${file}`),
          served: payload(`complete served ${file}`),
        })),
        spans: { client: [vueImports(code, parser, true)], ssr: [[]] },
        wallMs: 1,
        processCpuMs: 1,
      },
    },
  };
}

void test("different authenticated optimizer nonces preserve all payload bytes and authored text", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-optimizer-identity-"));
  try {
    const a = path.join(root, "a"),
      b = path.join(root, "b");
    const actual = fixture(a, "1234abcd"),
      expected = fixture(b, "8765fedc");
    assert.notEqual(actual.snapshots.initial!.client![0], expected.snapshots.initial!.client![0]);
    sameDevIdentity(actual, expected, a, b, "positive");
    assert(
      actual.snapshots.initial!.client![0]!.includes(
        'authored="/node_modules/.vite/deps/vue.js?v=aaaaaaaa"',
      ),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("changed complete code, authored lookalikes, metadata, maps/assets and served payloads fail", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-optimizer-negative-"));
  try {
    for (const mutation of [
      "code",
      "client-code",
      "authored",
      "metadata",
      "binding",
      "disk",
      "served",
      "map",
      "missing",
      "nonce",
      "query",
    ]) {
      const a = path.join(root, mutation, "a"),
        b = path.join(root, mutation, "b");
      const actual = fixture(a, "1234abcd"),
        expected = fixture(b, "8765fedc");
      const proof = actual.optimizer.initial!;
      if (mutation === "code") actual.snapshots.initial!.ssr![0] += "// changed";
      if (mutation === "client-code")
        actual.snapshots.initial!.client![0] += "\n// changed HMR metadata";
      if (mutation === "authored")
        actual.snapshots.initial!.client![0] = actual.snapshots.initial!.client![0]!.replace(
          "v=aaaaaaaa",
          "v=bbbbbbbb",
        );
      if (mutation === "metadata") {
        const raw = JSON.parse(fs.readFileSync(path.join(a, proof.metadata.blob), "utf8"));
        raw.configHash = "changed";
        proof.metadata = retainBlob(a, Buffer.from(JSON.stringify(raw)));
      }
      if (mutation === "binding") {
        const raw = JSON.parse(fs.readFileSync(path.join(a, proof.binding.blob), "utf8"));
        raw.needsInterop = true;
        proof.binding = retainBlob(a, Buffer.from(JSON.stringify(raw)));
      }
      if (mutation === "disk" || mutation === "served" || mutation === "map")
        proof.files.find(
          (file) =>
            file.file ===
            (mutation === "disk" ? "logo.svg" : mutation === "map" ? "vue.js.map" : "vue.js"),
        )![mutation === "disk" ? "disk" : "served"] = retainBlob(
          a,
          Buffer.from("changed actual payload"),
        );
      if (mutation === "missing") proof.files.pop();
      if (mutation === "nonce") proof.nonce = "ffffffff";
      if (mutation === "query")
        actual.snapshots.initial!.client![0] = actual.snapshots.initial!.client![0]!.replace(
          proof.url,
          proof.url + "&other=1",
        );
      assert.throws(() => sameDevIdentity(actual, expected, a, b, mutation));
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

void test("unknown optimizer imports and fake source spans cannot authorize normalization", () => {
  const url = "/node_modules/.vite/deps/vue.js?v=1234abcd&other=1";
  const code = `import "${url}";`;
  const parser: Parser = () => ({
    type: "Program",
    body: [
      {
        type: "ImportDeclaration",
        source: {
          type: "Literal",
          value: url,
          start: 7,
          end: code.length - 1,
        },
      },
    ],
  });
  assert.throws(() => vueImports(code, parser, true));
  assert.throws(() =>
    vueImports('const authored="lookalike";', () => ({ type: "Program", body: [] }), true),
  );
});

void test("large output mismatches produce bounded hashes and first offsets, without Myers diffs", () => {
  assert.throws(
    () => sameBytes("x".repeat(1 << 20), "x".repeat((1 << 20) - 1) + "y", "phase/client/Item0.vue"),
    (error: Error) => {
      assert(error.message.length < 600);
      assert(error.message.includes('"firstOffset":1048575'));
      assert(error.message.includes("actualSHA256"));
      return true;
    },
  );
});
