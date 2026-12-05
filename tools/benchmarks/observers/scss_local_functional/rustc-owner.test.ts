// Pure metadata binding only. No compilers, process creation or native images.
import assert from "node:assert/strict";
import test from "node:test";
import { verifyRustc } from "./rustc-owner.ts";

const source = "/tmp/source/crates/vize_atelier_sfc/tests/scss_products.rs";
const target = "/tmp/target owner";
const name = "scss_products";
const suffix = "14777f5d0cbf4d68";
const out = target + "/ci/build/vize_atelier_sfc/" + suffix + "/out";
const image = out + "/" + name + "-" + suffix;
const line =
  " Running `/tool/rustc --crate-name " +
  name +
  " --test " +
  source +
  " --out-dir '" +
  out +
  "' -C codegen-units=256 -C extra-filename=-" +
  suffix +
  "`";

test("actual Cargo build output layout binds the declared exact executable and compiler suffix", () => {
  verifyRustc(line, name, source, target, [], image);
});
test("ordinary deps layout remains supported only with the same exact executable binding", () => {
  verifyRustc(
    line.replace(out, target + "/ci/deps"),
    name,
    source,
    target,
    [],
    target + "/ci/deps/" + name + "-" + suffix,
  );
});
for (const [label, command, executable] of [
  ["foreign retained executable", line, "/foreign/" + name + "-" + suffix],
  ["different retained test name", line, out + "/scss_local_variables-" + suffix],
  ["different retained hash", line, out + "/" + name + "-ffffffffffffffff"],
  [
    "different build crate",
    line.replace("/build/vize_atelier_sfc/", "/build/vize_l2/"),
    image.replace("/build/vize_atelier_sfc/", "/build/vize_l2/"),
  ],
  [
    "different build-directory hash",
    line.replace("/" + suffix + "/out", "/ffffffffffffffff/out"),
    image.replace("/" + suffix + "/out", "/ffffffffffffffff/out"),
  ],
  ["missing compiler suffix", line.replace(" -C extra-filename=-" + suffix, ""), image],
  ["duplicate output directory", line.replace(/`$/, " --out-dir '" + out + "'`"), image],
  ["duplicate compiler suffix", line.replace(/`$/, " -C extra-filename=-" + suffix + "`"), image],
  ["explicit output override", line.replace(/`$/, " -o /foreign/overridden`"), image],
  ["attached output override", line.replace(/`$/, " -o/foreign/overridden`"), image],
  [
    "different profile directory",
    line.replace("/ci/build/", "/release/build/"),
    image.replace("/ci/build/", "/release/build/"),
  ],
] as const)
  test("compiler/artifact binding rejects " + label, () => {
    assert.throws(() => verifyRustc(command, name, source, target, [], executable));
  });
