export type RefusalCode =
  | "language"
  | "incomplete-structure"
  | "comment"
  | "selector"
  | "statement"
  | "indentation"
  | "value"
  | "declaration-after-nested-rule"
  | "expansion";
export type Fixture = Readonly<{
  id: string;
  language: string;
  source: string;
  body: string;
  refusal: Readonly<{ code: RefusalCode; token?: string }> | null;
}>;
export const braced =
  ".card { padding: 2px; &.active { margin: 0 4px; } .child { opacity: 1; } }\n.final { width: 5px; }";
export const sass =
  ".card\n  padding: 2px\n  &.active\n    margin: 0 4px\n  .child\n    opacity: 1\n.final\n  width: 5px\n";
export const stylus =
  ".card\n  padding 2px\n  &.active\n    margin 0 4px\n  .child\n    opacity 1\n.final\n  width 5px\n";
export const nativeCss =
  ".card {\n  padding: 2px;\n}\n.card.active {\n  margin: 0 4px;\n}\n.card .child {\n  opacity: 1;\n}\n\n.final {\n  width: 5px;\n}";
export const scopedCss =
  ".card[data-v-literal] {\n  padding: 2px;\n}\n.card.active[data-v-literal] {\n  margin: 0 4px;\n}\n.card .child[data-v-literal] {\n  opacity: 1;\n}\n\n.final[data-v-literal] {\n  width: 5px;\n}";
export const orderedRules = [
  { selector: ".card", declarations: [{ property: "padding", value: "2px", important: false }] },
  {
    selector: ".card.active",
    declarations: [{ property: "margin", value: "0 4px", important: false }],
  },
  {
    selector: ".card .child",
    declarations: [{ property: "opacity", value: "1", important: false }],
  },
  { selector: ".final", declarations: [{ property: "width", value: "5px", important: false }] },
] as const;
function fixture(id: string, language: string, body: string, refusal: Fixture["refusal"]): Fixture {
  return {
    id,
    language,
    body,
    refusal,
    source: `<!-- 雪😀 -->\r\n<style lang='${language}'>\r\n${body}</style>`,
  };
}
export const fixtures: readonly Fixture[] = [
  ...[
    ["scss", braced],
    ["SCSS", braced],
    ["sass", sass],
    ["Sass", sass],
    ["less", braced],
    ["LESS", braced],
    ["stylus", stylus],
    ["styl", stylus],
    ["STYL", braced],
  ].map((row) => {
    const [language, body] = row;
    if (language === undefined || body === undefined)
      throw new Error("Malformed fixed positive row");
    return fixture(`positive-${language}`, language, body, null);
  }),
  ...(
    [
      ["scss", ".good { width: 1px; } .bad { width: $missing; }", "$missing"],
      ["sass", ".good\n  width: 1px\n.bad\n  width: $missing\n", "$missing"],
      ["less", ".good { width: 1px; } .bad { width: @missing; }", "@missing"],
      ["stylus", ".good\n  width 1px\n.bad\n  width PI\n", "PI"],
    ] as const
  ).map(([language, body, token]) =>
    fixture(`value-${language}`, language, body, { code: "value", token }),
  ),
  ...(
    [
      [
        "scss",
        [
          ["$size: 2px; .a { width: $size; }", "statement", "$size: 2px"],
          [
            ".a { &.active { width: 1px; } width: 2px; }",
            "declaration-after-nested-rule",
            "width: 2px",
          ],
          ["@use 'sheet';", "statement", "@use 'sheet'"],
          [".a { width: calc(1px + 2px); }", "value", "calc(1px + 2px)"],
          ["/*keep*/ .a { width: 1px; }", "comment", "/*keep*/"],
        ],
      ],
      [
        "sass",
        [
          ["$size: 2px\n.a\n  width: $size\n", "statement", "$size: 2px"],
          [
            ".a\n  &.active\n    width: 1px\n  width: 2px\n",
            "declaration-after-nested-rule",
            "width: 2px",
          ],
          ["@use 'sheet'\n", "statement", "@use 'sheet'"],
          [".a\n  width: calc(1px + 2px)\n", "value", "calc(1px + 2px)"],
          ["//keep\n.a\n  width: 1px\n", "comment", "//keep"],
        ],
      ],
      [
        "less",
        [
          ["@size: 2px; .a { width: @size; }", "statement", "@size: 2px"],
          [
            ".a { &.active { width: 1px; } width: 2px; }",
            "declaration-after-nested-rule",
            "width: 2px",
          ],
          [".mixin();", "statement", ".mixin()"],
          [".a { width: 1px + 2px; }", "value", "1px + 2px"],
          ["/*keep*/ .a { width: 1px; }", "comment", "/*keep*/"],
        ],
      ],
      [
        "stylus",
        [
          ["size = 2px\n.a\n  width size\n", "statement", "size = 2px"],
          [
            ".a\n  &.active\n    width 1px\n  width 2px\n",
            "declaration-after-nested-rule",
            "width 2px",
          ],
          ["@import 'sheet'\n", "statement", "@import 'sheet'"],
          [".a\n  width 1px + 2px\n", "value", "1px + 2px"],
          ["//keep\n.a\n  width 1px\n", "comment", "//keep"],
        ],
      ],
    ] as const
  ).flatMap(([language, rows]) =>
    rows.map(([body, code, token], index) =>
      fixture(`evaluation-${language}-${index}`, language, body, { code, token }),
    ),
  ),
  ...(
    [
      ["sass", ".a\n    width: 1px\n  height: 2px\n", "height: 2px"],
      ["sass", ".a\n\twidth: 1px\n", "width: 1px"],
      ["stylus", ".a\n    width 1px\n  height 2px\n", "height 2px"],
      ["stylus", " .a\n   width 1px\n", ".a"],
    ] as const
  ).map(([language, body, token], index) =>
    fixture(`indentation-${index}`, language, body, { code: "indentation", token }),
  ),
  ...(
    [
      [
        "scss",
        ".good {width: 1px;} .bad {width: 2px;",
        ".good {width: 1px;} .item-#{$name} {width: 2px;}",
        ".item-#{$name}",
      ],
      [
        "sass",
        ".good\n  width: 1px\n.bad\n  content: 'unfinished\n",
        ".good\n  width: 1px\n.item-#{$name}\n  width: 2px\n",
        ".item-#{$name}",
      ],
      [
        "less",
        ".good {width: 1px;} .bad {width: 2px;",
        ".good {width: 1px;} .item-@{name} {width: 2px;}",
        ".item-@{name}",
      ],
      [
        "stylus",
        ".good\n  width 1px\n.bad\n  content 'unfinished\n",
        ".good\n  width 1px\n.item-{name}\n  width 2px\n",
        ".item-{name}",
      ],
    ] as const
  ).flatMap(([language, incomplete, interpolation, token]) => [
    fixture(`incomplete-${language}`, language, incomplete, { code: "incomplete-structure" }),
    fixture(`interpolation-${language}`, language, interpolation, { code: "statement", token }),
  ]),
  fixture("css-language", "css", ".a {width: 1px;}", { code: "language" }),
];
