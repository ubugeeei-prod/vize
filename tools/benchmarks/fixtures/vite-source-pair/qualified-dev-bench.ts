// Client+SSR dev measurement; every edit and restore is transformed and checked.
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer, type DevEnvironment } from "vite";
import { createHash } from "node:crypto";
import { outputPackets, type ModuleGraphSnapshot, type OutputPacket } from "./dev-packets.ts";
import {
  buildPhaseOracle,
  assertPhaseOracle,
  fixtureDefaults,
  assertFixtureDefaults,
  type DevPhase,
} from "./dev-phase-oracle.ts";
import type { CompileCounts } from "./observer-types.ts";

interface Counters {
  native?: CompileCounts;
  vue?: CompileCounts;
}
const count = Number(process.argv[2] ?? 1000);
const began = performance.now();
const ms = (start: number) => Math.round(performance.now() - start);
const step = (name: string) => console.error(`STEP ${(ms(began) / 1000).toFixed(1)}s ${name}`);
const counters = (): Counters => ({
  native: globalThis.__nativeCompiles ? { ...globalThis.__nativeCompiles } : undefined,
  vue: globalThis.__vueCompiles ? { ...globalThis.__vueCompiles } : undefined,
});
function delta(before: Counters, after: Counters): Counters {
  const result: Counters = {};
  for (const key of ["native", "vue"] as const) {
    const value = after[key];
    if (!value) continue;
    const initial = before[key];
    assert.ok(initial, "the observer must precede every compile phase");
    result[key] = { calls: value.calls - initial.calls, files: value.files - initial.files };
  }
  return result;
}
const componentUrls = Array.from({ length: count }, (_, i) => `/src/components/Item${i}.vue`);
const vectorPath = process.env.P1_DEV_VECTORS;
assert.ok(vectorPath, "retain complete phase packets at an explicit receipt path");
const retain = (name: string, packet: unknown) =>
  writeFileSync(`${vectorPath}.${name}.json`, JSON.stringify(packet, null, 2) + "\n", {
    flag: "wx",
  });
