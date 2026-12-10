const fs = require("node:fs");
fs.writeFileSync(process.argv[2], String(process.pid));
const body = JSON.stringify({ jsonrpc: "2.0", id: 1, result: { positionEncoding: "utf-8" } });
if (process.argv[3] === "reply")
  process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body);
process.stdin.resume();
setInterval(() => {}, 1000);
