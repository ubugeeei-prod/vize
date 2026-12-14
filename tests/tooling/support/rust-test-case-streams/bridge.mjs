import { fileURLToPath } from "node:url";
import { runRustCaseCommand } from "../../../../tools/support/compat/github/rust-test-cases.ts";

process.exitCode = await runRustCaseCommand({
  command: [process.execPath, fileURLToPath(new URL("./child.mjs", import.meta.url))],
  packages: ["vize"],
  label: "Native Rust stream fixture",
  output: process.env.VIZE_RUST_STREAM_PACKET,
});
