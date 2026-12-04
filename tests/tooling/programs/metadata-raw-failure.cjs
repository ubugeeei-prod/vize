process.stdout.write(Buffer.from([255]));
process.stderr.write("raw-error");
process.exit(7);
