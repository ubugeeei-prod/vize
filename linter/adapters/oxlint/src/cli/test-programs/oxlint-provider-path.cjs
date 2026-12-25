const fs = require("node:fs");
if (process.argv.includes("--version")) process.stdout.write("Version: 1.86.0\n");
else process.stdout.write(fs.realpathSync(process.argv[1]) + "\n");
