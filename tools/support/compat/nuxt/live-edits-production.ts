// Build the Vapor consumers for production and use the result: one copy of every
// runtime package, the same user plugin order, and the same VDOM and Vapor pages.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { asArray, asString, at, readJson } from "../../json-value.ts";
import { freePort } from "./host-types.ts";
import type { Browser } from "./host-types.ts";
import { startServer, stopHost } from "./live-edits-hosts.ts";
import type { Cohort } from "./live-edits-hosts.ts";
import { HOME, SERVER_FIELDS, settle, settleServer, VAPOR_ROUTE } from "./live-edits-page.ts";
import type { Fields } from "./live-edits-page.ts";

const VUE = "3.6.0-rc.11";
const copy = (name: string, version: string) => [name, { [`node_modules/${name}`]: version }];

/** The stateful runtime packages of a client bundle, each from one directory. */
export const CLIENT_PACKAGES: unknown = Object.fromEntries([
  ...["reactivity", "runtime-core", "runtime-dom", "runtime-vapor"].map((name) =>
    copy(`@vue/${name}`, VUE),
  ),
  copy("vue-router", "5.4.0"),
]);

/** Each environment transforms the component once per plugin, in plugin order. */
export function userPluginCalls(environments: readonly string[]): string[] {
  return environments.flatMap((environment) =>
    (
      [
        ["pre", "authored"],
        ["normal", "compiled"],
        ["post", "compiled"],
      ] as const
    ).map(([stage, form]) => JSON.stringify([environment, stage, form])),
  );
}

export function readUserPluginCalls(workspace: string): string[] {
  const calls = fs.readFileSync(path.join(workspace, "plugin-calls.jsonl"), "utf8").trim();
  // Environments build side by side; the order inside each is what matters.
  const environment = (call: string): string => String(at(JSON.parse(call), 0));
  return calls.split("\n").toSorted((a, b) => environment(a).localeCompare(environment(b)));
}

const TYPED = `<script setup lang="ts">
const { public: config } = useRuntimeConfig();
const release: number = config.release;
</script>

<template>
  <LiveLeaf :label="1" />
  <LiveLeaf :label="String(release)" />
</template>
`;

