process.stdout.write(Buffer.from([0, 255, 10]));
process.stderr.write(Buffer.from([128, 0]));
process.exitCode = 2;
