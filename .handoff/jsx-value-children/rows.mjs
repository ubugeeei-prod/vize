import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import {createRequire} from "node:module";const _r=createRequire("/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/x.js");const {transformSync}=_r("@babel/core");const babelJsx=_r("@vue/babel-plugin-jsx");
import { Vue, window, installed, transformVueJsxVapor } from "/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/runtime.ts";
import {
  surfaceFixtures,
  directiveFixtures,
  linkedFunction,
  materialize,
  observeChildren,
} from "/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/surface.ts";
import { assertInventory, expectation, traceFields } from "/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle/inventory.ts";

const here = "/Users/nishimura/orca/workspaces/vize/v1-e/tests/tooling/jsx-vapor-oracle";
const repoRoot = join(here, "..", "..", "..");
const fixtureDir = join(
  repoRoot,
  "crates",
  "vize_atelier_jsx",
  "tests",
  "vue_jsx_vapor_compat",
  "fixtures",
);
const recordedCorpus = JSON.parse(readFileSync(join(fixtureDir, "corpus.json"), "utf8"));
const verdicts = JSON.parse(readFileSync(join(fixtureDir, "verdicts.json"), "utf8"));
const inventory = readFileSync(
  join(repoRoot, "crates", "vize_atelier_jsx", "tests", "VUE_JSX_VAPOR_COMPAT_INVENTORY.md"),
  "utf8",
);
const babelCorpus = JSON.parse(
  readFileSync(
    join(
      repoRoot,
      "crates",
      "vize_atelier_jsx",
      "tests",
      "babel_compat",
      "fixtures",
      "corpus.json",
    ),
    "utf8",
  ),
);
const babelVerdicts = readFileSync(
  join(repoRoot, "crates", "vize_atelier_jsx", "tests", "babel_compat", "verdicts.rs"),
  "utf8",
);