const clientEntryUrls = ["/src/main.ts", "/src/app.ts"];
const ssrEntryUrls = ["/src/entry-server.ts", "/src/app.ts"];
assertFixtureDefaults();
const startedAt = performance.now();
const server = await createServer({
  configFile: "vite.config.ts",
  logLevel: "silent",
  server: { port: 0 },
});
if (process.env.DEDUPE_WATCH) {
  const add = server.watcher.add.bind(server.watcher);
  const watched = new Set<string>();
  server.watcher.add = (paths) => {
    const fresh = [paths].flat().filter((path) => !watched.has(path));
    for (const path of fresh) watched.add(path);
    return fresh.length > 0 ? add(fresh) : server.watcher;
  };
}
try {
  await server.listen();
  const startMs = ms(startedAt);
  step("listening");
  const { client, ssr } = server.environments;
  const requestAll = async (environment: DevEnvironment, urls: readonly string[]) => {
    const at = performance.now();
    const results = await Promise.all(urls.map((url) => environment.transformRequest(url)));
    return { ms: ms(at), results };
  };
  assert.equal(server.config.base, "/", "the HMR oracle models the fixture's exact base");
  const graphSnapshots = async (
    environment: DevEnvironment,
    urls: readonly string[],
  ): Promise<ModuleGraphSnapshot[]> =>
    Promise.all(
      urls.map(async (requestedUrl) => {
        const module = await environment.moduleGraph.getModuleByUrl(requestedUrl);
        assert.ok(module, `transformed module missing from environment graph: ${requestedUrl}`);
        return {
          requestedUrl,
          url: module.url,
          id: module.id,
          importedModules: [...module.importedModules].map((dependency) => ({
            url: dependency.url,
            id: dependency.id,
            lastHMRTimestamp: dependency.lastHMRTimestamp,
          })),
        };
      }),
    );
  const firstBefore = counters();
  const firstNativePacket = globalThis.__nativeCompilePackets?.length ?? 0;
  const firstClient = await requestAll(client, [...clientEntryUrls, ...componentUrls]);
  const firstSsr = await requestAll(ssr, [...ssrEntryUrls, ...componentUrls]);
  const firstClientGraphs = await graphSnapshots(client, [...clientEntryUrls, ...componentUrls]);
  const firstSsrGraphs = await graphSnapshots(ssr, [...ssrEntryUrls, ...componentUrls]);
  retain("firstLoad-transforms", {
    clientUrls: [...clientEntryUrls, ...componentUrls],
    ssrUrls: [...ssrEntryUrls, ...componentUrls],
    clientResults: firstClient.results,
    ssrResults: firstSsr.results,
    clientGraphs: firstClientGraphs,
    ssrGraphs: firstSsrGraphs,
    compiles: delta(firstBefore, counters()),
    nativePackets: globalThis.__nativeCompilePackets?.slice(firstNativePacket),
  });
  const firstLoad = {
    clientMs: firstClient.ms,
    ssrMs: firstSsr.ms,
    compiles: delta(firstBefore, counters()),
    nativePackets: globalThis.__nativeCompilePackets?.slice(firstNativePacket),
    clientPackets: outputPackets(
      componentUrls,
      firstClient.results.slice(-count),
      firstClientGraphs.slice(-count),
    ),
    ssrPackets: outputPackets(
      componentUrls,
      firstSsr.results.slice(-count),
      firstSsrGraphs.slice(-count),
    ),
    clientEntryPackets: outputPackets(
      clientEntryUrls,
      firstClient.results.slice(0, -count),
      firstClientGraphs.slice(0, -count),
    ),
    ssrEntryPackets: outputPackets(
      ssrEntryUrls,
      firstSsr.results.slice(0, -count),
      firstSsrGraphs.slice(0, -count),
    ),
  };
  const packetHashes = (packets: readonly OutputPacket[]) => packets.map(({ sha256 }) => sha256);
  const firstLoadHashes = {
    clientHashes: packetHashes(firstLoad.clientPackets),
    ssrHashes: packetHashes(firstLoad.ssrPackets),
    clientEntryHashes: packetHashes(firstLoad.clientEntryPackets),
    ssrEntryHashes: packetHashes(firstLoad.ssrEntryPackets),
  };
  const firstOracles = {
    clientComponents: buildPhaseOracle(firstLoad.clientPackets, "firstLoad", "client", "component"),
    ssrComponents: buildPhaseOracle(firstLoad.ssrPackets, "firstLoad", "ssr", "component"),
    clientEntries: buildPhaseOracle(firstLoad.clientEntryPackets, "firstLoad", "client", "entry"),
    ssrEntries: buildPhaseOracle(firstLoad.ssrEntryPackets, "firstLoad", "ssr", "entry"),
  };
  retain("firstLoad", {
    ...firstLoad,
    ...firstLoadHashes,
    fixtureDefaults,
    phaseOracles: firstOracles,
  });
  assertPhaseOracle(firstLoad.clientPackets, firstOracles.clientComponents);
  assertPhaseOracle(firstLoad.ssrPackets, firstOracles.ssrComponents);
  assertPhaseOracle(firstLoad.clientEntryPackets, firstOracles.clientEntries);
  assertPhaseOracle(firstLoad.ssrEntryPackets, firstOracles.ssrEntries);
  step("first load done");

  // Match the edited source, rather than accepting an unrelated watcher event.
  const nextChange = (file: string) =>
    new Promise<boolean>((resolveChange) => {
      const target = realpathSync(file);
      const finish = (changed: boolean) => {
        clearTimeout(timer);
        server.watcher.off("change", listener);
        resolveChange(changed);
      };
      const listener = (changed: string) => {
        if ((existsSync(changed) ? realpathSync(changed) : resolve(changed)) === target)
          finish(true);
      };
      const timer = setTimeout(() => finish(false), 20000);
      server.watcher.prependListener("change", listener);
    });
  const phase = async (
    name: Exclude<DevPhase, "firstLoad">,
    file: string,
    source: string,
    urls: readonly string[],
    marker: string,
    restored: boolean,
  ) => {
    const before = counters();
    const nativePacketStart = globalThis.__nativeCompilePackets?.length ?? 0;
    const changed = nextChange(file);
    const editedAt = performance.now();
    writeFileSync(file, source);
    const sawChange = await changed;
    const watcherMs = ms(editedAt);
    await sleep(1500);
    const clientRequests = await requestAll(client, urls);
    const ssrRequests = await requestAll(ssr, urls);
    const clientEntries = await requestAll(client, clientEntryUrls);
    const ssrEntries = await requestAll(ssr, ssrEntryUrls);
    const clientGraphs = await graphSnapshots(client, urls);
    const ssrGraphs = await graphSnapshots(ssr, urls);
    const clientEntryGraphs = await graphSnapshots(client, clientEntryUrls);
    const ssrEntryGraphs = await graphSnapshots(ssr, ssrEntryUrls);
    retain(name + "-transforms", {
      file,
      urls,
      clientEntryUrls,
      ssrEntryUrls,
      sawChange,
      clientResults: clientRequests.results,
      ssrResults: ssrRequests.results,
      clientEntryResults: clientEntries.results,
      ssrEntryResults: ssrEntries.results,
      clientGraphs,
      ssrGraphs,
      clientEntryGraphs,
      ssrEntryGraphs,
      compiles: delta(before, counters()),
      nativePackets: globalThis.__nativeCompilePackets?.slice(nativePacketStart),
    });
    const clientPackets = outputPackets(urls, clientRequests.results, clientGraphs);
    const ssrPackets = outputPackets(urls, ssrRequests.results, ssrGraphs);
    const clientEntryPackets = outputPackets(
      clientEntryUrls,
      clientEntries.results,
      clientEntryGraphs,
    );
    const ssrEntryPackets = outputPackets(ssrEntryUrls, ssrEntries.results, ssrEntryGraphs);
    const stale = (packets: readonly OutputPacket[]) =>
      packets
        .filter(({ code }) => code.includes(marker) === restored)
        .map(({ url }) => url.split("/").pop());
    const selected = (packets: readonly OutputPacket[]) =>
      urls.map((url) => {
        const packet = packets.find((packet) => packet.url === url);
        assert.ok(packet, `original output missing: ${url}`);
        return packet;
      });
    const phaseOracles = {
      clientComponents: buildPhaseOracle(
        selected(firstLoad.clientPackets),
        name,
        "client",
        "component",
      ),
      ssrComponents: buildPhaseOracle(selected(firstLoad.ssrPackets), name, "ssr", "component"),
      clientEntries: buildPhaseOracle(firstLoad.clientEntryPackets, name, "client", "entry"),
      ssrEntries: buildPhaseOracle(firstLoad.ssrEntryPackets, name, "ssr", "entry"),
    };
    const result = {
      sawChange,
      watcherMs,
      clientMs: clientRequests.ms,
      ssrMs: ssrRequests.ms,
      entryClientMs: clientEntries.ms,
      entrySsrMs: ssrEntries.ms,
      restored,
      requestedUrls: urls,
      clientEntryUrls,
      ssrEntryUrls,
      marker,
      sourceFile: file,
      watchedPhysicalPath: realpathSync(file),
      sourceSha256: createHash("sha256").update(readFileSync(file)).digest("hex"),
      clientReflects: clientPackets.length - stale(clientPackets).length,
      ssrReflects: ssrPackets.length - stale(ssrPackets).length,
      stale: { client: stale(clientPackets), ssr: stale(ssrPackets) },
      clientHashes: packetHashes(clientPackets),
      ssrHashes: packetHashes(ssrPackets),
      clientEntryHashes: packetHashes(clientEntryPackets),
      ssrEntryHashes: packetHashes(ssrEntryPackets),
      clientPackets,
      ssrPackets,
      clientEntryPackets,
      ssrEntryPackets,
      compiles: delta(before, counters()),
      nativePackets: globalThis.__nativeCompilePackets?.slice(nativePacketStart),
      fixtureDefaults,
      phaseOracles,
    };
    retain(name, result);
    assert.ok(sawChange, `missing watcher event: ${file}`);
    assert.deepEqual(stale(clientPackets), [], "client outputs must reflect this edit/restore");
    assert.deepEqual(stale(ssrPackets), [], "SSR outputs must reflect this edit/restore");
    assertPhaseOracle(clientPackets, phaseOracles.clientComponents);
    assertPhaseOracle(ssrPackets, phaseOracles.ssrComponents);
    assertPhaseOracle(clientEntryPackets, phaseOracles.clientEntries);
    assertPhaseOracle(ssrEntryPackets, phaseOracles.ssrEntries);
    step(`${file} ${restored ? "restore" : "edit"} done`);
    return result;
  };
  const edit = async (
    name: "oneComponent" | "sharedType",
    file: string,
    change: (source: string) => string,
    urls: readonly string[],
    marker: string,
  ) => {
    const original = readFileSync(file, "utf8");
    try {
      const edited = change(original);
      assert.notEqual(edited, original, "the fixture edit must change its source");
      const result = await phase(name, file, edited, urls, marker, false);
      const restore = await phase(
        name === "oneComponent" ? "oneComponentRestore" : "sharedTypeRestore",
        file,
        original,
        urls,
        marker,
        true,
      );
      return { edited: { ...result, sawRestore: restore.sawChange }, restore };
    } finally {
      // Failure recovery preserves source bytes, but does not qualify outputs.
      if (readFileSync(file, "utf8") !== original) writeFileSync(file, original);
    }
  };
  const component = await edit(
    "oneComponent",
    "src/components/Item0.vue",
    (source) => source.replace("{{ props.label }}", "{{ props.label }} edited"),
    [componentUrls[0]],
    "edited",
  );
  const type = await edit(
    "sharedType",
    "src/types.ts",
    (source) => source.replace("label: string;", "label: string;\n  extra?: string;"),
    componentUrls,
    "extra",
  );
  const optimizerVueSha256 = createHash("sha256")
    .update(readFileSync("node_modules/.vite/deps/vue.js"))
    .digest("hex");
  console.log(
    JSON.stringify({
      startMs,
      firstLoad: { ...firstLoad, ...firstLoadHashes, fixtureDefaults, phaseOracles: firstOracles },
      oneComponent: component.edited,
      oneComponentRestore: component.restore,
      sharedType: type.edited,
      sharedTypeRestore: type.restore,
      optimizerVueSha256,
    }),
  );
} finally {
  await server.close();
}
