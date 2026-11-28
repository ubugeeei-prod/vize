import assert from "node:assert/strict";
import test from "node:test";
import { buildPhaseOracle, assertPhaseOracle } from "./dev-phase-oracle.ts";
import { outputPackets } from "./dev-packets.ts";
import { hmrMetadata, type HmrKind } from "./hmr-metadata.ts";

const url = "/src/components/Item0.vue";
const bridge = (kind: HmrKind = "full-reload", quote = "'") =>
  `const _sfc_main = {};\nexport default _sfc_main;\nif (import.meta.hot) {\n  _sfc_main.__hmrId = "item0";\n  _sfc_main.__hmrUpdateType = ${quote}${kind}${quote};\n  import.meta.hot.accept((mod) => {});\n  import.meta.hot.on("vize:update", (data) => {});\n}\nif (import.meta.hot) {\n  const rerenderRequested = import.meta.hot.data.vizeRerender === true;\n  import.meta.hot.data.vizeRerender = false;\n  if (!rerenderRequested && _sfc_main.__hmrUpdateType === "template-only") {\n    _sfc_main.__hmrUpdateType = "full-reload";\n  }\n  import.meta.hot.on("vize:rerender", (data) => {});\n}\n`;
const packet = (code: string) => outputPackets([url], [{ code }]);

test("component restore expects only the exact generated metadata literal transition", () => {
  for (const quote of ["'", '"']) {
    const cold = packet(bridge("full-reload", quote));
    const restored = packet(bridge("template-only", quote));
    const oracle = buildPhaseOracle(cold, "oneComponentRestore", "client", "component");
    assertPhaseOracle(restored, oracle);
    assert.equal(oracle.expected[0].expectedCanonicalCode, restored[0].canonicalCode);
    assert.equal(oracle.expected[0].expectedSha256, restored[0].sha256);
    assert.equal(oracle.expected[0].transitionWitness?.original.kind, "full-reload");
    assert.equal(oracle.expected[0].transitionWitness?.expected.kind, "template-only");
    assert.equal(oracle.expected[0].transitionWitness?.expected.literalSpan.quote, quote);
    assert.equal(cold[0].hmrMetadata?.kind, "full-reload");
    assert.equal(restored[0].hmrMetadata?.kind, "template-only");
    assert.throws(() => assertPhaseOracle(cold, oracle), /wrong effective HMR metadata kind/);
    assert.throws(
      () =>
        assertPhaseOracle(
          packet(bridge("template-only", quote) + "\nconst unrelated = 1;"),
          oracle,
        ),
      /full canonical body differs/,
    );
    assert.throws(
      () =>
        assertPhaseOracle(
          packet(
            bridge("template-only", quote).replace("rerenderRequested =", "unrelatedRequested ="),
          ),
          oracle,
        ),
      /full canonical body differs/,
    );
    const metadata = restored[0].hmrMetadata;
    assert.ok(metadata);
    assert.throws(
      () =>
        assertPhaseOracle(
          [{ ...restored[0], hmrMetadata: { ...metadata, kind: "full-reload" } }],
          oracle,
        ),
      /metadata witness differs/,
    );
  }
});

test("cold/type phases require full-reload and template edit requires template-only", () => {
  const cold = packet(bridge());
  for (const phase of ["firstLoad", "sharedType", "sharedTypeRestore"] as const) {
    const oracle = buildPhaseOracle(cold, phase, "client", "component");
    assertPhaseOracle(cold, oracle);
    assert.throws(
      () => assertPhaseOracle(packet(bridge("template-only")), oracle),
      /wrong effective HMR metadata kind/,
    );
  }
  const edited = packet(bridge("template-only") + "\nconst renderedEdit = 'edited';");
  const oracle = buildPhaseOracle(cold, "oneComponent", "client", "component");
  assert.equal(oracle.expected[0].comparison, "metadata-only");
  assertPhaseOracle(edited, oracle);
  assert.throws(() => assertPhaseOracle(cold, oracle), /wrong effective HMR metadata kind/);
});

test("wrong field, ordinary string, misplaced and duplicate primary metadata are refused", () => {
  const cold = packet(bridge());
  const oracle = buildPhaseOracle(cold, "oneComponentRestore", "client", "component");
  assert.throws(
    () =>
      assertPhaseOracle(
        packet(
          bridge("template-only").replace(
            ".__hmrUpdateType = 'template-only'",
            ".__otherField = 'template-only'",
          ),
        ),
        oracle,
      ),
    /fallback HMR metadata lacks its primary bridge/,
  );
  assert.throws(
    () =>
      assertPhaseOracle(
        packet(`const user = "_sfc_main.__hmrUpdateType = 'template-only'";`),
        oracle,
      ),
    /wrong effective HMR metadata kind/,
  );
  assert.throws(
    () => hmrMetadata("_sfc_main.__hmrUpdateType = 'template-only';"),
    /outside its generated bridge/,
  );
  assert.throws(() => hmrMetadata(bridge() + bridge()), /multiple primary HMR metadata/);
  assert.throws(
    () => hmrMetadata(bridge().replace("'full-reload'", "'style-only'")),
    /unexpected effective HMR metadata kind/,
  );
  assert.throws(
    () => hmrMetadata(bridge().replace("__hmrId", "__otherId")),
    /exact generated bridge slot/,
  );
  assert.throws(
    () => hmrMetadata(bridge() + "_sfc_main['__hmrUpdateType'] = 'full-reload';"),
    /unexpected HMR metadata assignment form/,
  );
  assert.throws(
    () => hmrMetadata(bridge() + "_sfc_main.__hmrUpdateType += 'full-reload';"),
    /unexpected HMR metadata assignment form/,
  );
});

test("SSR components and entries forbid metadata; restores retain every cold body byte", () => {
  const cold = packet("const _sfc_main = {};\nexport default _sfc_main;");
  const ssr = buildPhaseOracle(cold, "oneComponentRestore", "ssr", "component");
  assertPhaseOracle(cold, ssr);
  assert.throws(
    () => assertPhaseOracle(packet(bridge("template-only")), ssr),
    /wrong effective HMR metadata kind/,
  );
  assert.throws(
    () => assertPhaseOracle(packet(cold[0].code + "\nconst changed = true;"), ssr),
    /full canonical body differs/,
  );
  const entry = buildPhaseOracle(cold, "oneComponent", "client", "entry");
  assertPhaseOracle(cold, entry);
  assert.throws(
    () => assertPhaseOracle(packet(bridge()), entry),
    /wrong effective HMR metadata kind/,
  );
});
