// Exact successor layer over the frozen f83 compatibility owners.
// Byte custody only; no runtime, source or native-admission certificate.
export const baseCommit = "f83cda518674e7dfb1fcb4fcb806640205617a7c";
export const retainedSlotConsumerCases = [
  {
    source: "crates/vize_canon/src/projection/expr.rs",
    before: "tests/_fixtures/retained-slot-consumer-custody/canon-expr.before.rs.fixture",
    digest: "5f8b8fb60caa5a02e123a9edea162021fe2d9625b83598fe6f673fbc62700a21",
    addition:
      "        Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => {\n            render_expr::project(document, dialect, host)\n        }\n",
  },
  {
    source: "crates/vize_atelier_vapor/src/l3/retained.rs",
    before: "tests/_fixtures/retained-slot-consumer-custody/vapor-retained.before.rs.fixture",
    digest: "c4ef884550d7a08e3f81dbf87cc8b5fbd0b185c8d5ea7a34d94e71995ae99d3a",
    addition:
      "                    Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => {\n                        retained.render_expr(host, &mut pending)\n                    }\n",
  },
  {
    source: "crates/vize_patina/src/plugin_batch/document.rs",
    before: "tests/_fixtures/retained-slot-consumer-custody/patina-document.before.rs.fixture",
    digest: "6fa6bb7171c44bf36a42f7c8ace8dde9f6151ea90172c5bd584292fecdf437a7",
    addition:
      "            Op::DefaultSlotValue(host) | Op::SlotObjectProperties(host) => {\n                self.render_expr(host, parent)\n            }\n",
  },
] as const;

export function recoverRetainedSlotExtensions(path: string, source: string): string {
  const entry = retainedSlotConsumerCases.find((entry) => entry.source === path);
  if (!entry) return source;
  const at = source.indexOf(entry.addition);
  if (at < 0 || source.indexOf(entry.addition, at + entry.addition.length) >= 0) {
    throw new Error(`missing or repeated reviewed retained-slot extension: ${entry.source}`);
  }
  return source.slice(0, at) + source.slice(at + entry.addition.length);
}
