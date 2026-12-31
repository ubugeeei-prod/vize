import { describe, test } from "node:test";
import assert from "node:assert/strict";
import "./../test/setup.ts";
import { applyRuleCloning } from "./ruleCloning.ts";

void describe("applyRuleCloning", () => {
  void test("does nothing when no vize loader is found", () => {
    const rules = [{ test: /\.css$/, use: ["style-loader", "css-loader"] }];
    const result = applyRuleCloning(rules as never, true);

    assert.equal(result.applied, false);
    assert.equal(result.clonedCount, 0);
  });

  void test("does nothing when .vue rule already has oneOf", () => {
    const rules = [
      {
        test: /\.vue$/,
        oneOf: [
          { resourceQuery: /type=style/, use: ["some-loader"] },
          { use: [{ loader: "@vizejs/rspack-plugin/loader" }] },
        ],
      },
    ];
    const result = applyRuleCloning(rules as never, true);

    assert.equal(result.applied, false);
  });

  void test("clones CSS rule and builds oneOf (nativeCss)", () => {
    const rules = [
      { test: /\.css$/, use: ["style-loader", "css-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);

    assert.equal(result.applied, true);
    assert.ok(result.clonedCount >= 1);

    // The .vue rule should now have oneOf
    const vueRule = rules[1] as Record<string, unknown>;
    assert.ok(Array.isArray(vueRule.oneOf));

    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;

    // Last entry should be the main loader fallback
    const mainBranch = oneOf[oneOf.length - 1];
    const use = mainBranch.use as Array<Record<string, unknown>>;
    assert.equal(use[0].loader, "@vizejs/rspack-plugin/loader");

    // CSS rule should now have vue exclusion
    const cssRule = rules[0] as Record<string, unknown>;
    assert.ok(cssRule.resourceQuery);
  });

  void test("clones SCSS rule alongside CSS (nativeCss)", () => {
    const rules = [
      { test: /\.css$/, use: ["style-loader", "css-loader"] },
      { test: /\.scss$/, use: ["style-loader", "css-loader", "sass-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);

    assert.equal(result.applied, true);

    const vueRule = rules[2] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;

    // Should have cloned CSS + SCSS + possibly fallback + main loader
    assert.ok(oneOf.length >= 3);

    // Find the SCSS cloned rule
    const scssClone = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=scss");
    });
    assert.ok(scssClone, "should have a cloned SCSS rule");

    // The SCSS clone should have scope-loader first, user loaders in the middle, style-loader last
    const scssUse = scssClone!.use as Array<string | Record<string, unknown>>;
    const firstLoader = scssUse[0] as Record<string, unknown>;
    assert.equal(firstLoader.loader, "@vizejs/rspack-plugin/scope-loader");
    const lastLoader = scssUse[scssUse.length - 1] as Record<string, unknown>;
    assert.equal(lastLoader.loader, "@vizejs/rspack-plugin/style-loader");

    // Both original rules should have vue exclusion
    assert.ok((rules[0] as Record<string, unknown>).resourceQuery);
    assert.ok((rules[1] as Record<string, unknown>).resourceQuery);
  });

  void test("generates css/auto type for native CSS cloned rules", () => {
    const rules = [
      { test: /\.scss$/, use: ["sass-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);
    assert.equal(result.applied, true);

    const vueRule = rules[1] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;

    const styleRule = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=scss") && r.type === "css/auto";
    });
    assert.ok(styleRule);
    assert.equal(styleRule!.type, "css/auto");
  });

  void test("generates css/module type for native CSS module style requests", () => {
    const rules = [
      { test: /\.css$/, use: ["css-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);
    assert.equal(result.applied, true);

    const vueRule = rules[1] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;
    const cssModuleRule = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=css&module=true");
    });

    assert.ok(cssModuleRule);
    assert.equal(cssModuleRule!.type, "css/module");
  });

  void test("always adds a CSS fallback rule for plain <style>", () => {
    const rules = [
      { test: /\.scss$/, use: ["sass-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);
    assert.equal(result.applied, true);

    const vueRule = rules[1] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;

    // Should have a fallback that matches lang=css
    const cssFallback = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=css");
    });
    assert.ok(cssFallback, "should have a CSS fallback rule");
  });

  void test("preserves original rule type in clone", () => {
    const rules = [
      { test: /\.css$/, type: "css/module", use: ["css-loader"] },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    const result = applyRuleCloning(rules as never, true);
    assert.equal(result.applied, true);

    const vueRule = rules[1] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;
    const cssClone = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=css");
    });
    assert.ok(cssClone);
    assert.equal(cssClone!.type, "css/module");
  });

  void test("scopes extracted CSS after preprocessing and before JavaScript conversion", () => {
    for (const cssLoader of [
      "css-loader",
      "/project/node_modules/css-loader/dist/cjs.js",
      "C:\\project\\node_modules\\css-loader\\dist\\cjs.js",
    ]) {
      const rules = [
        {
          test: /\.scss$/,
          type: "javascript/auto",
          use: ["extract-loader", cssLoader, "sass-loader"],
        },
        { test: /\.vue$/, loader: "@vizejs/rspack-plugin/loader" },
      ];
      applyRuleCloning(rules as never, false);
      const branches = (
        rules[1] as unknown as { oneOf: { use: (string | { loader: string })[] }[] }
      ).oneOf;
      assert.deepEqual(
        branches[0].use.map((use) => (typeof use === "string" ? use : use.loader)),
        [
          "extract-loader",
          cssLoader,
          "@vizejs/rspack-plugin/scope-loader",
          "sass-loader",
          "@vizejs/rspack-plugin/style-loader",
        ],
      );
    }
  });

  void test("deep clones use entries to avoid mutating originals", () => {
    const originalOptions = { modules: true };
    const rules = [
      {
        test: /\.css$/,
        use: [{ loader: "css-loader", options: originalOptions }],
      },
      {
        test: /\.vue$/,
        use: [{ loader: "@vizejs/rspack-plugin/loader" }],
      },
    ];

    applyRuleCloning(rules as never, true);

    const vueRule = rules[1] as Record<string, unknown>;
    const oneOf = vueRule.oneOf as Array<Record<string, unknown>>;
    const cssClone = oneOf.find((r) => {
      const rq = r.resourceQuery as RegExp;
      return rq && rq.test("vue&type=style&index=0&lang=css");
    });
    const clonedUse = cssClone!.use as Array<Record<string, unknown>>;
    // index 0 is scope-loader, index 1 is the cloned user loader
    const clonedLoader = clonedUse[1] as Record<string, unknown>;

    // Mutating the clone should not affect the original
    (clonedLoader.options as Record<string, unknown>).modules = false;
    assert.equal(originalOptions.modules, true);
  });
});

const lightning = "builtin:lightningcss-loader";
const scope = { loader: "@vizejs/rspack-plugin/scope-loader" };
const style = { loader: "@vizejs/rspack-plugin/style-loader" };

function styleBranches(use: unknown[], native: boolean) {
  const rules = [
    { test: /\.scss$/, use },
    { test: /\.vue$/, loader: "@vizejs/rspack-plugin/loader" },
  ];
  applyRuleCloning(rules as never, native);
  return (suffix: string) => {
    const query = "?vue&type=style&index=0&lang=scss" + suffix;
    const rule = rules[suffix.includes("&src") ? 2 : 1] as {
      oneOf?: { resourceQuery: RegExp; use: unknown[]; type?: string }[];
    };
    const branch = rule.oneOf?.find((entry) => entry.resourceQuery?.test(query));
    assert.ok(branch, query);
    return branch;
  };
}

void test("only scoped style clones move before adjacent Lightning CSS", () => {
  const transform = { loader: lightning, options: { targets: "Chrome 120", exclude: 8 } };
  const use = [transform, "sass-loader"];
  const branch = styleBranches(use, true);
  for (const suffix of ["", "&src"]) {
    const scoped = branch("&scoped=x" + suffix);
    assert.equal(scoped.type, "css/auto");
    assert.deepEqual(scoped.use, [transform, scope, "sass-loader", style]);
    assert.notEqual(scoped.use[0], transform);
    const module = branch("&module=theme&scoped=x" + suffix);
    assert.equal(module.type, "css/module");
    assert.deepEqual(module.use, scoped.use);
    assert.deepEqual(branch("&vars=x" + suffix).use, [scope, ...use, style]);
    assert.deepEqual(branch("&scoped=" + suffix).use, [scope, ...use, style]);
  }
  assert.deepEqual(use, [transform, "sass-loader"]);
});

void test("scoped clones keep css-loader before Lightning CSS and preserve import processing", () => {
  for (const importLoaders of [0, 1, 2]) {
    const css = { loader: "css-loader", options: { importLoaders } };
    const use = ["extract-loader", css, lightning, "sass-loader"];
    const branch = styleBranches(use, false);
    assert.deepEqual(branch("&scoped=x").use, [
      "extract-loader",
      { loader: "css-loader", options: { importLoaders: importLoaders === 2 ? 3 : importLoaders } },
      lightning,
      scope,
      "sass-loader",
      style,
    ]);
    assert.deepEqual(branch("").use, [
      "extract-loader",
      css,
      scope,
      lightning,
      "sass-loader",
      style,
    ]);
    assert.equal(css.options.importLoaders, importLoaders);
  }
});

void test("scope placement does not cross PostCSS, custom loaders or a similarly named loader", () => {
  for (const loader of ["postcss-loader", "custom-loader", "lightningcss-loader"]) {
    const use = [loader, lightning, "sass-loader"];
    assert.deepEqual(styleBranches(use, true)("&scoped=x").use, [scope, ...use, style]);
  }
});
