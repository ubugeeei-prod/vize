import { spawnSync, execSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from "node:fs";
const [work, ui] = process.argv.slice(2);
const plat = `${process.platform}-${process.arch}`;
mkdirSync(`${work}/ts`, { recursive: true });
writeFileSync(`${work}/ts/package.json`, JSON.stringify({ private: true, dependencies: { t702: `npm:@typescript/typescript-${plat}@7.0.2`, t712: `npm:@typescript/typescript-${plat}@7.1.2` } }));
execSync("npm install --no-audit --no-fund --silent", { cwd: `${work}/ts`, stdio: "inherit" });
for (const v of ["t702", "t712"]) {
  const lib = `${work}/ts/node_modules/${v}/lib`;
  writeFileSync(`${lib}/record`, `#!/bin/bash\nset -o pipefail\n"${lib}/tsc" "$@" | tee -a "${work}/raw.log"\nexit "\${PIPESTATUS[0]}"\n`, { mode: 0o755 });
}
for (const version of ["0.906.0", "0.907.0", "0.925.0", "0.926.0", "0.929.0"])
  for (const ts of ["t702", "t712"]) {
    const dir = `${work}/v${version}`;
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/package.json`, JSON.stringify({ private: true, dependencies: { vize: version } }));
      execSync("npm install --no-audit --no-fund --silent", { cwd: dir, stdio: "inherit" });
    }
    for (const p of [`${ui}/node_modules/.vize`, `${ui}/.vize`, `${work}/raw.log`]) rmSync(p, { recursive: true, force: true });
    const r = spawnSync(`${dir}/node_modules/.bin/vize`, ["check", "src/**/*.vue", "--format", "json", "--quiet", "--corsa-path", `${work}/ts/node_modules/${ts}/lib/record`], { cwd: ui, encoding: "utf8", maxBuffer: 1 << 30 });
    const pattern = /TS(2321|2563|2589|2590|2859|5114|7056)\b/;
    const raw = existsSync(`${work}/raw.log`) ? readFileSync(`${work}/raw.log`, "utf8").split("\n") : [];
    const kept = JSON.parse(r.stdout).files.flatMap((f) => f.diagnostics.filter((d) => pattern.test(d)).map((d) => `${f.file} ${d.split("\n")[0].slice(0, 110)}`));
    console.log(`RAW ${version} ${ts}: checker lines ${raw.length}, checker give-ups ${raw.filter((l) => pattern.test(l)).length}, shown by Vize ${kept.length}`);
    for (const l of raw.filter((l) => pattern.test(l))) console.log(`RAW    checker: ${l.slice(0, 200)}`);
    for (const l of kept) console.log(`RAW    vize:    ${l}`);
  }
