// Named, controlled byte producer for the transparent observer's transport tests.
process.stderr.write(Buffer.from([0x65, 0x72, 0x72, 0x00, 0xff]));
process.stdin.on("data", (bytes: Buffer) => process.stdout.write(bytes));
process.stdin.on("end", () => {
  process.exitCode = Number(process.argv[2]);
});
