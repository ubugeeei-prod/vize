import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext, type Context } from "node:vm";
import type {
  NativeViewTree,
  NativeHostDiagnostic,
} from "../../../../../npm/native-runtime/src/host-contract.ts";
import { consumer, json, output, repository, save, type Products } from "./common.ts";
import { fileImage } from "../../../../support/release/computed_event_custody.ts";

type Message = NativeViewTree | NativeHostDiagnostic;
const bootstrap = { __proto__: "unused object-literal key", scenario: "counter" };
Object.defineProperty(bootstrap, "__proto__", { value: "own value", enumerable: true });
Object.assign(bootstrap, { unicode: 'quotes " \\ \n \u2028 \u2029 日本語' });

function launch(code: string, scenario: string) {
  const messages: Message[] = [];
  const context: Context = {
    console,
    queueMicrotask,
    setTimeout,
    clearTimeout,
    __VIZE_NATIVE_BOOT__: { ...bootstrap, scenario },
    webkit: {
      messageHandlers: {
        vizeNative: {
          postMessage(value: Message) {
            messages.push(JSON.parse(JSON.stringify(value)) as Message);
          },
        },
      },
    },
  };
  runInNewContext(code, context, { timeout: 5_000 });
  return { messages, context };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
function tree(messages: readonly Message[]): NativeViewTree {
  const last = messages.at(-1);
  assert(last?.format === "vize.native-view-tree");
  return last;
}

async function observations(code: string) {
  const positive = launch(code, "counter");
  await settle();
  const initial = tree(positive.messages);
  assert.equal(initial.nodes.length, 4);
  const button = initial.nodes.find((node) => node.kind === "button");
  assert(button);
  const runtime = positive.context.__VIZE_NATIVE__ as { dispatch(value: unknown): boolean };
  for (const event of [
    null,
    { node: button.id, event: "press", sequence: initial.sequence - 1 },
    { node: button.id, event: "click", sequence: initial.sequence },
    { node: 10000, event: "press", sequence: initial.sequence },
    { node: button.id, event: "press", sequence: initial.sequence, extra: true },
  ])
    assert.equal(runtime.dispatch(event), false);
  await settle();
  assert.equal(positive.messages.length, 1);
  assert.equal(
    runtime.dispatch({ node: button.id, event: "press", sequence: initial.sequence }),
    true,
  );
  await settle();
  const after = tree(positive.messages);
  assert.equal(after.sequence, initial.sequence + 1);
  assert.deepEqual(
    after.nodes.map((node) => node.id),
    initial.nodes.map((node) => node.id),
  );
  assert(after.nodes.some((node) => node.kind === "text" && node.text === "Count: 1"));
  const refusals = [];
  for (const scenario of ["unsupported-capability", "unknown"]) {
    const result = launch(code, scenario);
    await settle();
    assert.equal(result.context.__VIZE_NATIVE__, undefined);
    assert.equal(result.messages.length, 1);
    refusals.push(result.messages);
  }
  return { positive: positive.messages, refusals };
}

const baseline = readFileSync(
  path.join(repository, "npm/native-host-fixture/ios/Resources/application.js"),
  "utf8",
);
const installed = readFileSync(path.join(consumer, "ios/Resources/application.js"), "utf8");
assert.deepEqual(await observations(installed), await observations(baseline));
save(path.join(output, "four-sfc-parity.json"), {
  format: "vize.native-runtime.four-sfc-parity",
  formatVersion: 1,
  source: json<Products>(path.join(output, "products.json")).source,
  baseline: fileImage(
    path.join(repository, "npm/native-host-fixture/ios/Resources/application.js"),
  ),
  installed: fileImage(path.join(consumer, "ios/Resources/application.js")),
  baselineSfcCount: 4,
  installedPrimitiveSfcCount: 3,
  installedApplicationSfcCount: 1,
  nativeTreeParity: true,
  nativeActivationParity: true,
  malformedEventsRefused: 5,
  unsupportedCapabilityParity: true,
  unknownScenarioParity: true,
  roadmapCompletionCredit: false,
});
