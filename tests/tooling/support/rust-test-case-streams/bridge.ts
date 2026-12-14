import { fileURLToPath } from "node:url";
import { runRustCaseCommand } from "../../../../tools/support/compat/github/rust-test-cases.ts";

const output = process.env.VIZE_RUST_STREAM_PACKET;
if (!output) throw new Error("VIZE_RUST_STREAM_PACKET is required");

process.exitCode = await runRustCaseCommand({
  command: [process.execPath, fileURLToPath(new URL("./child.ts", import.meta.url))],
  packages: ["vize"],
  label: "Native Rust stream fixture",
  output,
});
