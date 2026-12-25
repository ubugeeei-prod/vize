/** Real client/SSR requests and watcher-driven edits; fresh post-hook events gate each phase. */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hash } from "./native-target-host-common.ts";
import { awaitWatcherReady, type PinnedWatcher } from "./native-target-host-watch.ts";
import { sameValue, type OptimizerProof, type Parser } from "./native-target-host-identity.ts";
import { captureOptimizer } from "./native-target-host-optimizer.ts";

interface RequestResult {
  code: string;
  map?: unknown;
}
interface ModuleEntry {
  file: string | null;
  id: string | null;
  url: string;
  transformResult: RequestResult | null;
}
interface Environment {
  depsOptimizer?: { metadata: { optimized: Record<string, unknown> } };
  transformRequest(url: string): Promise<RequestResult | null>;
  moduleGraph: {
    getModuleByUrl(url: string): Promise<ModuleEntry | undefined>;
  };
}
interface Server {
  environments: Record<string, Environment>;
  config: { root: string };
  httpServer: { address(): { address: string; port: number } | string | null };
  watcher: PinnedWatcher & {
    on(event: "all", listener: (event: string, file: string) => void): unknown;
  };
  listen(): Promise<unknown>;
  close(): Promise<unknown>;
}
interface Vite {
  createServer(options: Record<string, unknown>): Promise<Server>;
}
interface HookEvent {
  file: string;
  environment: string;
  timestamp: number;
  sha256: string;
}
interface Waiter {
  file: string;
  cursor: number;
  environments: Set<string>;
  sha256: string;
  done(): void;
}

const root = fs.realpathSync(process.cwd());
const output = process.argv[2];
assert(output);
const count = Number(process.env.NATIVE_TARGET_COMPONENTS);
assert(Number.isSafeInteger(count) && count > 0);
const require = createRequire(path.join(root, "package.json"));
const vite = (await import(pathToFileURL(require.resolve("vite")).href)) as Vite;
const { parseAst } = (await import(pathToFileURL(require.resolve("rolldown/parseAst")).href)) as {
  parseAst: Parser;
};
assert.equal(typeof vite.createServer, "function");
const events: HookEvent[] = [],
  waiters = new Set<Waiter>();
const phases: Record<string, unknown> = {};
const snapshots: Record<string, Record<string, string[]>> = {};
const optimizer: Record<string, OptimizerProof> = {};
const identityDirectory = path.join(path.dirname(output), path.basename(output) + ".identity");
const bindings: Record<string, unknown>[] = [],
  rawEvents: Record<string, unknown>[] = [];
let complete = false;
const phase = (name: string) =>
  Reflect.set(globalThis, Symbol.for("vize.native-target-host.phase"), name);
let server: Server | undefined;

function afterHooks(file: string, cursor: number, sha256: string, deadline: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => {
        waiters.delete(waiter);
        reject(
          new Error(
            `no complete fresh hot-update wave for ${file}: ${JSON.stringify(events.slice(cursor))}`,
          ),
        );
      },
      Math.max(0, deadline - performance.now()),
    );
    const waiter: Waiter = {
      file,
      cursor,
      environments: new Set(Object.keys(server!.environments)),
      sha256,
      done() {
        clearTimeout(timer);
        waiters.delete(waiter);
        resolve();
      },
    };
    waiters.add(waiter);
  });
}

const postHook = {
  name: "native-target-host-fresh-wave",
  enforce: "post",
  hotUpdate: {
    order: "post",
    handler(
      this: { environment?: { name?: string } },
      context: { file: string; timestamp: number },
    ) {
      events.push({
        file: fs.realpathSync(context.file),
        environment: this.environment?.name ?? "",
        timestamp: context.timestamp,
        sha256: hash(fs.readFileSync(context.file)),
      });
      for (const waiter of waiters) {
        const seen = new Set(
          events
            .slice(waiter.cursor)
            .filter((event) => event.file === waiter.file && event.sha256 === waiter.sha256)
            .map((event) => event.environment),
        );
        if ([...waiter.environments].every((name) => seen.has(name))) waiter.done();
      }
    },
  },
};

