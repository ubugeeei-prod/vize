import { spawnSync, execSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
const [work, ui] = process.argv.slice(2);
const plat = `${process.platform}-${process.arch}`;
const tsc = {};
mkdirSync(`${work}/ts`, { recursive: true });
writeFileSync(`${work}/ts/package.json`, JSON.stringify({ private: true, dependencies: { t702: `npm:@typescript/typescript-${plat}@7.0.2`, t712: `npm:@typescript/typescript-${plat}@7.1.2` } }));
execSync("npm install --no-audit --no-fund --silent", { cwd: `${work}/ts`, stdio: "inherit" });
for (const v of ["t702", "t712"]) tsc[v] = `${work}/ts/node_modules/${v}/lib/tsc`;
const seen = new Set();
for (const [version, ts] of [..."0.906.0 0.907.0 0.917.0 0.919.0 0.920.0 0.921.0 0.922.0 0.923.0 0.924.0 0.925.0 0.926.0 0.927.0 0.928.0 0.929.0".split(" ").map((v) => [v, "t712"]), ["0.920.0", "t702"], ["0.929.0", "t702"]]) {
  const dir = `${work}/v${version}`;
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/package.json`, JSON.stringify({ private: true, dependencies: { vize: version } }));
  execSync("npm install --no-audit --no-fund --silent", { cwd: dir, stdio: "inherit" });
  rmSync(`${ui}/node_modules/.vize`, { recursive: true, force: true });
  rmSync(`${ui}/.vize`, { recursive: true, force: true });
  const r = spawnSync(`${dir}/node_modules/.bin/vize`, ["check", "src/**/*.vue", "--format", "json", "--quiet", "--corsa-path", tsc[ts]], { cwd: ui, encoding: "utf8", maxBuffer: 1 << 30 });
  let errors;
  try {
    errors = JSON.parse(r.stdout).files.flatMap((f) => f.diagnostics.filter((d) => d.startsWith("error")).map((d) => `${f.file} ${d.split("\n")[0].slice(0, 170)}`));
  } catch {
    console.log(`SWEEP ${version} ${ts} no JSON, exit ${r.status}: ${r.stderr.slice(0, 300)}`);
    continue;
  }
  console.log(`SWEEP ${version} ${ts} errors ${errors.length} give-ups ${errors.filter((e) => /TS2589|TS5114|TS2590/.test(e)).length}`);
  if (errors.length < 40) for (const e of errors) if (!seen.has(e)) { seen.add(e); console.log(`SWEEP    new: ${e}`); }
}
const own = spawnSync("npx", ["-y", "pnpm@10", "exec", "vue-tsc", "--noEmit"], { cwd: ui, encoding: "utf8", maxBuffer: 1 << 30 });
const lines = own.stdout.split("\n").filter((l) => /error TS/.test(l));
console.log(`SWEEP vue-tsc exit ${own.status}, ${lines.length} errors`);
for (const l of lines.slice(0, 12)) console.log(`SWEEP    vue-tsc: ${l.slice(0, 200)}`);
