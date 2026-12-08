import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { test } from "node:test";

type ReferenceFixture = {
  id: string;
  hoistStatic?: boolean;
  source: string;
  referenceBindings: Record<string, string>;
};

type ReferencePack = {
  reference: { package: string; version: string; api: string };
  fixtures: ReferenceFixture[];
};

const sortBindingEntries = (left: [string, string], right: [string, string]) =>
  left[0].localeCompare(right[0]);

const stableVueRequire = createRequire(new URL("../../npm/devtools/package.json", import.meta.url));
const compiler = stableVueRequire("@vue/compiler-sfc") as {
  parse(source: string, options: { filename: string }): { descriptor: unknown; errors: unknown[] };
  compileScript(
    descriptor: unknown,
    options: { id: string; hoistStatic?: boolean; inlineTemplate?: boolean },
  ): { bindings: Record<string, string>; content: string };
};
const packageVersion = (stableVueRequire("@vue/compiler-sfc/package.json") as { version: string })
  .version;
const fixtureUrl = new URL(
  "../../crates/vize_atelier_sfc/tests/fixtures/setup_binding_kinds_vue_3_5_35.json",
  import.meta.url,
);
const pack = JSON.parse(readFileSync(fixtureUrl, "utf8")) as ReferencePack;

void test("setup binding reference equals pinned Vue compileScript metadata", () => {
  assert.deepEqual(pack.reference, {
    package: "@vue/compiler-sfc",
    version: "3.5.35",
    api: "compileScript",
  });
  assert.equal(packageVersion, pack.reference.version);

  for (const fixture of pack.fixtures) {
    const parsed = compiler.parse(fixture.source, { filename: `${fixture.id}.vue` });
    assert.deepEqual(parsed.errors, [], fixture.id);
    const compiled = compiler.compileScript(parsed.descriptor, {
      id: fixture.id,
      hoistStatic: fixture.hoistStatic ?? true,
    });
    const actual = Object.fromEntries(
      Object.entries(compiled.bindings).toSorted(sortBindingEntries),
    );
    const expected = Object.fromEntries(
      Object.entries(fixture.referenceBindings).toSorted(sortBindingEntries),
    );
    assert.deepEqual(actual, expected, fixture.id);
  }
});

void test("outer TypeScript initializer wrappers retain the complete pinned Vue runtime props declaration", () => {
  const bytes = readFileSync(
    new URL(
      "../_fixtures/differential/compiler/props-destructure-disabled/wrapped-props.vue3.5.35.json.txt",
      import.meta.url,
    ),
  );
  const reference = JSON.parse(bytes.toString()) as {
    version: string;
    source: string;
    script: string;
    bindings: Record<string, string>;
    runtimeControl: { source: string; script: string; html: string };
  };
  assert.equal(packageVersion, reference.version);
  const fixture = pack.fixtures.find((row) => row.id === "vue-walk-declaration-rules")!;
  assert.equal(reference.source, fixture.source);
  assert.deepEqual(reference.bindings, fixture.referenceBindings);
  for (const [source, inlineTemplate, expected] of [
    [reference.source, true, reference.script],
    [reference.runtimeControl.source, false, reference.runtimeControl.script],
  ] as const) {
    const parsed = compiler.parse(source, { filename: "Wrapped.vue" });
    assert.deepEqual(parsed.errors, []);
    const result = compiler.compileScript(parsed.descriptor, { id: "wrapper", inlineTemplate });
    assert.equal(result.content, expected);
  }
  assert.equal(reference.runtimeControl.html, "<p>7</p>");
  const old = readFileSync(
    new URL(
      "../_fixtures/differential/compiler/setup-binding-kinds-12404/module.expected.txt",
      import.meta.url,
    ),
  );
  const current = readFileSync(
    new URL(
      "../_fixtures/differential/compiler/setup-binding-kinds-12404/module.props-wrapper-14447.expected.txt",
      import.meta.url,
    ),
  );
  assert.equal(
    createHash("sha256").update(old).digest("hex"),
    "e06b6b5ddaf20f00fb9e88cbebc3c170ace5d603dbf2cd1b0927b98d920126be",
  );
  assert.equal(
    createHash("sha256").update(current).digest("hex"),
    "fae47178e8e3d040d302d50c18d284a179267396fe75b3778d9055e54f2c0fd6",
  );
});
