process.stdout.write(Buffer.from([0, 255]));
process.stderr.write("binary-failure");
process.exit(3);
