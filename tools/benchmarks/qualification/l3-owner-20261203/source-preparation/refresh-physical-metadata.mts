/** Exact offline Cargo metadata only, after restoring frozen physical README files. */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { array, equal, parse, record, requireThat, sha256, string, strings } from "../tools/guards.mts";
import { BASELINE, BASELINE_TREE, CANDIDATE, CANDIDATE_TREE, TARGET } from "../tools/plan.mts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), output = join(root, "source-preparation/metadata-final-v3");
const stage = "/tmp/l3-owner-build", packageRoot = `${stage}/package`, alias = `${stage}/source`, cargo = "/Users/ubugeeei/.cargo/bin/cargo";
requireThat(!existsSync(output) && lstatSync(alias).isSymbolicLink(), "fresh metadata output and existing owned source alias required");
mkdirSync(output);
const save = (path: string, value: unknown) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
const git = (source: string, argv: string[]): string => {
  const result = spawnSync("/usr/bin/git", ["-C", source, ...argv], { encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 });
  requireThat(result.status === 0 && result.signal === null && result.error === undefined, "read-only exact source Git inspection failed"); return result.stdout;
};
const readmes = array(parse(readFileSync(join(root, "source-preparation/baseline-readme-restoration.json"), "utf8")));
equal(readmes.length, 20, "exact frozen README restoration census");
const sources = [
  { side: "B", variant: "baseline", source: "/tmp/vize-l3-production-perf-baseline-20261203", revision: BASELINE, tree: BASELINE_TREE },
  { side: "C", variant: "candidate", source: "/tmp/vize-l3-static-production-20261203", revision: CANDIDATE, tree: CANDIDATE_TREE },
];
for (const source of sources) {
  equal(git(source.source, ["rev-parse", "HEAD", "HEAD^{tree}"]).trim().split("\n"), [source.revision, source.tree], "exact physical source ref/tree");
  equal(git(source.source, ["status", "--porcelain=v1"]), "", "immutable source before metadata");
  if (source.side === "B") for (const value of readmes) {
    const row = record(value), path = string(row.path); requireThat(/^(?:davinci|crates|upstream)\/[A-Za-z0-9_/-]+\/README\.md$/u.test(path), "closed owning README path");
    const bytes = readFileSync(join(source.source, path)); equal(sha256(bytes), row.sha256, "physical README exact frozen bytes");
    equal(git(source.source, ["rev-parse", `${BASELINE}:${path}`]).trim(), row.git_oid, "owning frozen README Git object");
  }
  unlinkSync(alias); symlinkSync(source.source, alias, "dir");
  copyFileSync(join(root, `Cargo.${source.variant}.toml`), `${packageRoot}/Cargo.toml`);
  copyFileSync(join(root, `Cargo.${source.variant}.lock`), `${packageRoot}/Cargo.lock`);
  const lock = sha256(readFileSync(`${packageRoot}/Cargo.lock`));
  for (const packet of ["D", "S", "Q"]) for (const instrumented of [false, true]) {
    const id = `${packet}-${source.side}-${instrumented ? "instruction" : "native"}`, stem = join(output, id);
    const previous = record(parse(readFileSync(join(root, `source-preparation/metadata-final-v2/${id}.preparation.json`), "utf8")));
    const features = strings(previous.features, "unchanged exact features");
    const argv = [cargo, "metadata", "--locked", "--offline", "--format-version", "1", "--filter-platform", TARGET, "--manifest-path", `${packageRoot}/Cargo.toml`, "--no-default-features", "--features", features.join(",")];
    const result = spawnSync(cargo, argv.slice(1), { cwd: source.source, encoding: "utf8", timeout: 60_000, killSignal: "SIGKILL", maxBuffer: 32 * 1024 * 1024 });
    writeFileSync(`${stem}.stdout.json`, result.stdout ?? "", { flag: "wx" }); writeFileSync(`${stem}.stderr.log`, result.stderr ?? "", { flag: "wx" });
    save(`${stem}.status.json`, { argv, cwd: source.source, status: result.status, signal: result.signal, error: result.error === undefined ? null : String(result.error), source_realpath: realpathSync(source.source) });
    requireThat(result.status === 0 && result.signal === null && result.error === undefined, "offline metadata failed; all raw partials retained, no fetch or retry");
    const raw = record(parse(result.stdout)), resolveGraph = record(raw.resolve), rootNode = array(resolveGraph.nodes).map(value => record(value)).filter(value => value.id === resolveGraph.root);
    requireThat(rootNode.length === 1 && rootNode[0] !== undefined, "one genuine Cargo root node required");
    equal(sha256(readFileSync(`${packageRoot}/Cargo.lock`)), lock, "frozen lock unchanged by offline metadata");
    save(`${stem}.preparation.json`, { kind: "source-preparation-only-no-rust-build", side: source.side, revision: source.revision, packet, instrumented, features, artifact_features: strings(rootNode[0].features, "resolved root features"), source_realpath: realpathSync(source.source), package_realpath: realpathSync(packageRoot), cargo_home: realpathSync("/Users/ubugeeei/.cargo"), metadata_sha256: sha256(result.stdout), lock_sha256: lock });
    process.stdout.write(`${JSON.stringify({ id, no_build: true, offline: true, raw_bytes: Buffer.byteLength(result.stdout) })}\n`);
  }
  equal(git(source.source, ["status", "--porcelain=v1"]), "", "immutable source after metadata");
}
