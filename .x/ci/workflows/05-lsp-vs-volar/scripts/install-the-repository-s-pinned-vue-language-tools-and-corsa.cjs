const requireFromWorkspace = require("node:module").createRequire(
  require("node:path").resolve("package.json"),
);
console.log(requireFromWorkspace("./.x/benchmarks/typecheck-hosts/package.json").dependencies.tsrs);
