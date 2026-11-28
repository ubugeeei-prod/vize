import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { vnode, type VNodeRecord } from "./native-vue2-ir-vnode.ts";

interface Reference {
  name: string;
  role: string;
}
interface BindingRow {
  constructor: unknown;
  references: Reference[];
  role: string;
  expression: string;
  code: string;
  source: string;
  map: string;
  originalAstIdentitiesPreserved: boolean;
}
interface LexicalPacket {
  bindingRows: BindingRow[];
}
interface VueComponent {
  _render(): VNodeRecord;
  [key: string]: unknown;
}
interface VueConstructor {
  new (options: object): VueComponent;
  version: string;
  config: { errorHandler: unknown };
}
interface Renderer {
  renderToString(component: VueComponent): Promise<string>;
}
interface RenderContext {
  _c(tag: string, data: undefined, children: unknown[]): VNodeRecord;
  _v(text: string): unknown;
  _s(value: unknown): string;
}
interface NativeModule {
  render: unknown;
  staticRenderFns: unknown[];
}
interface Host {
  component: VueComponent;
  scope: object;
  state: Record<string, unknown>;
  events: string[];
}
interface Phase {
  phase: string;
  native: unknown;
  reference: unknown;
  nativeEvents: string[];
  referenceEvents: string[];
  renderErrors: unknown[];
}
interface ObservationBase {
  host: string;
  index: number;
  role: string;
  expression: string;
  linkedCode: string;
}
interface Observed extends ObservationBase {
  phases: Phase[];
  error?: undefined;
}
interface Failed extends ObservationBase {
  error: Record<string, string>;
  phases?: undefined;
}
type Observation = Observed | Failed;

const globals = globalThis as unknown as Record<string, unknown>;

function env(name: string): string {
  const value = process.env[name];
  assert.ok(value, `${name} is required`);
  return value;
}

const capture = process.env.VIZE_VUE2_IR_CAPTURE;
if (process.env.VIZE_VUE2_IR_REQUIRED === "1") assert.ok(capture);
const packet = capture ? (JSON.parse(readFileSync(capture, "utf8")) as LexicalPacket) : null;
const baseline = process.env.VIZE_VUE2_IR_BASELINE === "1";
const results: Observation[] = [];
const values: Record<string, number> = {
  a: 6,
  b: 3,
  日本: 4,
  _vm: 101,
  _vm1: 401,
  render: 202,
  render1: 402,
  staticRenderFns: 303,
  staticRenderFns1: 403,
};

function errorRecord(error: unknown): Record<string, string> {
  const record = error as Record<PropertyKey, unknown>;
  return Object.fromEntries(Reflect.ownKeys(record).map((key) => [key, String(record[key])]));
}

function host(Vue: VueConstructor, row: BindingRow, template: object, events: string[]): Host {
  const state: Record<string, unknown> = { ...values };
  if (row.constructor)
    state._vm = function FixtureConstructor(this: { input: unknown }, input: unknown) {
      events.push(`construct:${String(input)}`);
      this.input = input;
    };
  const component = new Vue({ ...template });
  const scope = {};
  for (const { name, role } of row.references) {
    if (role === "context") {
      Object.defineProperty(component, name, {
        configurable: true,
        get() {
          events.push(`context:${name}`);
          return state[name];
        },
      });
      Object.defineProperty(scope, name, {
        get() {
          return component[name];
        },
      });
    } else if (role === "global") {
      Object.defineProperty(scope, name, {
        get() {
          events.push(`global:${name}`);
          return state[name];
        },
      });
    } else {
      Object.defineProperty(scope, name, {
        get() {
          return state[name];
        },
      });
    }
  }
  return { component, scope, state, events };
}

// The oracle evaluates the authored expression in the same JS realm as Vue.
// Foreign-realm objects change Vue 2's _s/isPlainObject behavior. This fixture
// evaluation is never used by the production parser, resolver or emitter.
function oracle(row: BindingRow) {
  const evaluate = compileFunction(`with (scope) { return (${row.expression}); }`, ["scope"]);
  let instance: Host;
  function render(this: RenderContext) {
    return this._c("div", undefined, [this._v(this._s(evaluate(instance.scope)))]);
  }
  render._withStripped = true;
  return {
    template: { render, staticRenderFns: [] },
    bind(value: Host) {
      instance = value;
    },
  };
}

