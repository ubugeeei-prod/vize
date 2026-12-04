/** Source plan census only; no addon, process runner, or network calls. */
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

type Plan = {
  counts: {
    sources: number;
    casesPerImage: number;
    images: number;
    freshProcesses: number;
    plannedCompileCalls: number;
  };
  images: { id: string; sourceRef: string; sourceTree: string }[];
  sources: { id: string; source: string }[];
  cases: {
    id: string;
    sourceId: string;
    options: { lang: string; jsxMode: string; jsxCompat: string; sourceMap: boolean };
  }[];
};
const plan = JSON.parse(fs.readFileSync(new URL("./plan.json", import.meta.url), "utf8")) as Plan;

function census(value: Plan) {
  assert.equal(value.sources.length, 4);
  assert.equal(new Set(value.sources.map((source) => source.id)).size, 4);
  assert.equal(new Set(value.sources.map((source) => source.source)).size, 4);
  assert.equal(value.images.length, 2);
  assert.deepEqual(
    value.images.map((image) => image.sourceRef),
    ["eed97573d36431751e11f326b17287b07b15ded2", "fb78a6adcdf6f0036226ba60deab5e73a074c8b9"],
  );
  assert.equal(value.cases.length, 16);
  assert.equal(new Set(value.cases.map((row) => row.id)).size, 16);
  const expected = value.sources.flatMap((source) =>
    ["native", "babel"].flatMap((jsxCompat) =>
      [false, true].map((sourceMap) => ({
        id: `${source.id}--${jsxCompat}-${sourceMap ? "mapped" : "unmapped"}`,
        sourceId: source.id,
        options: { lang: "jsx", jsxMode: "vdom", jsxCompat, sourceMap },
      })),
    ),
  );
  assert.deepEqual(value.cases, expected);
  assert.equal(value.counts.sources, 4);
  assert.equal(value.counts.casesPerImage, 16);
  assert.equal(value.counts.images, 2);
  assert.equal(value.counts.freshProcesses, 32);
  assert.equal(value.counts.plannedCompileCalls, 32);
}

test("the exact two-image Native/Babel mapped/unmapped plan has32 fresh actors", () =>
  census(plan));
test("missing/duplicate/reordered/changed-option rows cannot silently alter the census", () => {
  assert.throws(() => census({ ...plan, cases: plan.cases.slice(1) }));
  const first = plan.cases[0];
  const second = plan.cases[1];
  assert.ok(first && second);
  assert.throws(() => census({ ...plan, cases: [first, ...plan.cases.slice(0, 15)] }));
  assert.throws(() => census({ ...plan, cases: [second, first, ...plan.cases.slice(2)] }));
  assert.throws(() =>
    census({
      ...plan,
      cases: [{ ...first, options: { ...first.options, sourceMap: true } }, ...plan.cases.slice(1)],
    }),
  );
});
