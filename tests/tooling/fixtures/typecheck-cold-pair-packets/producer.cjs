const stdout = Buffer.from(process.argv[2], "base64");
const stderr = Buffer.from(process.argv[3], "base64");
process.stdout.write(stdout.subarray(0, 17));
process.stderr.write(stderr.subarray(0, 1));
setTimeout(() => {
  process.stdout.write(stdout.subarray(17));
  process.stderr.write(stderr.subarray(1));
  process.exitCode = 1;
}, 20);
