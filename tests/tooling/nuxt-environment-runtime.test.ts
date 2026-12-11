import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  assertEnvironmentManifest,
  assertEnvironmentRuntime,
} from "../../tools/support/compat/nuxt/environment-api-browser.mjs";
import {
  parseSourceBindingCustody,
  relocateNuxtSourceFixtures,
} from "../../tools/support/compat/nuxt/source-binding.ts";

type Chunk = {
  file: string;
  src?: string;
  isEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  [key: string]: unknown;
};
function manifest(): Record<string, Chunk> {
  return {
    entry: {
      file: "entry.js",
      isEntry: true,
      dynamicImports: ["pages/index.vue", "pages/about.vue"],
      opaque: ["雪🌸", 7],
    },
    "pages/index.vue": { file: "home.js", src: "pages/index.vue" },
    "pages/about.vue": { file: "about.js", src: "pages/about.vue", imports: ["shared"] },
    shared: { file: "shared.js" },
  };
}

test("the complete finalized manifest owns every physical asset and HTML entry", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-environment-manifest-"));
  try {
    fs.mkdirSync(path.join(directory, "_nuxt"));
    for (const file of ["entry.js", "home.js", "about.js", "shared.js"])
      fs.writeFileSync(path.join(directory, "_nuxt", file), `// ${file}\n`);
    const html = '<script src="/_nuxt/entry.js" type="module"></script>';
    for (const page of ["index.html", "200.html", "404.html"])
      fs.writeFileSync(path.join(directory, page), html);
    const expected = manifest();
    const before = JSON.stringify(expected);
    const graph = assertEnvironmentManifest(expected, directory);
    assert.equal(graph.manifest, expected, "opaque manifest fields must not be projected away");
    assert.equal(JSON.stringify(expected), before);
    assert.equal(graph.entryPath, "/_nuxt/entry.js");
    assert.equal(graph.assets.length, 4);
    for (const mutate of [
      (value: Record<string, Chunk>) => {
        value.entry!.isEntry = false;
      },
      (value: Record<string, Chunk>) => {
        value.shared!.isEntry = true;
      },
      (value: Record<string, Chunk>) => {
        value.entry!.imports = ["foreign"];
      },
      (value: Record<string, Chunk>) => {
        value.shared!.file = "missing.js";
      },
      (value: Record<string, Chunk>) => {
        value.shared!.file = "../outside.js";
      },
      (value: Record<string, Chunk>) => {
        value["pages/about.vue"]!.src = "pages/about.vue?vue&vize";
      },
    ]) {
      const changed = manifest();
      mutate(changed);
      assert.throws(() => assertEnvironmentManifest(changed, directory));
    }
    fs.writeFileSync(path.join(directory, "404.html"), html.replace("entry.js", "home.js"));
    assert.throws(
      () => assertEnvironmentManifest(manifest(), directory),
      /belong to the final manifest/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function healthyRuntime() {
  return {
    errors: [] as string[],
    consoleErrors: [] as string[],
    failed: [] as unknown[],
    responses: [{ status: 200 }],
    home: { greeting: "generated", href: "/about" },
    clientAbout: { about: "about", witness: "kept" },
    back: { greeting: "generated" },
    directAbout: { about: "about" },
  };
}

test("runtime qualification rejects missing or throwing entries, wrong content and lost client navigation", () => {
  assertEnvironmentRuntime(healthyRuntime());
  const mutations: Array<(packet: ReturnType<typeof healthyRuntime>) => void> = [
    (packet) => {
      packet.errors.push("vize-environment-entry-control");
    },
    (packet) => {
      packet.consoleErrors.push("application failed");
    },
    (packet) => {
      packet.failed.push({ url: "/_nuxt/entry.js" });
    },
    (packet) => {
      packet.responses[0]!.status = 404;
    },
    (packet) => {
      packet.home.greeting = "";
    },
    (packet) => {
      packet.clientAbout.witness = "lost";
    },
    (packet) => {
      packet.back.greeting = "stale";
    },
    (packet) => {
      packet.directAbout.about = "";
    },
  ];
  for (const mutate of mutations) {
    const changed = healthyRuntime();
    mutate(changed);
    assert.throws(() => assertEnvironmentRuntime(changed));
  }
});

test("source custody admits byte-identical isolated copies and retains their authored origin", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vize-nuxt-relocation-"));
  const authored = path.join(directory, "authored");
  const runtime = path.join(directory, "runtime");
  const outside = path.join(directory, "outside");
  try {
    for (const root of [authored, runtime])
      fs.mkdirSync(path.join(root, "app"), { recursive: true });
    fs.mkdirSync(outside);
    const source = "<template>雪🌸</template>\r\n";
    const filename = path.join(authored, "app/Probe.vue");
    const copy = path.join(runtime, "app/Probe.vue");
    fs.writeFileSync(filename, source);
    fs.writeFileSync(copy, source);
    const fixtures = [{ filename, source }];
    const relocated = relocateNuxtSourceFixtures(fixtures, authored, runtime);
    assert.deepEqual(relocated, [
      { filename: fs.realpathSync(copy), source, authoredFilename: fs.realpathSync(filename) },
    ]);
    const parsed = parseSourceBindingCustody({
      schema: "vize.nuxt.source-binding",
      version: 1,
      source: { head: "a".repeat(40) },
      profile: "dev",
      features: [],
      binary: { path: "/source/native.node", sha256: "b".repeat(64) },
      calls: "/proof/calls.jsonl",
      fixtures: relocated,
    });
    assert.deepEqual(parsed.fixtures, relocated);
    assert.throws(
      () => relocateNuxtSourceFixtures(relocated, authored, runtime),
      /second relocation/,
    );
    fs.writeFileSync(copy, source.replace("\r\n", "\n"));
    assert.throws(
      () => relocateNuxtSourceFixtures(fixtures, authored, runtime),
      /every authored byte/,
    );
    fs.writeFileSync(copy, source);
    fs.writeFileSync(filename, source + " ");
    assert.throws(
      () => relocateNuxtSourceFixtures(fixtures, authored, runtime),
      /authored fixture changed/,
    );
    fs.writeFileSync(filename, source);
    assert.throws(() => relocateNuxtSourceFixtures(fixtures, outside, runtime));
    fs.writeFileSync(filename, Buffer.from([0xff]));
    fs.writeFileSync(copy, Buffer.from([0xfe]));
    assert.throws(
      () => relocateNuxtSourceFixtures([{ filename, source: "\uFFFD" }], authored, runtime),
      /every authored byte/,
      "different invalid UTF-8 bytes cannot become equal through string decoding",
    );
    fs.writeFileSync(filename, source);
    fs.writeFileSync(copy, source);
    fs.writeFileSync(path.join(outside, "Probe.vue"), source);
    fs.rmSync(path.join(runtime, "app"), { recursive: true });
    fs.symlinkSync(outside, path.join(runtime, "app"), "junction");
    assert.throws(
      () => relocateNuxtSourceFixtures(fixtures, authored, runtime),
      /inside the isolated workspace/,
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
