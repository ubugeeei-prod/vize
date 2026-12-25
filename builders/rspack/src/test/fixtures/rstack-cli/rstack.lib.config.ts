import { define } from "rstack";
import { vize } from "@vizejs/rspack-plugin/rstack";

define.extends([vize({ targets: ["lib"] })]);

define.lib({
  lib: [{ format: "esm", syntax: "es2022" }],
  source: { entry: { index: "./src/lib.ts" } },
  output: {
    target: "web",
    // The fixture has no manifest of its own, so name the peer explicitly.
    externals: ["vue"],
    distPath: { root: process.env.VIZE_RSTACK_DIST ?? "dist" },
    minify: false,
  },
});
