const s = require(process.argv[2]);
process.exit(s.selected.includes("vize_compiler_vapor") ? 0 : 1);
