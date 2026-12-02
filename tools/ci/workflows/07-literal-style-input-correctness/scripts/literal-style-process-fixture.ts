process.stdout.write(Buffer.from([0xff]));
process.stderr.write(Buffer.from([0xfe]));
process.exit(23);
