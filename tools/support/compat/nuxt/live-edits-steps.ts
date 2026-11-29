// One edit sequence for every host. Each step states the whole observation.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Browser, Page } from "./host-types.ts";
import type { Cohort, DevelopmentHost } from "./live-edits-hosts.ts";

type Fields = Record<string, string | null>;
interface Observation {
  fields: Fields;
  /** The document that loaded before the edit is still the one on screen. */
  samePage: boolean;
}

/** Fields read from the page; `color` is the scoped style as the browser applies it. */
const READ_PAGE = `(() => {
  const text = (id) => document.getElementById(id)?.textContent ?? null;
  const color = (id) => {
    const element = document.getElementById(id);
    return element ? getComputedStyle(element).color : null;
  };
  const ids = ["release", "whitespace", "template", "script", "shared", "note", "counter",
    "vapor-route", "vapor-template", "vapor-script", "vapor-store", "vapor-counter",
    "identities", "vdom-store"];
  const fields = {};
  for (const id of ids) if (text(id) !== null) fields[id] = text(id);
  if (text("template") !== null) fields.color = color("template");
  if (text("vapor-template") !== null) fields.color = color("vapor-template");
  return { fields, samePage: globalThis.__liveEdits === true };
})()`;

const HYDRATED = `(() => {
  const counter = document.getElementById("counter");
  return !!counter && Object.getOwnPropertySymbols(counter).some((key) => key.description === "_vei");
})()`;

async function observe(page: Page): Promise<Observation> {
  // A reload that Vite starts can replace the document under the evaluation.
  return (await page.evaluate(READ_PAGE as never)) as Observation;
}

