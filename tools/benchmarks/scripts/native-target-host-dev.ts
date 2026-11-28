/** Real client/SSR requests and watcher-driven edits; fresh post-hook events gate each phase. */
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { hash } from "./native-target-host-common.ts";

interface RequestResult {
  code: string;
  map?: unknown;
}
interface Environment {
  transformRequest(url: string): Promise<RequestResult | null>;
}
interface Server {
  environments: Record<string, Environment>;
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
}
interface Waiter {
  file: string;
  cursor: number;
  environments: Set<string>;
  done(): void;
}

const root = fs.realpathSync(process.cwd());
const output = process.argv[2];
assert(output);
const count = Number(process.env.NATIVE_TARGET_COMPONENTS);
assert(Number.isSafeInteger(count) && count > 0);
const require = createRequire(path.join(root, "package.json"));
const vite = (await import(pathToFileURL(require.resolve("vite")).href)) as Vite;
assert.equal(typeof vite.createServer, "function");
const events: HookEvent[] = [],
  waiters = new Set<Waiter>();
const phases: Record<string, unknown> = {};
const snapshots: Record<string, Record<string, string[]>> = {};
let complete = false;
const phase = (name: string) =>
  Reflect.set(globalThis, Symbol.for("vize.native-target-host.phase"), name);
let server: Server | undefined;

function afterHooks(file: string, cursor: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiters.delete(waiter);
      reject(
        new Error(
          `no complete fresh hot-update wave for ${file}: ${JSON.stringify(events.slice(cursor))}`,
        ),
      );
    }, 30_000);
    const waiter: Waiter = {
      file,
      cursor,
      environments: new Set(Object.keys(server!.environments)),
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
      });
      for (const waiter of waiters) {
        const seen = new Set(
          events
            .slice(waiter.cursor)
            .filter((event) => event.file === waiter.file)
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
    const environment = server.environments[name];
    assert(environment);
    const rows = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        environment.transformRequest(`/src/components/Item${i}.vue`),
      ),
    );
    result[name] = rows.map((row, index) => {
      assert(row && row.code.length > 0, `${name} Item${index} returns a complete module`);
      return row.code;
    });
  }
  return result;
}
function fingerprints(rows: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(rows).map(([name, values]) => [name, values.map(hash)]));
}
async function edit(name: string, file: string, text: string): Promise<Record<string, string[]>> {
  const absolute = fs.realpathSync(file),
    cursor = events.length;
  const done = afterHooks(absolute, cursor);
  phase(name);
  const start = performance.now();
  fs.writeFileSync(absolute, text);
  await done;
  const rows = await modules();
  phases[name] = {
    wallMs: performance.now() - start,
    events: events.slice(cursor),
    output: fingerprints(rows),
  };
  snapshots[name] = rows;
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
  phases.start = { wallMs: performance.now() - start };
  assert(server.environments.client && server.environments.ssr);
  phase("initial");
  const first = performance.now();
  const initial = await modules();
  phases.initial = { wallMs: performance.now() - first, output: fingerprints(initial) };
  snapshots.initial = initial;
  const marker = "TARGET_HOST_TEMPLATE_FRESH";
  const changed = componentBefore.replace("{{ props.label }}", `{{ props.label }} ${marker}`);
  assert.notEqual(changed, componentBefore);
  const single = await edit("component-edit", component, changed);
  for (const name of ["client", "ssr"]) {
    assert(single[name]![0]!.includes(marker));
    assert.deepEqual(single[name]!.slice(1), initial[name]!.slice(1));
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
  assert.deepEqual(restored, expectedRestore);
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
  assert.deepEqual(restoredTypes, initial);
  complete = true;
} finally {
  if (server) await server.close();
  fs.writeFileSync(component, componentBefore);
  fs.writeFileSync(types, typesBefore);
  fs.writeFileSync(output, JSON.stringify({ count, phases, snapshots, events, complete }) + "\n");
}