async function observe(
  Vue: VueConstructor,
  renderer: Renderer,
  row: BindingRow,
  native: NativeModule,
  linkedCode: string,
  hostName: string,
  index: number,
  actualEvents: string[],
): Promise<Observed> {
  const referenceEvents: string[] = [];
  const reference = oracle(row);
  const expected = host(Vue, row, reference.template, referenceEvents);
  reference.bind(expected);
  const actual = host(Vue, row, native, actualEvents);
  const saved = new Map();
  const oldErrorHandler = Vue.config.errorHandler;
  const renderErrors: unknown[] = [];
  Vue.config.errorHandler = (error: unknown, _instance: unknown, info: string) =>
    renderErrors.push({ info, error: errorRecord(error) });
  try {
    for (const { name, role } of row.references)
      if (role === "global") {
        saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
        Object.defineProperty(globalThis, name, {
          configurable: true,
          get() {
            actualEvents.push(`global:${name}`);
            return actual.state[name];
          },
        });
      }
    const phases: Phase[] = [];
    for (const phase of ["first", "updated", "ssr"]) {
      if (phase === "updated") actual.state.a = expected.state.a = 7;
      actualEvents.length = referenceEvents.length = renderErrors.length = 0;
      let actualValue: unknown, referenceValue: unknown;
      if (phase === "ssr") {
        actualValue = await renderer.renderToString(actual.component);
        referenceValue = await renderer.renderToString(expected.component);
      } else {
        actualValue = vnode(actual.component._render(), actual.component);
        referenceValue = vnode(expected.component._render(), expected.component);
      }
      phases.push({
        phase,
        native: actualValue,
        reference: referenceValue,
        nativeEvents: actualEvents.slice(),
        referenceEvents: referenceEvents.slice(),
        renderErrors: renderErrors.slice(),
      });
    }
    return {
      host: hostName,
      index,
      role: row.role,
      expression: row.expression,
      linkedCode,
      phases,
    };
  } finally {
    for (const [name, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globals[name];
    }
    Vue.config.errorHandler = oldErrorHandler;
  }
}

for (const [name, version] of Object.entries({ vue26: "2.6.14", vue27: "2.7.16" })) {
  await test(
    `actual Vue ${version} preserves caller-owned lexical and global identities`,
    { skip: !capture },
    async () => {
      assert.ok(packet);
      assert.equal(packet.bindingRows.length, 44);
      const require = createRequire(join(env("VIZE_VUE2_IR_ORACLES_ROOT"), name, "package.json"));
      const Vue: VueConstructor = require("vue");
      const renderer: Renderer = require("vue-server-renderer").createRenderer();
      assert.equal(Vue.version, version);
      const observations: Observation[] = [];
      for (const [index, row] of packet.bindingRows.entries()) {
        assert.equal(row.originalAstIdentitiesPreserved, true);
        assert.deepEqual(JSON.parse(row.map).sourcesContent, [row.source]);
        const actualEvents: string[] = [];
        const local: Record<string, unknown> = Object.fromEntries(
          row.references
            .filter((ref) => ref.role === "local")
            .map((ref) => [ref.name, values[ref.name]]),
        );
        if (row.constructor && Object.hasOwn(local, "_vm"))
          local._vm = function FixtureConstructor(this: { input: unknown }, input: unknown) {
            actualEvents.push(`construct:${String(input)}`);
            this.input = input;
          };
        // Genuine caller declarations are linked before the exact unchanged
        // emitted module. Global cases use actual globalThis properties below.
        globals.__vizeVue2LocalValues = local;
        const prelude = Object.keys(local)
          .map(
            (key) => `const ${key} = globalThis.__vizeVue2LocalValues[${JSON.stringify(key)}];\n`,
          )
          .join("");
        const linkedCode = prelude + row.code;
        let result: Observation;
        try {
          const native: NativeModule = await import(
            `data:text/javascript;base64,${Buffer.from(linkedCode).toString("base64")}#${name}-${index}`
          );
          assert.deepEqual(Object.keys(native).sort(), ["render", "staticRenderFns"]);
          assert.equal(typeof native.render, "function");
          assert.deepEqual(native.staticRenderFns, []);
          result = await observe(Vue, renderer, row, native, linkedCode, name, index, actualEvents);
        } catch (error) {
          result = {
            host: name,
            index,
            role: row.role,
            expression: row.expression,
            linkedCode,
            error: errorRecord(error),
          };
        } finally {
          delete globals.__vizeVue2LocalValues;
        }
        observations.push(result);
        results.push(result);
      }
      // Preserve all 44 complete observations even when the first case fails.
      writeFileSync(env("VIZE_VUE2_IR_LEXICAL_RESULTS"), JSON.stringify(results, null, 2) + "\n");
      const failing = observations.filter(
        (row) =>
          row.error ||
          row.phases.some(
            (phase) =>
              phase.renderErrors.length ||
              !isDeepStrictEqual(phase.native, phase.reference) ||
              !isDeepStrictEqual(phase.nativeEvents, phase.referenceEvents),
          ),
      );
      if (baseline) {
        const expectedFailures = ["global", "local", "mixed"].flatMap((role) =>
          packet.bindingRows
            .filter((row) => row.role === role)
            .slice(0, 9)
            .map((row) => `${role}:${row.expression}`),
        );
        assert.deepEqual(
          failing.map((row) => `${row.role}:${row.expression}`),
          expectedFailures,
          "baseline controls must pass and only the known admitted lexical captures may fail",
        );
        assert.ok(
          failing.some((row) => row.role === "global" && row.expression === "_vm"),
          "baseline must reproduce genuine global receiver capture",
        );
        assert.ok(
          failing.some((row) => row.role === "local" && row.expression === "render" && row.error),
          "baseline must reproduce caller declaration collision",
        );
        assert.ok(
          failing.some((row) => row.role === "global" && row.expression === "staticRenderFns"),
          "baseline must reproduce module declaration capture",
        );
      } else {
        assert.deepEqual(failing, [], `${name}: full lexical/runtime observations differ`);
      }
    },
  );
}
