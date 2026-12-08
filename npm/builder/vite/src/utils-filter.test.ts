import { test } from "node:test";
import { createFilter } from "./utils/filter.ts";

void test("string glob include matches absolute Vue SFC paths", (t) => {
  const filter = createFilter(["**/*.vue", "../design/**/*.vue"]);

  t.assert.equal(filter("/repo/app/layouts/header-only.vue"), true);
  t.assert.equal(filter("/repo/design/components/Button.vue"), true);
  t.assert.equal(filter("/repo/app/routes/home.ts"), false);
});

void test("string glob exclude matches absolute generated directories", (t) => {
  const filter = createFilter("**/*.vue", ["../node_modules/**", "../.nuxt/**", "../.output/**"]);

  t.assert.equal(filter("/repo/app/pages/index.vue"), true);
  t.assert.equal(filter("/repo/node_modules/pkg/Widget.vue"), false);
  t.assert.equal(filter("/repo/app/.nuxt/components/App.vue"), false);
  t.assert.equal(filter("/repo/app/.output/server/App.vue"), false);
});

void test("plain string filters keep substring semantics", (t) => {
  const filter = createFilter(".custom", ".generated.");

  t.assert.equal(filter("/repo/app/x.custom"), true);
  t.assert.equal(filter("/repo/app/x.generated.custom"), false);
});

void test("global regex filters are stable across repeated calls", (t) => {
  const filter = createFilter(/\.vue$/g, /node_modules/g);

  t.assert.equal(filter("/repo/app/App.vue"), true);
  t.assert.equal(filter("/repo/app/App.vue"), true);
  t.assert.equal(filter("/repo/node_modules/pkg/App.vue"), false);
  t.assert.equal(filter("/repo/node_modules/pkg/App.vue"), false);
});

void test("string filters normalize Windows paths while regex filters see original ids", (t) => {
  const filter = createFilter(["**\\*.vue", /^C:\\/], ["..\\.nuxt\\**"]);
  t.assert.equal(filter("C:\\repo\\pages\\App.vue"), true);
  t.assert.equal(filter("C:\\repo\\pages\\main.ts"), true);
  t.assert.equal(filter("C:\\repo\\.nuxt\\App.vue"), false);
  t.assert.equal(filter("/repo/pages/main.ts"), false);
});

void test("changes to caller-owned pattern arrays stay visible", (t) => {
  const include: (string | RegExp)[] = ["**/*.vue"];
  const exclude: (string | RegExp)[] = ["../.nuxt/**"];
  const filter = createFilter(include, exclude);
  t.assert.equal(filter("/repo/.nuxt/App.vue"), false);
  t.assert.equal(filter("/repo/pages/main.ts"), false);
  include.push("**/*.ts");
  exclude.splice(0, 1, "../pages/**");
  t.assert.equal(filter("/repo/.nuxt/App.vue"), true);
  t.assert.equal(filter("/repo/.nuxt/main.ts"), true);
  t.assert.equal(filter("/repo/pages/main.ts"), false);
  include.splice(0, include.length, "");
  t.assert.equal(filter("/repo/other.css"), true);
  include.length = 0;
  t.assert.equal(filter("/repo/other.css"), false);
});

void test("stateful regexes reset on both accepted and refused requests", (t) => {
  const include = /\.vue$/g;
  const exclude = /node_modules/y;
  const filter = createFilter(["**/*.ts", include], ["../.nuxt/**", exclude]);
  for (const id of ["/repo/App.vue", "/repo/main.css", "node_modules/App.vue"]) {
    include.lastIndex = 7;
    exclude.lastIndex = 7;
    t.assert.equal(filter(id), id === "/repo/App.vue");
    t.assert.equal(include.lastIndex, 0);
    t.assert.equal(exclude.lastIndex, 0);
  }
});
