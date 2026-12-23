// Compare one published Vize over two TypeScript versions on generated projects.
import { spawnSync, execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
const [work, gen] = process.argv.slice(2);
const plat = `${process.platform}-${process.arch}`;
mkdirSync(work, { recursive: true });
writeFileSync(`${work}/package.json`, JSON.stringify({ private: true, dependencies: { vize: "0.929.0", vue: "3.5.48", t702: `npm:@typescript/typescript-${plat}@7.0.2`, t712: `npm:@typescript/typescript-${plat}@7.1.2` } }));
execSync("npm install --no-audit --no-fund", { cwd: work, stdio: "inherit" });
const runs = 11;
const rows = [];
for (const files of [500, 2000, "nuxt-ui"]) {
  const real = files === "nuxt-ui";
  const dir = real ? process.argv[4] : `${work}/p${files}`;
  if (!real) execSync(`node ${gen} ${dir} ${files}`);
  if (!existsSync(`${dir}/node_modules`)) symlinkSync("../node_modules", `${dir}/node_modules`);
  for (const [task, args] of real ? [["check", ["check", "--format", "json", "src/**/*.vue"]]] : [["check", ["check", "--format", "json", "src"]], ["type-aware lint", ["lint", "--type-aware", "--preset", "nuxt", "--format", "json", "src"]]]) {
    const seen = { t702: [], t712: [] };
    const out = {};
    for (let run = 0; run < runs; run++)
      for (const version of run % 2 ? ["t712", "t702"] : ["t702", "t712"]) {
        rmSync(`${dir}/node_modules/.vize`, { recursive: true, force: true });
        rmSync(`${dir}/.vize`, { recursive: true, force: true });
        const start = process.hrtime.bigint();
        const r = spawnSync("/usr/bin/time", ["-f", "%M", "-o", `${work}/rss`, `${work}/node_modules/.bin/vize`, ...args], { cwd: dir, env: { ...process.env, CORSA_PATH: `${work}/node_modules/${version}/lib/tsc` }, encoding: "utf8", maxBuffer: 1 << 30 });
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        const kb = Number(readFileSync(`${work}/rss`, "utf8").trim().split("\n").at(-1));
        if (real && !run) writeFileSync(`${work}/${version}.json`, r.stdout);
        if (run) seen[version].push([ms, kb]);
        const facts = `exit ${r.status}, ${(r.stdout.match(/type\/no-floating-promises/g) ?? []).length} floating promises, ${createHash("sha256").update(r.stdout.replace(/"(duration|elapsed|time)[A-Za-z]*": ?[\d.]+/g, "")).digest("hex").slice(0, 8)}`;
        (out[version] ??= new Set()).add(facts);
      }
    const mid = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
    const row = { files, task };
    for (const version of ["t702", "t712"]) row[version] = { ms: Math.round(mid(seen[version].map((x) => x[0]))), maxProcessMB: Math.round(mid(seen[version].map((x) => x[1])) / 1024), facts: [...out[version]] };
    rows.push(row);
    console.log(JSON.stringify(row));
  }
}

for (const version of ["t702", "t712"]) {
  console.log(`== nuxt-ui ${version}`);
  for (const file of JSON.parse(readFileSync(`${work}/${version}.json`, "utf8")).files) for (const d of file.diagnostics) if (d.startsWith("error")) console.log(file.file, d.split("\n")[0].slice(0, 260));
}