/** The types Nuxt generated for the built project, as `vize check` reads them. */
async function checkGeneratedTypes(workspace: string, cli: string) {
  fs.writeFileSync(
    path.join(workspace, "tsconfig.json"),
    JSON.stringify({ extends: "./.nuxt/tsconfig.json" }) + "\n",
  );
  fs.writeFileSync(path.join(workspace, "app/pages/typed.vue"), TYPED);
  const check = spawn(cli, ["check", "app", "--format", "json"], {
    cwd: workspace,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let [stdout, stderr] = ["", ""];
  check.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
  check.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
  const status = await new Promise((resolve, reject) => {
    check.once("error", reject);
    check.once("close", resolve);
  });
  assert.equal(status, 1, stderr);
  const files = asArray(at(JSON.parse(stdout), "files"), "checked files").map((file) => [
    asString(at(file, "file"), "checked file"),
    at(file, "diagnostics"),
  ]);
  assert.deepEqual(files, [
    ...[
      "app.vue",
      "components/LiveLeaf.vue",
      "components/PluginOrder.vue",
      "components/VaporLeaf.vue",
      "components/VdomLeaf.vue",
      "pages/index.vue",
    ].map((file) => [`app/${file}`, []]),
    [
      "app/pages/typed.vue",
      [
        // An auto-imported composable and an auto-registered component.
        "error:3:7 [TS2322] Type 'string' is not assignable to type 'number'.",
        `error:7:14 [TS2322] Type 'number' is not assignable to type 'string'. (source: <LiveLeaf :label="1" />; binding: 'label')`,
      ],
    ],
    ...["pages/vapor.vue", "plugins/vapor.client.ts", "shared.ts", "store.ts"].map((file) => [
      `app/${file}`,
      [],
    ]),
  ]);
  return files;
}

export async function runProduction(
  cohort: Cohort,
  workspace: string,
  browser: Browser,
  artifacts: string,
  environment: NodeJS.ProcessEnv,
  cli: string | undefined,
) {
  const nuxt = cohort.id !== "vite-plus";
  // The other consumers are still being edited, so the build must not block them.
  const build = startServer(
    nuxt ? ["node_modules/nuxt/bin/nuxt.mjs", "build"] : ["node_modules/vite-plus/bin/vp", "build"],
    workspace,
    path.join(artifacts, "build.log"),
    0,
    environment,
  );
  const deadline = setTimeout(() => void stopHost(build), 180_000);
  const status = await new Promise((resolve) => build.server.once("exit", resolve));
  clearTimeout(deadline);
  assert.equal(status, 0, `${cohort.id} production build failed; see ${build.log}`);
  const packages = readJson(path.join(workspace, "packages-client.json"));
  assert.deepEqual(packages, CLIENT_PACKAGES, `${cohort.id} client runtime packages`);
  const calls = readUserPluginCalls(workspace);
  assert.deepEqual(
    calls,
    userPluginCalls(nuxt ? ["client", "ssr"] : ["client"]),
    `${cohort.id} user plugin calls`,
  );
  const checked = nuxt && cli ? await checkGeneratedTypes(workspace, cli) : undefined;
  if (nuxt) {
    // Nitro traces the server's packages into one directory.
    const server = path.join(workspace, ".output/server/node_modules");
    for (const [name, version] of [
      ["vue", VUE],
      ["vue-router", "5.4.0"],
    ] as const)
      assert.equal(at(readJson(path.join(server, name, "package.json")), "version"), version);
  }

  const port = await freePort();
  const host = startServer(
    nuxt
      ? [".output/server/index.mjs"]
      : ["node_modules/vite-plus/bin/vp", "preview", "--host", "127.0.0.1", "--port", String(port)],
    workspace,
    path.join(artifacts, "server.log"),
    port,
    { ...environment, HOST: "127.0.0.1", PORT: String(port) },
  );
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (["warning", "error"].includes(message.type())) errors.push(message.text());
  });
  const visit = async (url: string) => {
    for (const deadline = Date.now() + 60_000; ;) {
      assert.ok(host.running() && Date.now() < deadline, `${cohort.id} server; see ${host.log}`);
      const status = await fetch(url, { signal: AbortSignal.timeout(5_000) }).then(
        (response) => response.status,
        () => 0,
      );
      if (status === 200) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    await page.goto(url, { waitUntil: "networkidle" });
  };
  const shows = async (
    label: string,
    url: string,
    fields: Fields,
    act?: () => Promise<unknown>,
  ) => {
    await act?.();
    await settle(page, { fields, samePage: false }, `${cohort.id} production ${label}`);
    const markup = Object.entries(fields).filter(([id]) => SERVER_FIELDS.includes(id));
    if (nuxt)
      await settleServer(url, Object.fromEntries(markup), `${cohort.id} production ${label}`);
  };
  const click = (id: string) => page.locator(`#${id}`).click();
  const home = `${host.origin}/`;
  const vapor = `${host.origin}/vapor`;
  const shared = { ...VAPOR_ROUTE, "vapor-counter": "1", "vapor-store": "2", "vdom-store": "2" };
  const share = async () => {
    await click("vapor-counter");
    await click("vapor-store-add");
    await click("vdom-store-add");
  };
  try {
    await visit(home);
    await shows("home", home, HOME);
    await shows("home state", home, { ...HOME, counter: "1" }, () => click("counter"));
    await shows("client navigation", vapor, VAPOR_ROUTE, () => click("to-vapor"));
    await shows("shared reactivity", vapor, shared, share);
    await visit(vapor);
    await shows("Vapor route", vapor, VAPOR_ROUTE);
    await shows("shared reactivity after loading the route", vapor, shared, share);
    assert.deepEqual(errors, [], `${cohort.id} production browser errors`);
  } finally {
    await page.close();
    await stopHost(host);
  }
  return { packages, calls, checked };
}
