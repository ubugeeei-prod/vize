// Installed as <scratch>/fake-host.cjs; reads <scratch>/mode and the vize manifest
// of the <scratch>/work/demo corpus that the replay hosts program rewrites.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const manifest = path.join(__dirname, "work", "demo", "node_modules", "vize", "package.json");
const mode = path.join(__dirname, "mode");
const exec = JSON.parse(fs.readFileSync(manifest, "utf8")).typescript.contentMapper.exec;
assert.equal(process.argv[process.argv.indexOf("--incremental") + 1], "false");
for (const key of ["XDG_CACHE_HOME", "VIZE_CANON_CACHE_ROOT", "TMPDIR"]) {
  assert.deepEqual(fs.readdirSync(process.env[key]), []);
  fs.writeFileSync(path.join(process.env[key], "used"), "fresh");
}
const timeline = [
  { t: 0, dir: "req", id: "1", method: "initialize" },
  { t: 1, dir: "rep", id: "1" },
  { t: 2, dir: "req", id: "2", method: "transform" },
  { t: 3, dir: "rep", id: "2" },
];
fs.writeFileSync(exec[3], timeline.map((row) => JSON.stringify(row)).join("\n"));
const changed = fs.readFileSync(mode, "utf8") === "changed" && exec[5].endsWith("/head");
process.stdout.write("App.vue(1," + (changed ? "3" : "2") + "): error TS2322: Wrong type.\n");
process.stdout.write("Files: 1\nParse time: 0.010s\nTotal time: 0.010s\n");
process.exitCode = 1;
