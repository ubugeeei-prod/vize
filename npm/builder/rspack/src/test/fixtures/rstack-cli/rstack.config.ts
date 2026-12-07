import { define } from "rstack";
import { vize } from "@vizejs/rspack-plugin/rstack";

define.extends([vize()]);

define.app({
  source: { entry: { index: "./src/index.ts" } },
  output: { distPath: { root: process.env.VIZE_RSTACK_DIST ?? "dist" }, minify: false },
});

define.test({
  testEnvironment: "happy-dom",
  include: ["src/**/*.rstack.ts"],
});