/** Request the public SFC URLs; the installed plugin owns virtual-module routing. */
async function modules(): Promise<Record<string, string[]>> {
  assert(server);
  const result: Record<string, string[]> = {};
  for (const name of ["client", "ssr"]) {
    const environment: Environment | undefined = server.environments[name];
    assert(environment);
    const rows: (RequestResult | null)[] = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        environment.transformRequest(`/src/components/Item${i}.vue`),
      ),
    );
    result[name] = rows.map((row, index) => {
      assert(row && row.code.length > 0, `${name} Item${index} returns a complete module`);
      return row.code;
    });
    const url = "/src/components/Item0.vue";
    const entry: ModuleEntry | undefined = await environment.moduleGraph.getModuleByUrl(url);
    assert(entry?.file);
    assert.equal(fs.realpathSync(entry.file), component);
    assert.equal(entry.transformResult?.code, result[name]![0]);
    bindings.push({
      phase: Reflect.get(globalThis, Symbol.for("vize.native-target-host.phase")),
      environment: name,
      requestedUrl: url,
      resolvedUrl: entry.url,
      id: entry.id,
      file: fs.realpathSync(entry.file),
      root: server.config.root,
      sourceSha256: hash(fs.readFileSync(component)),
      servedSha256: hash(result[name]![0]!),
    });
  }
  return result;
}
function fingerprints(rows: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(rows).map(([name, values]) => [name, values.map(hash)]));
}
async function capture(name: string, rows: Record<string, string[]>): Promise<void> {
  assert(server);
  const address = server.httpServer.address();
  assert(address && typeof address !== "string" && address.address === "127.0.0.1");
  optimizer[name] = await captureOptimizer(
    root,
    identityDirectory,
    `http://127.0.0.1:${address.port}`,
    rows,
    parseAst,
    () => {
      const value = server!.environments.client?.depsOptimizer?.metadata.optimized.vue;
      assert(value, "pinned Vite live Vue optimizer metadata is required");
      return value;
    },
  );
}
async function edit(name: string, file: string, text: string): Promise<Record<string, string[]>> {
  assert(server);
  const absolute = fs.realpathSync(file),
    deadline = performance.now() + 30_000;
  const beforeReadiness = performance.now();
  const readiness = await awaitWatcherReady(server.watcher, absolute, deadline);
  const beforeSha256 = hash(fs.readFileSync(absolute)),
    expectedSha256 = hash(text),
    cursor = events.length;
  const done = afterHooks(absolute, cursor, expectedSha256, deadline);
  phase(name);
  const start = performance.now();
  fs.writeFileSync(absolute, text);
  assert.equal(hash(fs.readFileSync(absolute)), expectedSha256);
  await done;
  const rows = await modules();
  phases[name] = {
    wallMs: performance.now() - start,
    wallScope: "file-write to fresh served modules; excludes separately recorded readiness",
    withReadinessWallMs: performance.now() - beforeReadiness,
    events: events.slice(cursor),
    output: fingerprints(rows),
    readiness,
    beforeSha256,
    writtenSha256: expectedSha256,
  };
  snapshots[name] = rows;
  await capture(name, rows);
  return rows;
}

const component = path.join(root, "src/components/Item0.vue"),
  types = path.join(root, "src/types.ts");
const componentBefore = fs.readFileSync(component, "utf8"),
  typesBefore = fs.readFileSync(types, "utf8");
try {
  phase("start");
  const start = performance.now();
  server = await vite.createServer({
    root,
    server: { host: "127.0.0.1", port: 0 },
    plugins: [postHook],
  });
  await server.listen();
  assert.equal(fs.realpathSync(server.config.root), root);
  server.watcher.on("all", (event, file) => {
    rawEvents.push({
      event,
      file,
      phase: Reflect.get(globalThis, Symbol.for("vize.native-target-host.phase")),
      sha256:
        fs.existsSync(file) && fs.statSync(file).isFile() ? hash(fs.readFileSync(file)) : null,
    });
  });
  phases.start = { wallMs: performance.now() - start };
  assert(server.environments.client && server.environments.ssr);
  phase("initial");
  const first = performance.now();
  const initial = await modules();
  phases.initial = { wallMs: performance.now() - first, output: fingerprints(initial) };
  snapshots.initial = initial;
  await capture("initial", initial);
  const marker = "TARGET_HOST_TEMPLATE_FRESH";
  const changed = componentBefore.replace("{{ props.label }}", `{{ props.label }} ${marker}`);
  assert.notEqual(changed, componentBefore);
  const single = await edit("component-edit", component, changed);
  for (const name of ["client", "ssr"]) {
    assert(single[name]![0]!.includes(marker));
    sameValue(single[name]!.slice(1), initial[name]!.slice(1), `unchanged ${name} modules`);
  }
  const restored = await edit("component-restore", component, componentBefore);
  // A template edit and its restoration are template-only HMR waves. The
  // initial module intentionally advertised a full reload; retain and check
  // the complete state-specific payload rather than erasing this metadata.
  const expectedRestore = { ...initial, client: [...initial.client!] };
  const initialKind = '\n  _sfc_main.__hmrUpdateType = "full-reload";';
  assert.equal(expectedRestore.client[0]!.split(initialKind).length, 2);
  expectedRestore.client[0] = expectedRestore.client[0]!.replace(
    initialKind,
    '\n  _sfc_main.__hmrUpdateType = "template-only";',
  );
  sameValue(restored, expectedRestore, "complete template restoration");
  const field = "coldTargetWatchField";
  assert(!typesBefore.includes(field));
  const changedTypes = typesBefore.replace(
    "label: string;",
    `label: string;\n  ${field}?: number;`,
  );
  assert.notEqual(changedTypes, typesBefore);
  const retyped = await edit("type-edit", types, changedTypes);
  for (const name of ["client", "ssr"])
    assert.equal(retyped[name]!.filter((code) => code.includes(field)).length, count);
  const restoredTypes = await edit("type-restore", types, typesBefore);
  sameValue(restoredTypes, initial, "complete type restoration");
  complete = true;
} finally {
  if (server) await server.close();
  fs.writeFileSync(component, componentBefore);
  fs.writeFileSync(types, typesBefore);
  fs.writeFileSync(
    output,
    JSON.stringify({
      count,
      phases,
      snapshots,
      optimizer,
      optimizerDirectory: path.basename(identityDirectory),
      optimizerScope:
        "Every phase parses actual import positions and fetches complete optimizer JS/maps/assets via the real Vite HTTP server. Proof work is outside phase wallMs but INCLUDED in complete child wall/CPU; no subtraction. Raw served SFC bodies, metadata and optimizer payloads are retained.",
      bindings,
      rawEvents,
      events,
      complete,
      watcherContract:
        "pinned Vite8.4.0 Chokidar _readyEmitted/_throttled; observed only, never modified",
    }) + "\n",
  );
}
