import { SMALLVEC, smallvecFeatures } from "./dependency-contract.mjs";
export { hash } from "./files.mjs";
export const PIN = Object.freeze({
  smallvec: Object.freeze({
    package_id: SMALLVEC.package_id,
    features: Object.freeze({
      base: Object.freeze(smallvecFeatures("base")),
      head: Object.freeze(smallvecFeatures("head")),
    }),
    archive: Object.freeze({
      url: "https://static.crates.io/crates/smallvec/smallvec-1.16.3.crate",
      bytes: 34825,
      sha256: SMALLVEC.archive_sha256,
    }),
  }),
});
