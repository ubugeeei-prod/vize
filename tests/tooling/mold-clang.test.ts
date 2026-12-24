import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const launcher = fileURLToPath(
  new URL("../../tools/support/launchers/mold-clang.sh", import.meta.url),
);

test(
  "the dev-shell linker uses mold for development builds only",
  { skip: process.platform === "win32" },
  (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vize-mold-clang-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, "clang"), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    const link = (args: string[], mold: string) =>
      execFileSync(launcher, args, {
        env: { PATH: `${root}${path.delimiter}${process.env.PATH ?? ""}`, VIZE_MOLD: mold },
        encoding: "utf8",
      })
        .trimEnd()
        .split("\n");
    const mold = "/nix/store/mold/bin/ld64.mold";
    const output = (profile: string) => ["a b.o", "-o", `/work/release/target/${profile}/vize`];
    const responseFile = (profile: string) => {
      const file = path.join(root, `${profile}-arguments`);
      fs.writeFileSync(file, output(profile).join("\n"));
      return [`@${file}`];
    };
    for (const args of [
      output("debug"),
      output("ci"),
      responseFile("debug"),
      ["-install_name", "@rpath/libvize.dylib", ...output("debug")],
      ["-o", "/work/target/debug/build/release-1/build_script_build-1"],
    ]) {
      assert.deepEqual(link(args, mold), [`-fuse-ld=${mold}`, ...args]);
      assert.deepEqual(link(args, ""), args);
    }
    for (const args of [
      output("release"),
      output("ci-opt"),
      responseFile("release"),
      ["-o", "/work/target/release/deps/vize-1"],
      ["-o", "/work/target/aarch64-apple-darwin/ci-opt/examples/demo-1"],
      ["-o", "/work/target/release/build/vize-1/build_script_build-1"],
    ])
      assert.deepEqual(link(args, mold), args);
  },
);
