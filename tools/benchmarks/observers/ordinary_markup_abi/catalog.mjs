import { integer } from "./state.mjs";
export const MIXED =
  "<main><template v-if='ok' key='if'><p>α&amp;{{ x }}β</p></template><template v-for='item in xs' :key='item.id'><span>{{ item }}</span></template><pre v-pre><template key='literal' :key='name'>{{ frozen }}</template></pre><i data-id='雪😀'/></main>";
export const HEADER =
  "<section data-id='雪😀'><template key='one'/><div v-pre><template :key='two' key='three'/></div></section>";
export const POLICY =
  "<section><p  id='雪😀'>A &amp; {{ who }} <b>B</b></p><template key='bad'/><img></section>";
function make(id, operation, rows, extra = {}) {
  return {
    id,
    operation,
    rows,
    dom: false,
    document: false,
    flags: false,
    duplicates: false,
    sfc: false,
    default_registry: false,
    ...extra,
  };
}
export const CASES = Object.freeze(
  [
    make("index-empty", "ordinary-view", 0),
    make("index-merged-text", "ordinary-view", 1),
    make("index-headers-16", "ordinary-view", 16),
    make("index-mixed-128", "ordinary-view", 128),
    make("index-wide-2048", "ordinary-view", 2048),
    make("index-deep-64", "ordinary-view", 64),
    make("index-template-error", "ordinary-view", 1),
    make("index-dom-repair", "ordinary-view", 1, { dom: true }),
    make("metadata-document-one", "ranked-metadata", 1, { document: true }),
    make("metadata-full-17", "ranked-metadata", 17),
    make("metadata-document-flags-17", "ranked-metadata", 17, { document: true, flags: true }),
    make("metadata-duplicate-128", "ranked-metadata", 128, { document: true, duplicates: true }),
    make("ordinary-policy-template-16", "public-linter", 16),
    make("ordinary-policy-sfc-128", "public-linter", 128, { sfc: true }),
    make("ordinary-policy-duplicate-128", "public-linter", 128, { duplicates: true }),
    make("default-mixed-128", "public-linter", 128, { default_registry: true }),
  ].map(Object.freeze),
);
export function source(case_) {
  switch (case_.id) {
    case "index-empty":
      return "";
    case "index-merged-text":
      return "<main>α&amp;{{ x }}β<span data-x='雪😀'>tail</span></main>";
    case "index-headers-16":
      return HEADER.repeat(case_.rows);
    case "index-mixed-128":
    case "index-wide-2048":
      return MIXED.repeat(case_.rows);
    case "index-deep-64":
      return (
        "<div>".repeat(case_.rows) +
        "<pre v-pre><p>雪 {{ value }}</p></pre>" +
        "</div>".repeat(case_.rows)
      );
    case "index-template-error":
      return "<div><b><p>x</b></p></div><template key='positive-tail'></template>";
    case "index-dom-repair":
      return "<p><div><template key='a'></template></div></p>";
    default:
      if (case_.operation === "ranked-metadata") return "metadata-fixture";
      const body = POLICY.repeat(case_.rows);
      return case_.sfc
        ? "<script setup>const note = '日本語😀';</script>\r\n<template>" + body + "</template>"
        : body;
  }
}
export const catalog = () => CASES.map((case_) => ({ case: case_, source: source(case_) }));
export function metadataReference(case_) {
  const events = [];
  for (let index = 0; index < case_.rows; index++) {
    const id = case_.duplicates ? (case_.rows - index - 1) % 2 : index;
    for (const [kind, value] of [
      [101, false],
      [102, case_.document],
      [103, case_.flags],
      ...(case_.document ? [[104, case_.flags]] : []),
      [105, case_.flags],
    ])
      events.push({ kind, start: id, end: Number(value), text: "" });
  }
  return {
    events,
    entries: Array.from({ length: case_.rows }, (_, index) => ({
      rank: index % 5,
      name: "observer/ordinary-metadata",
    })),
    original_element: case_.flags,
    original_listener: case_.flags,
  };
}
export function summary(events) {
  let count = 0,
    checksum = 0;
  for (const row of events) {
    integer(row.kind);
    integer(row.start);
    integer(row.end);
    const bytes = Buffer.from(row.text, "utf8");
    count++;
    for (const word of [row.kind, row.start, row.end, bytes.length])
      checksum = Math.imul(checksum ^ word, 16777619) >>> 0;
    for (const byte of bytes) checksum = Math.imul(checksum ^ byte, 16777619) >>> 0;
  }
  return { count, checksum };
}
