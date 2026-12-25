// Preloaded into every Node process of a run: it notes each Vize native image
// that the process loads and changes nothing.
const { appendFileSync } = require("node:fs");
const path = require("node:path");

const open = process.dlopen.bind(process);
process.dlopen = function (module, file, ...rest) {
  const opened = open(module, file, ...rest);
  if (path.basename(file).startsWith("vize-vitrine"))
    appendFileSync(process.env.V1_NATIVE_RECORD, `${JSON.stringify(file)}\n`);
  return opened;
};