async function settle(
  page: Page,
  expected: Observation,
  label: string,
  timeout = 30_000,
): Promise<Observation> {
  const deadline = Date.now() + timeout;
  let actual: unknown;
  let matched = 0;
  while (Date.now() < deadline) {
    try {
      const current = await observe(page);
      actual = current;
      assert.deepStrictEqual(current, expected);
      // Hold the whole observation briefly, so a late reload cannot pass.
      if (++matched === 4) return current;
    } catch (error) {
      matched = 0;
      if (!(error instanceof assert.AssertionError)) actual = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepStrictEqual(actual, expected, label);
  return expected;
}

async function settleServer(url: string, expected: Fields, label: string): Promise<Fields> {
  const deadline = Date.now() + 30_000;
  let actual: unknown;
  while (Date.now() < deadline) {
    try {
      const html = await (await fetch(url, { signal: AbortSignal.timeout(5_000) })).text();
      const fields: Fields = {};
      for (const id of Object.keys(expected))
        fields[id] =
          new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>(.*?)</\\1>`, "s")
            .exec(html)?.[2]
            .replaceAll(/<[^>]*>/g, "") ?? null;
      actual = fields;
      assert.deepStrictEqual(fields, expected);
      return fields;
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) actual = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.deepStrictEqual(actual, expected, label);
  return expected;
}

export async function runEdits(
  cohort: Cohort,
  workspace: string,
  host: DevelopmentHost,
  browser: Browser,
  artifacts: string,
) {
  const observations: { step: string; milliseconds: number; page: Observation; server?: Fields }[] =
    [];
  const edited: { file: string; source: string }[] = [];
  const server = cohort.id !== "vite-plus";
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (["warning", "error"].includes(message.type())) errors.push(message.text());
  });

  const edit = (file: string, replacements: readonly (readonly [string, string])[]) => {
    const target = path.join(workspace, file);
    let source = fs.readFileSync(target, "utf8");
    for (const [from, to] of replacements) {
      assert.equal(source.split(from).length, 2, `${file} must hold ${from} exactly once`);
      source = source.replace(from, to);
    }
    fs.writeFileSync(target, source);
    if (file.endsWith(".vue")) edited.push({ file: fs.realpathSync(target), source });
  };
  const click = async (id: string) => page.locator(`#${id}`).click();
  const mark = () =>
    page.evaluate((() => {
      (globalThis as { __liveEdits?: boolean }).__liveEdits = true;
    }) as never);
  const base: Fields = {
    release: "release-one",
    whitespace: "ab",
    template: "template-one",
    script: "leaf script-one",
    shared: "shared-one",
    note: "note-one",
    counter: "0",
    color: "rgb(1, 2, 3)",
  };
  // State and applied styles exist only in the browser.
  const onServer = new Set(Object.keys(base).filter((id) => !["color", "counter"].includes(id)));
  for (const id of ["vapor-route", "vapor-template", "vapor-script", "identities"])
    onServer.add(id);
  const step = async (
    name: string,
    url: string,
    expected: Observation,
    act: () => unknown,
    timeout?: number,
  ) => {
    const started = performance.now();
    await act();
    try {
      const seen = await settle(page, expected, `${cohort.id} ${name}`, timeout);
      const milliseconds = Math.round(performance.now() - started);
      const visible = Object.entries(expected.fields).filter(([id]) => onServer.has(id));
      observations.push({
        step: name,
        milliseconds,
        page: seen,
        server: server
          ? await settleServer(url, Object.fromEntries(visible), `${cohort.id} ${name} SSR`)
          : undefined,
      });
    } catch (error) {
      fs.writeFileSync(path.join(artifacts, "failed-page.html"), await page.content());
      fs.writeFileSync(
        path.join(artifacts, "observations.json"),
        JSON.stringify({ observations, errors }, null, 2),
      );
      throw error;
    }
  };

  // Let the first visit finish dependency optimization before measuring state.
  const home = `${host.origin}/`;
  const ready = Date.now() + 90_000;
  for (;;) {
    assert.ok(host.running(), `${cohort.id} development server exited; see ${host.log}`);
    assert.ok(Date.now() < ready, `${cohort.id} development server never answered`);
    const status = await fetch(home, { signal: AbortSignal.timeout(5_000) }).then(
      (response) => response.status,
      () => 0,
    );
    if (status === 200) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const routes = cohort.vapor ? [`${host.origin}/vapor`, home] : [home];
  for (const url of routes) await page.goto(url, { waitUntil: "networkidle" });
  const settled = Date.now() + 60_000;
  for (let stable = 0; stable < 10;) {
    assert.ok(host.running(), `${cohort.id} development server exited; see ${host.log}`);
    assert.ok(Date.now() < settled, `${cohort.id} kept reloading its first page`);
    await new Promise((resolve) => setTimeout(resolve, 100));
    const marked = await observe(page).then(
      ({ samePage }) => samePage,
      () => false,
    );
    stable = marked ? stable + 1 : 0;
    if (!marked) await mark().catch(() => undefined);
  }
  errors.length = 0;

  let fields = base;
  const next = (changes: Fields, samePage = true): Observation => {
    fields = { ...fields, ...changes };
    return { fields, samePage };
  };
  const leaf = path.join(cohort.source, "components/LiveLeaf.vue");
  await step("initial", home, next({}), () => undefined);
  await step("hydrated state", home, next({ counter: "1" }), () => click("counter"));
  await step("template edit keeps state", home, next({ template: "template-two" }), () =>
    edit(leaf, [["template-one", "template-two"]]),
  );
  await step("style edit keeps state", home, next({ color: "rgb(7, 8, 9)" }), () =>
    edit(leaf, [["rgb(1, 2, 3)", "rgb(7, 8, 9)"]]),
  );
  await step(
    "template edit that first uses an import",
    home,
    next({ template: "template-two late", counter: "0" }),
    () => edit(leaf, [["template-two", "template-two{{ late }}"]]),
  );
  await step("state after the first use", home, next({ counter: "1" }), () => click("counter"));
  await step(
    "template edit that stops using the import keeps state",
    home,
    next({ template: "template-two" }),
    () => edit(leaf, [["{{ late }}", ""]]),
  );
  await step(
    "template edit that uses the import again keeps state",
    home,
    next({ template: "template-two late" }),
    () => edit(leaf, [["template-two", "template-two{{ late }}"]]),
  );
  await step("script edit", home, next({ script: "leaf script-two", counter: "0" }), () =>
    edit(leaf, [["script-one", "script-two"]]),
  );
  await step("state after the script edit", home, next({ counter: "1" }), () => click("counter"));
  await step("custom block edit", home, next({ note: "note-two", counter: "0" }), () =>
    edit(leaf, [["note-one", "note-two"]]),
  );
  await step("dependency edit", home, next({ shared: "shared-two" }), () =>
    edit(path.join(cohort.source, "shared.ts"), [["shared-one", "shared-two"]]),
  );
  assert.deepEqual(errors, [], `${cohort.id} browser errors`);

  if (cohort.vapor) {
    const vaporUrl = `${host.origin}/vapor`;
    const vdom = fields;
    const identities = "app true, router true, global true, vapor true, vdom true";
    fields = {
      "vapor-route": "/vapor",
      "vapor-template": "vapor-template-one",
      "vapor-script": "vapor-script-one",
      "vapor-store": "0",
      "vapor-counter": "0",
      "vdom-store": "0",
      identities,
      color: "rgb(4, 5, 6)",
    };
    await step("client navigation to Vapor", vaporUrl, next({}), () => click("to-vapor"));
    await step("Vapor state", vaporUrl, next({ "vapor-counter": "1" }), () =>
      click("vapor-counter"),
    );
    await step(
      "Vapor and VDOM share one reactivity",
      vaporUrl,
      next({ "vapor-store": "2", "vdom-store": "2" }),
      async () => {
        await click("vapor-store-add");
        await click("vdom-store-add");
      },
    );
    const vaporLeaf = path.join(cohort.source, "components/VaporLeaf.vue");
    await step("Vapor style edit", vaporUrl, next({ color: "rgb(4, 5, 7)" }), () =>
      edit(vaporLeaf, [["rgb(4, 5, 6)", "rgb(4, 5, 7)"]]),
    );
    await step(
      "Vapor template edit",
      vaporUrl,
      next({ "vapor-template": "vapor-template-two" }),
      () => edit(vaporLeaf, [["vapor-template-one", "vapor-template-two"]]),
    );
    await step(
      "Vapor script edit",
      vaporUrl,
      next({ "vapor-script": "vapor-script-two", "vapor-counter": "0" }),
      () => edit(vaporLeaf, [["vapor-script-one", "vapor-script-two"]]),
    );
    await step(
      "Vapor server rendering and hydration",
      vaporUrl,
      next({ "vapor-store": "0", "vdom-store": "0" }, false),
      () => page.goto(vaporUrl, { waitUntil: "networkidle" }),
    );
    await mark();
    await step(
      "Vapor and VDOM share one reactivity after loading the route",
      vaporUrl,
      next({ "vapor-counter": "1", "vapor-store": "2", "vdom-store": "2" }),
      async () => {
        await click("vapor-counter");
        await click("vapor-store-add");
        await click("vdom-store-add");
      },
    );
    fields = vdom;
    await step("client navigation to VDOM", home, next({ counter: "0" }), () => click("to-vdom"));
    assert.deepEqual(errors, [], `${cohort.id} Vapor browser errors`);
  }

  // A template that does not compile keeps the last page, and its repair keeps state.
  await step("state before the broken template", home, next({ counter: "1" }), () =>
    click("counter"),
  );
  edit(leaf, [["{{ late }}", "{{ late + }}"]]);
  // No compiler accepts this one, so it is not an edit the source compiler returned.
  edited.pop();
  const reported = Date.now() + 30_000;
  while (errors.length === 0 && Date.now() < reported)
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.notEqual(errors.length, 0, `${cohort.id} broken template must be reported in the browser`);
  assert.deepEqual(await settle(page, { fields, samePage: true }, `${cohort.id} broken template`), {
    fields,
    samePage: true,
  });
  await step(
    "repaired template keeps state",
    home,
    next({ template: "template-repaired late" }),
    () => edit(leaf, [["template-two{{ late + }}", "template-repaired{{ late }}"]]),
  );

  if (cohort.staleServer) for (const id of onServer) if (id !== "release") onServer.delete(id);
  let rewrite: NodeJS.Timeout | undefined;
  // The restarted server must apply the new project and compiler options.
  await step(
    "configuration reload",
    home,
    next({ release: "release-two", whitespace: "a b", counter: "0" }, false),
    () => {
      edit(cohort.config, [
        ["release-one", "release-two"],
        ['"condense"', '"preserve"'],
      ]);
      // A host that missed the write sees this one; its own watcher is not under test.
      rewrite = setTimeout(() => edit(cohort.config, []), 40_000);
    },
    100_000,
  ).finally(() => clearTimeout(rewrite));
  // The reloaded document answers clicks only once Vue has attached its listener.
  await page.waitForFunction(HYDRATED as never);
  await mark();
  errors.length = 0;
  await step("state after the reload", home, next({ counter: "1" }), () => click("counter"));
  await step(
    "template edit after the reload",
    home,
    next({ template: "template-three late" }),
    () => edit(leaf, [["template-repaired", "template-three"]]),
  );
  assert.deepEqual(errors, [], `${cohort.id} browser errors after the reload`);
  return { observations, edited };
}
