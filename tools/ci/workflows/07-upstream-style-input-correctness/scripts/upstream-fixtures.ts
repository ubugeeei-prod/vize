export type Dialect = "scss" | "sass" | "less" | "stylus";
export type Attr = { readonly name: string; readonly value: string | null; readonly token: string };
export type Style = {
  readonly open: string;
  readonly body: string;
  readonly lang: Dialect | "css" | "opaque";
  readonly containerIndex: number;
  readonly styleIndex: number;
  readonly attrs: readonly Attr[];
};
export type Fixture = {
  readonly id: string;
  readonly source: string;
  readonly styles: readonly Style[];
};
const lang = (value: string): Attr => ({ name: "lang", value, token: `lang='${value}'` });
const style = (
  open: string,
  body: string,
  language: Style["lang"],
  containerIndex: number,
  styleIndex: number,
  attrs: readonly Attr[] = [],
): Style => ({ open, body, lang: language, containerIndex, styleIndex, attrs });
const bodies: Readonly<Record<Dialect, readonly string[]>> = {
  scss: [
    "$gap: 2px; .card { width: $gap; }",
    "@mixin size { width: 2px; } .card { @include size; }",
    "$name: card; .#{$name} { width: 2px; }",
    ".card { .child { width: 2px; } }",
  ],
  sass: [
    "$gap: 2px\n.card\n  width: $gap\n",
    "=size\n  width: 2px\n.card\n  +size\n",
    "$name: card\n.#{$name}\n  width: 2px\n",
    ".card\n  .child\n    width: 2px\n",
  ],
  less: [
    "@gap: 2px; .card { width: @gap; }",
    ".size() { width: 2px; } .card { .size(); }",
    "@name: card; .@{name} { width: 2px; }",
    ".card { .child { width: 2px; } }",
  ],
  stylus: [
    "gap = 2px\n.card\n  width gap\n",
    "size(n)\n  width n\n.card\n  size(2px)\n",
    "name = 'card'\n.{name}\n  width 2px\n",
    ".card\n  .child\n    width 2px\n",
  ],
};
export const canonical: readonly Fixture[] = (
  ["scss", "sass", "less", "stylus"] satisfies readonly Dialect[]
).flatMap((dialect) =>
  bodies[dialect].map((body, index) => {
    const open = `<style lang='${dialect}'>`;
    return {
      id: `${dialect}-${index}`,
      source: `<!-- 雪😀 -->\r\n<template><div /></template>\r\n${open}${body}</style>`,
      styles: [style(open, body, dialect, 1, 0, [lang(dialect)])],
    };
  }),
);
export const unitAlias: Fixture = {
  id: "alias-layout",
  source:
    "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style>.css {}</style>\r\n<script>export default {}</script>\r\n<style module='雪😀' lang='STYL' scoped>.brace { width: PI; }</style>\r\n<style lang='Sass'>=broken\n  color: (\n</style>",
  styles: [
    style("<style>", ".css {}", "css", 1, 0),
    style("<style module='雪😀' lang='STYL' scoped>", ".brace { width: PI; }", "stylus", 3, 1, [
      { name: "module", value: "雪😀", token: "module='雪😀'" },
      lang("STYL"),
      { name: "scoped", value: null, token: "scoped" },
    ]),
    style("<style lang='Sass'>", "=broken\n  color: (\n", "sass", 4, 2, [lang("Sass")]),
  ],
};
const versionBody = ".card { width: $gap; }";
export const version: Fixture = {
  id: "versions",
  source: `<template><div /></template><style lang='scss'>${versionBody}</style><style lang='scss'>${versionBody}</style>`,
  styles: [
    style("<style lang='scss'>", versionBody, "scss", 1, 0, [lang("scss")]),
    style("<style lang='scss'>", versionBody, "scss", 2, 1, [lang("scss")]),
  ],
};
export const bindings: Fixture = {
  id: "bindings",
  source:
    "<!-- 雪😀 -->\r\n<template><div /></template><style lang='less'>@gap: 2px; .a { width: v-bind( 'size.w' ); content: 'v-bind(hidden)'; height: v-bind(open; }</style>",
  styles: [
    style(
      "<style lang='less'>",
      "@gap: 2px; .a { width: v-bind( 'size.w' ); content: 'v-bind(hidden)'; height: v-bind(open; }",
      "less",
      1,
      0,
      [lang("less")],
    ),
  ],
};
export const aliases: Fixture = {
  id: "aliases",
  source:
    "<!-- 雪😀 -->\r\n<template><div /></template>\r\n<style>.plain {}</style><script>export default {}</script>\r\n<style module='雪' lang='SCSS' scoped>$gap: 2px; .a {width:$gap}</style>\r\n<style lang='Sass'>=size\n  width: 2px\n.a\n  +size\n</style>\r\n<style lang='LESS'>@name: a; .@{name} {width:2px}</style>\r\n<style lang='styl'>gap = 2px\n.a\n  width gap\n</style>\r\n<style lang='STYL'>.braced { width: PI; }</style>",
  styles: [
    style("<style>", ".plain {}", "css", 1, 0),
    style("<style module='雪' lang='SCSS' scoped>", "$gap: 2px; .a {width:$gap}", "scss", 3, 1, [
      { name: "module", value: "雪", token: "module='雪'" },
      lang("SCSS"),
      { name: "scoped", value: null, token: "scoped" },
    ]),
    style("<style lang='Sass'>", "=size\n  width: 2px\n.a\n  +size\n", "sass", 4, 2, [
      lang("Sass"),
    ]),
    style("<style lang='LESS'>", "@name: a; .@{name} {width:2px}", "less", 5, 3, [lang("LESS")]),
    style("<style lang='styl'>", "gap = 2px\n.a\n  width gap\n", "stylus", 6, 4, [lang("styl")]),
    style("<style lang='STYL'>", ".braced { width: PI; }", "stylus", 7, 5, [lang("STYL")]),
  ],
};
export const plain: Fixture = {
  id: "plain-css",
  source:
    "<template><div /></template><style>.plain {}</style><style lang='postcss'>.second {}</style>",
  styles: [
    style("<style>", ".plain {}", "css", 1, 0),
    style("<style lang='postcss'>", ".second {}", "css", 2, 1, [lang("postcss")]),
  ],
};
export const malformed: Fixture = {
  id: "malformed",
  source: "<template><div /></template><style lang='scss'>@mixin broken { width: (;</style>",
  styles: [style("<style lang='scss'>", "@mixin broken { width: (;", "scss", 1, 0, [lang("scss")])],
};
export const comparisons = [...canonical, aliases, plain, malformed];
export const policies: readonly Fixture[] = [
  {
    id: "policy-external",
    source:
      "<template><div /></template><style lang='scss' src='./external.scss'></style><style lang='less'>@gap: 2px; .a {width:@gap}</style>",
    styles: [
      style("<style lang='scss' src='./external.scss'>", "", "scss", 1, 0, [
        lang("scss"),
        { name: "src", value: "./external.scss", token: "src='./external.scss'" },
      ]),
      style("<style lang='less'>", "@gap: 2px; .a {width:@gap}", "less", 2, 1, [lang("less")]),
    ],
  },
  {
    id: "policy-duplicate",
    source:
      "<template><div /></template><style lang='sass' lang='scss'>$gap: 2px; .a {width:$gap}</style>",
    styles: [
      style("<style lang='sass' lang='scss'>", "$gap: 2px; .a {width:$gap}", "scss", 1, 0, [
        lang("sass"),
        lang("scss"),
      ]),
    ],
  },
  {
    id: "policy-opaque",
    source:
      "<template><div /></template><style lang='opaque'>raw @input</style><style lang='scss'>$gap: 2px; .a {width:$gap}</style>",
    styles: [
      style("<style lang='opaque'>", "raw @input", "opaque", 1, 0, [lang("opaque")]),
      style("<style lang='scss'>", "$gap: 2px; .a {width:$gap}", "scss", 2, 1, [lang("scss")]),
    ],
  },
];