async function trace(code, functionName, spec, runtime = "vapor", authoredModule = false) {
  const initial = materialize(structuredClone(spec.initial));
  const state = spec.valueMatrix ? Vue.shallowReactive(initial) : Vue.reactive(initial);
  const reads = [];
  const observations = { propPublications: 0 };
  // TSX rows keep erasable type syntax in both emitted modules, as a bundler would receive them.
  const executable = spec.lang === "tsx" ? stripTypeScriptTypes(code) : code;
  const render = linkedFunction(executable, functionName, state, reads, observations);
  if (authoredModule) {
    assert.equal(runtime, "vapor");
    assert.equal(functionName, "App");
    assert.equal(typeof render, "object", `${spec.id}: actual authored component object`);
    assert.equal(render.__vapor, true, `${spec.id}: actual Vapor component role`);
    assert.equal(typeof render.setup, "function", `${spec.id}: authored setup closure`);
  }
  const component = authoredModule
    ? render
    : runtime === "vapor"
      ? Vue.defineVaporComponent({ setup: () => render({}) })
      : { setup: () => () => render({}, []) };
  const app = runtime === "vapor" ? Vue.createVaporApp(component) : Vue.createApp(component);
  if (runtime === "vapor" && spec.componentFixtures?.length) app.use(Vue.vaporInteropPlugin);
  for (const fixture of spec.componentFixtures ?? []) {
    assert.ok(Object.hasOwn(surfaceFixtures, fixture), `${spec.id}: known component fixture`);
    app.component(fixture, surfaceFixtures[fixture]);
  }
  // VDOM resolves directives by registered name; Vapor reads the in-scope binding.
  for (const [name, directive] of Object.entries(directiveFixtures)) app.directive(name, directive);
  const warnings = [];
  app.config.warnHandler = (message) => warnings.push(message);
  app.config.errorHandler = (error) => warnings.push(String(error));
  const host = window.document.createElement("div");
  window.document.body.append(host);
  const identities = new WeakMap();
  let nextIdentity = 0;
  const events = [];

  function snapshot() {
    const elements = [...host.querySelectorAll("*")];
    for (const element of elements) {
      if (!identities.has(element)) identities.set(element, nextIdentity++);
    }
    return {
      dom: observeChildren(host),
      text: host.textContent,
      elementIdentities: elements.map((element) => identities.get(element)),
      warnings: [...warnings],
      events: structuredClone(events),
      ...(spec.expectedReads ? { reads: [...reads] } : {}),
      ...(spec.expectedPropPublications ? { propPublications: observations.propPublications } : {}),
    };
  }

  // An error escaping the runtime is an observation like an error-handler report.
  // Actions stay synchronous so receipts read the DOM right after them.
  const uncaught = (error) => warnings.push(`uncaught: ${String(error)}`);
  const observe = (action) => {
    try {
      action();
    } catch (error) {
      uncaught(error);
    }
  };
  try {
    observe(() => app.mount(host));
    await Vue.nextTick();
    const phases = [snapshot()];
    for (const step of spec.steps) {
      if (Object.hasOwn(step, "patch")) {
        assert.deepEqual(Object.keys(step), ["patch"], `${spec.id}: update shape`);
        observe(() => Object.assign(state, materialize(structuredClone(step.patch))));
      } else {
        assert.deepEqual(Object.keys(step), ["event"], `${spec.id}: event shape`);
        assert.deepEqual(
          Object.keys(step.event).sort(),
          step.event.assign ? ["assign", "selector", "type"] : ["selector", "type"],
          `${spec.id}: event descriptor`,
        );
        const target = host.querySelector(step.event.selector);
        assert.notEqual(target, null, `${spec.id}: event target ${step.event.selector}`);
        if (step.event.assign) {
          for (const [property, value] of Object.entries(step.event.assign)) {
            assert.ok(property in target, `${spec.id}: event target property ${property}`);
            target[property] = materialize(structuredClone(value));
          }
        }
        // Vue's VDOM invoker drops events stamped no later than its attachment;
        // a real interaction always follows the mount by at least one tick of the clock.
        await new Promise((resolve) => setTimeout(resolve, 2));
        const event = new window.Event(step.event.type, { bubbles: true, cancelable: true });
        let dispatchResult;
        observe(() => (dispatchResult = target.dispatchEvent(event)));
        const receipt = {
          selector: step.event.selector,
          type: step.event.type,
          defaultPrevented: event.defaultPrevented,
          dispatchResult,
        };
        if (step.event.assign) receipt.assigned = structuredClone(step.event.assign);
        if (target instanceof window.HTMLInputElement) {
          receipt.input = { value: target.value, checked: target.checked };
        }
        events.push(receipt);
      }
      await Vue.nextTick().catch(uncaught);
      phases.push(snapshot());
    }
    observe(() => app.unmount());
    await Vue.nextTick();
    if (host.childNodes.length) phases.at(-1).warnings.push("uncaught: incomplete unmount");
    return phases;
  } finally {
    host.remove();
  }
}

function vaporReferenceCode(spec) {
  const result = transformVueJsxVapor(
    spec.source,
    `/semantic-oracle/${spec.id}.${spec.lang ?? "jsx"}?vapor=true`,
  );
  assert.equal(typeof result.code, "string", `${spec.id}: oracle output`);
  return result.code;
}

// The linked Babel row's plugin options apply; TSX keeps its types for the linker to erase.
function babelReferenceCode(spec) {
  const row = babelCorpus.cases.find(({ id }) => id === spec.babelCorpusId);
  const result = transformSync(spec.source, {
    configFile: false,
    babelrc: false,
    filename: `/semantic-oracle/${spec.id}.${spec.lang ?? "jsx"}`,
    // syntax-jsx stands aside when TypeScript is enabled, so TSX names both.
    parserOpts: spec.lang === "tsx" ? { plugins: ["typescript", "jsx"] } : {},
    plugins: [[babelJsx, row.babelOptions ?? {}]],
  });
  assert.equal(typeof result?.code, "string", `${spec.id}: Babel oracle output`);
  return result.code;
}

