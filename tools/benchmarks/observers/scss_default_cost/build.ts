import assert from "node:assert/strict";
import path from "node:path";
import {
  Commands,
  authenticateImage,
  physical,
  readCargoMessages,
  retainCargoExecutables,
  save,
  successful,
  type Image,
} from "../scss_local_functional/protocol.ts";
import { verifyOptimizedRustc } from "./cost-protocol.ts";

export async function acquire(
  commands: Commands,
  role: string,
  source: string,
  target: string,
  roleOut: string,
  env: NodeJS.ProcessEnv,
  prefixes: Set<string>,
  compiler: string,
  retained: Image[],
): Promise<Image[]> {
  const built = await commands.run(
    `${role}-cargo-build`,
    "cargo",
    [
      "test",
      "--locked",
      "--profile",
      "ci-opt",
      "--no-run",
      "-p",
      "vize_atelier_sfc",
      "--features",
      "original-scss-products,davinci_harness/instruction-counts",
      "--test",
      "scss_default_cost",
      "--test",
      "scss_products",
      "--message-format=json-render-diagnostics",
      "-vv",
    ],
    source,
    { ...env, CARGO_TARGET_DIR: target },
    20 * 60_000,
  );
  // Quiescence precedes ALL harvest. Retain ALL safe reported images before
  // status, parser/profile/owner guards; a refusal still uploads every byte.
  const parsed = readCargoMessages(physical(built.stdout), prefixes);
  const acquired = retainCargoExecutables(parsed, target, roleOut);
  retained.push(...acquired.images);
  save(path.join(roleOut, "cargo-acquisition.json"), { parsed, acquired });
  successful(built);
  assert.deepEqual(parsed.refusals, []);
  assert.deepEqual(acquired.refusals, []);
  assert.equal(acquired.images.length, 2);
  for (const image of acquired.images) {
    const artifact = image.artifact as {
      target: { name: string; src_path: string; kind: string[]; crate_types: string[] };
      features: string[];
      profile: unknown;
      manifest_path: string;
      package_id: string;
      fresh: boolean;
    };
    const name = artifact.target.name;
    assert(["scss_default_cost", "scss_products"].includes(name));
    const src = path.join(source, `crates/vize_atelier_sfc/tests/${name}.rs`);
    assert.equal(artifact.target.src_path, src);
    assert.deepEqual(artifact.target.kind, ["test"]);
    assert.deepEqual(artifact.target.crate_types, ["bin"]);
    assert.equal(artifact.manifest_path, path.join(source, "crates/vize_atelier_sfc/Cargo.toml"));
    assert(
      artifact.package_id.startsWith(
        "path+file://" + path.join(source, "crates/vize_atelier_sfc") + "#",
      ),
    );
    assert.equal(artifact.fresh, false);
    const features = ["default", "native", "original-scss-products"];
    assert.deepEqual([...artifact.features].sort(), features.sort());
    assert.deepEqual(artifact.profile, {
      opt_level: "3",
      debuginfo: 0,
      debug_assertions: false,
      overflow_checks: false,
      test: true,
    });
    save(
      path.join(roleOut, name + "-rustc-owner.json"),
      verifyOptimizedRustc(
        physical(built.stderr).toString(),
        name,
        src,
        target,
        features,
        image.original,
        compiler,
      ),
    );
    authenticateImage(image);
  }
  return acquired.images;
}
