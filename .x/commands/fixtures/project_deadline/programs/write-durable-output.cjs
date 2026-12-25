require("node:fs").writeFileSync(process.argv[2], String(process.pid));
process.stdout.write("durable-prefix");
process.stderr.write("durable-error");
setInterval(() => {}, 1000);