function changedFields(left, right) {
  return traceFields.filter(
    (field) =>
      !isDeepStrictEqual(
        left.map((phase) => phase[field]),
        right.map((phase) => phase[field]),
      ),
  );
}

function assertBehavior(spec, phases, side = "") {
  const expectedElementIdentities = expectation(spec, side, "elementIdentities");
  const expectedText = expectation(spec, side, "text");
  const expectedWarnings = expectation(spec, side, "warnings");
  assert.deepEqual(
    phases.map(({ warnings }) => warnings),
    expectedWarnings ?? phases.map(() => []),
    `${spec.id}: runtime diagnostics`,
  );
  assert.equal(phases.length, spec.steps.length + 1, `${spec.id}: initial render plus updates`);
  assert.deepEqual(
    phases.map(({ text }) => text),
    expectedText,
    `${spec.id}: visible update trace`,
  );
  assert.deepEqual(
    phases.map(({ elementIdentities }) => elementIdentities),
    expectedElementIdentities,
    `${spec.id}: element update identity trace`,
  );
  if (expectation(spec, side, "dom")) {
    assert.deepEqual(
      phases.map(({ dom }) => dom),
      expectation(spec, side, "dom"),
      `${spec.id}: complete DOM trace`,
    );
  }
  if (spec.expectedReads) {
    assert.deepEqual(
      phases.map(({ reads }) => reads),
      spec.expectedReads,
      `${spec.id}: source evaluation order and count`,
    );
  }
  if (spec.expectedPropPublications) {
    assert.deepEqual(
      phases.map(({ propPublications }) => propPublications),
      spec.expectedPropPublications,
      `${spec.id}: one prop publication per effect`,
    );
  }
  if (expectation(spec, side, "events")) {
    assert.deepEqual(
      phases.map(({ events }) => events),
      expectation(spec, side, "events"),
      `${spec.id}: dispatched event trace`,
    );
  } else {
    assert(
      phases.every(({ events }) => events.length === 0),
      `${spec.id}: unexpected events`,
    );
  }
}


const {compileJsx}=createRequire(process.env.PUB??"/private/tmp/claude-501/s/247309715864/scratchpad/jsx/pub/x.js")("@vizejs/native");
const ids=process.argv.slice(2);
const names=["zero","''","NaN","null","undef","false","true","array","vnode","zero"];
for(const spec of recordedCorpus.cases){
  if(!ids.some(i=>spec.id===i))continue;
  console.log("##",spec.id,spec.source);
  const ref=await trace(vaporReferenceCode(spec),"App",spec);
  const T={refVapor:ref};
  const c=compileJsx(spec.source,{filename:"a.jsx",jsxMode:"vapor"});
  if(c.errors.length)console.log("vapor ERR",c.errors);else T.vapor=await trace(c.code,"App",spec,"vapor",true);
  if(spec.babelCorpusId){
    T.babel=await trace(babelReferenceCode(spec),"App",spec,"vdom");
    const o=babelCorpus.cases.find(({id})=>id===spec.babelCorpusId).babelOptions;
    const d=compileJsx(spec.source,{filename:"a.jsx",jsxCompat:(o&&Object.keys(o).some(k=>k!=="optimize"))||spec.vdomCompat==="babel"?"babel":"native"});
    T.vdom=await trace(d.code,"App",spec,"vdom");
    if(process.env.SHOW)console.log(d.code,"\n--babel\n",babelReferenceCode(spec));
  }
  if(process.env.SHOW)console.log("--vapor\n",c.code,"\n--refvapor\n",vaporReferenceCode(spec));
  const f=p=>JSON.stringify([p.dom,p.warnings]);
  let pw={};
  ref.forEach((_,i)=>{for(const [a,b] of [["vapor","refVapor"],["vdom","babel"]]){ if(!T[a])continue; const x=f(T[a][i]),y=f(T[b][i]); if(x!==y)console.log("  ",names[i]??i,a,x.slice(0,420),"\n        ",b,y.slice(0,420)); }});
}
await window.happyDOM.close();
