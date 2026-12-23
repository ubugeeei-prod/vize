/**
 * Every Vize command that starts a JavaScript runtime, on a machine with Bun
 * and without Node.js. Each case also runs with only Node.js, and both answers
 * must be equal.
 *
 * VIZE_BUN_HOST_EXECUTABLE is the Bun under test and VIZE_BUN_HOST_BINARIES the
 * folder with the source-built `vize` and `vize-lsp`. A missing one is an error.
 * Run `npm ci --ignore-scripts` in this folder first.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";

const modules = path.join(import.meta.dirname, "node_modules");
const suffix = process.platform === "win32" ? ".exe" : "";
let work: string;
let vize: string;
let vizeLsp: string;
const runtimes = { node: "", bun: "" };
type Runtime = keyof typeof runtimes;

function required(name: string): string {
  const value = process.env[name];
  assert.ok(value && path.isAbsolute(value), `${name} must be an absolute path`);
  assert.ok(fs.existsSync(value), `${name} does not exist: ${value}`);
  return value;
}

before(() => {
  const bun = fs.realpathSync(required("VIZE_BUN_HOST_EXECUTABLE"));
  const binaries = required("VIZE_BUN_HOST_BINARIES");
  vize = path.join(binaries, `vize${suffix}`);
  vizeLsp = path.join(binaries, `vize-lsp${suffix}`);
  work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vize-bun-only-")));
  for (const [name, program] of [
    ["node", process.execPath],
    ["bun", bun],
  ] as const) {
    runtimes[name] = path.join(work, `path-${name}`);
    fs.mkdirSync(runtimes[name]);
    fs.symlinkSync(program, path.join(runtimes[name], name + suffix));
  }
  const version = execFileSync(path.join(runtimes.bun, `bun${suffix}`), ["--version"], {
    encoding: "utf8",
  });
  console.log(`Bun ${version.trim()}, Node ${process.version}`);
});

after(() => fs.rmSync(work, { recursive: true, force: true }));

function environment(runtime: Runtime | "none"): NodeJS.ProcessEnv {
  const directory = runtime === "none" ? path.join(work, "no-runtime") : runtimes[runtime];
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: directory, NO_COLOR: "1" };
  for (const name of ["NODE", "NODE_OPTIONS", "NODE_PATH", "VIZE_NODE", "npm_node_execpath"]) {
    delete env[name];
  }
  return env;
}

function run(cwd: string, runtime: Runtime | "none", args: string[]) {
  const result = spawnSync(vize, args, {
    cwd,
    encoding: "utf8",
    env: environment(runtime),
    timeout: 60_000,
  });
  assert.equal(result.error, undefined);
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function project(name: string, files: Record<string, string>, packages: string[] = []): string {
  const directory = path.join(work, name);
  const all = { "package.json": '{ "type": "module" }\n', ...files };
  for (const [file, text] of Object.entries(all)) {
    const target = path.join(directory, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  fs.mkdirSync(path.join(directory, "node_modules"), { recursive: true });
  for (const name of packages) {
    const target = path.join(directory, "node_modules", name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.symlinkSync(fs.realpathSync(path.join(modules, name)), target, "junction");
  }
  return directory;
}

const RULE = "vue/require-v-for-key";
const COMPONENT = `<script setup lang="ts">
const items = [1];
</script>

<template>
  <p v-for="item in items">{{ item }}</p>
</template>
`;

function configFiles(extra = ""): Record<string, string> {
  return {
    "vite.config.ts": `import { level } from "./config/shared.ts";
import { base } from "config-package";
const root: string = base;
${extra}
export default { base: root, vue: { linter: { rules: { "${RULE}": level } } } };
`,
    "config/shared.ts": 'export { level } from "./level.ts";\n',
    "config/level.ts": 'export const level: string = "error";\n',
    "node_modules/config-package/package.json":
      '{ "name": "config-package", "type": "module", "main": "index.js" }\n',
    "node_modules/config-package/index.js": 'export const base = "/";\n',
    "App.vue": COMPONENT,
  };
}

function lintedRules(directory: string, runtime: Runtime): string[] {
  const { stdout, stderr } = run(directory, runtime, ["lint", "--format", "json", "App.vue"]);
  const start = stdout.indexOf("[");
  assert.notEqual(start, -1, stdout + stderr);
  const files = JSON.parse(stdout.slice(start)) as {
    messages: { ruleId: string }[];
  }[];
  return files.flatMap((file) => file.messages.map((message) => message.ruleId));
}

for (const [label, packages] of [
  ["without Vite", []],
  ["with Vite", ["vite"]],
] as const) {
  test(`a TypeScript Vite config loads ${label}`, () => {
    const directory = project(`config-${label.replace(" ", "-")}`, configFiles(), [...packages]);
    const node = lintedRules(directory, "node");
    assert.ok(node.includes(RULE), "the control must report the configured rule");
    assert.deepEqual(lintedRules(directory, "bun"), node);

    // No stored answer may survive an edit two imports away from the config.
    fs.writeFileSync(path.join(directory, "config/level.ts"), 'export const level = "off";\n');
    assert.equal(lintedRules(directory, "bun").includes(RULE), false);
  });
}

test("a config that keeps a timer running still ends", () => {
  const directory = project("config-timer", configFiles("setInterval(() => {}, 1_000);"));
  assert.ok(lintedRules(directory, "bun").includes(RULE));
});

test("a config error keeps its own message", () => {
  const directory = project("config-error", configFiles('throw new Error("authored reason");'));
  for (const runtime of ["node", "bun"] as const) {
    const { status, stderr } = run(directory, runtime, ["lint", "App.vue"]);
    assert.equal(status, 2, stderr);
    assert.match(stderr, /vite\.config\.ts/u);
    assert.match(stderr, /authored reason/u);
  }
});

test("a config import that is not installed is an error, not a download", () => {
  const files = configFiles();
  // Bun would download `is-odd` here, where no node_modules directory exists.
  files["vite.config.ts"] = 'import "is-odd";\nexport default {};\n';
  const directory = project("config-missing", files);
  fs.rmSync(path.join(directory, "node_modules"), { recursive: true });
  const { status, stderr } = run(directory, "bun", ["lint", "App.vue"]);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /is-odd/u);
});

test("a machine without Node.js and Bun is told what is missing", () => {
  const directory = project("no-runtime-project", configFiles());
  const { status, stderr } = run(directory, "none", ["lint", "App.vue"]);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /vite\.config\.ts: Node\.js or Bun was not found/u);
});

test("the project's Sass compiles styles", () => {
  const directory = project(
    "styles",
    {
      "src/A.vue": `<template><p class="x">a</p></template>
<style lang="scss">
$tone: red;
.x { .y { color: $tone; } }
</style>
`,
    },
    ["sass"],
  );
  const outputs = (["node", "bun"] as const).map((runtime) => {
    const output = path.join(directory, `dist-${runtime}`);
    const args = ["build", "src", "--format", "json", "-o", output];
    const { status, stderr } = run(directory, runtime, args);
    assert.equal(status, 0, stderr);
    const files = fs.readdirSync(output, { recursive: true }).map(String).sort();
    return files
      .filter((file) => fs.statSync(path.join(output, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(output, file), "utf8")]);
  });
  assert.match(JSON.stringify(outputs[0]), /\.x \.y \{/u);
  assert.deepEqual(outputs[1], outputs[0]);
});

test("the Tailwind rules read the project's design system", () => {
  const rule = "ecosystem/tailwind-no-unknown-classes";
  const pinned = path.resolve(
    import.meta.dirname,
    "../_fixtures/differential/linter/tailwind-bun-runtime",
  );
  const read = (file: string) => fs.readFileSync(path.join(pinned, `${file}.txt`), "utf8");
  const directory = project(
    "tailwind",
    {
      "vite.config.ts": read("vite.config.ts"),
      "src/app.css": read("app.css"),
      "App.vue": read("App.vue"),
    },
    ["tailwindcss", "@tailwindcss/node"],
  );
  const node = lintedRules(directory, "node");
  assert.ok(node.includes(rule), "the control must report the unknown class");
  assert.deepEqual(lintedRules(directory, "bun"), node);
});

test("the language server reads the config", async () => {
  const directory = project("editor", configFiles());
  const node = await editorCodes(directory, "node");
  assert.ok(node.includes(RULE), "the control must report the configured rule");
  assert.deepEqual(await editorCodes(directory, "bun"), node);
});

/** Codes of the last diagnostics published for `App.vue`. */
async function editorCodes(directory: string, runtime: Runtime): Promise<string[]> {
  const file = path.join(directory, "App.vue");
  const uri = pathToFileURL(file).href;
  const server = spawn(vizeLsp, [], {
    cwd: directory,
    env: environment(runtime),
    stdio: ["pipe", "pipe", "ignore"],
  });
  const send = (message: object) => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    server.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  let buffered = Buffer.alloc(0);
  try {
    return await new Promise<string[]>((resolve, reject) => {
      const limit = setTimeout(
        () => reject(new Error(`no "${RULE}" from the language server`)),
        60_000,
      );
      server.once("error", reject);
      server.once("exit", (code) => reject(new Error(`the language server exited: ${code}`)));
      server.stdout.on("data", (chunk: Buffer) => {
        buffered = Buffer.concat([buffered, chunk]);
        for (;;) {
          const header = buffered.indexOf("\r\n\r\n");
          if (header < 0) return;
          const length = Number(
            /Content-Length: (\d+)/iu.exec(buffered.toString("utf8", 0, header))?.[1],
          );
          if (buffered.length < header + 4 + length) return;
          const message = JSON.parse(buffered.toString("utf8", header + 4, header + 4 + length));
          buffered = buffered.subarray(header + 4 + length);
          if (message.id === 1 && message.result) {
            send({ method: "initialized", params: {} });
            const document = { uri, languageId: "vue", version: 1, text: COMPONENT };
            send({ method: "textDocument/didOpen", params: { textDocument: document } });
          } else if (message.method && message.id !== undefined) {
            const items = message.params?.items as unknown[] | undefined;
            send({ id: message.id, result: items ? items.map(() => null) : null });
          } else if (message.method === "textDocument/publishDiagnostics") {
            const rows = message.params.diagnostics as { code?: unknown }[];
            const codes = rows.map((row) => String(row.code));
            if (codes.includes(RULE)) {
              clearTimeout(limit);
              resolve(codes);
            }
          }
        }
      });
      const rootUri = pathToFileURL(directory).href;
      send({
        id: 1,
        method: "initialize",
        params: {
          processId: null,
          rootUri,
          workspaceFolders: [{ uri: rootUri, name: "project" }],
          capabilities: {},
          initializationOptions: { editor: true, lint: true, typecheck: false },
        },
      });
    });
  } finally {
    server.removeAllListeners("exit");
    server.kill("SIGKILL");
  }
}
