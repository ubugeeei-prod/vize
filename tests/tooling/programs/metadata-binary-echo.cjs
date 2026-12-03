const fs = require("node:fs");
const bytes = Buffer.alloc(65536);
for (let count; (count = fs.readSync(0, bytes, 0, bytes.length, null)); ) {
  fs.writeSync(1, bytes, 0, count);
}
