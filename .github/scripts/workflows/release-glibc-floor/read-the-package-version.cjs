const requireFromWorkspace = require("node:module").createRequire(
  require("node:path").resolve("package.json"),
);
console.log(`version=${requireFromWorkspace("./ffi/node/package.json").version}`);
