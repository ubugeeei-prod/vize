// Read-only inventory of locally fetched remote tips for #14385.
import { execFileSync, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    remote: { type: "string", default: "origin" },
    base: { type: "string", default: "main" },
    days: { type: "string", default: "90" },
  },
});
const prefix = `refs/remotes/${values.remote}/`;
const remoteName = spawnSync("git", ["check-ref-format", `${prefix}HEAD`], { stdio: "ignore" });
if (remoteName.error) throw remoteName.error;
if (remoteName.status !== 0) throw new Error("--remote requires a single remote name");
const days = Number(values.days);
if (!/^[1-9]\d*$/u.test(values.days) || !Number.isSafeInteger(days))
  throw new Error("--days requires a positive integer");

const output = execFileSync(
  "git",
  [
    "for-each-ref",
    "--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(symref)",
    prefix,
  ],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
const now = Date.now();
const tips = output.split("\n").flatMap((line) => {
  if (!line) return [];
  const [ref, sha, seconds, symbolic] = line.split("\0");
  if (symbolic) return [];
  if (!ref.startsWith(prefix) || !seconds) throw new Error(`Missing commit metadata for ${ref}`);
  const time = Number(seconds) * 1000;
  return [
    {
      branch: ref.slice(prefix.length),
      sha,
      committedAt: new Date(time).toISOString(),
      ageDays: Math.floor((now - time) / 86_400_000),
    },
  ];
});
const base = tips.find(({ branch }) => branch === values.base);
if (!base) throw new Error(`Fetch ${values.remote}/${values.base} before reporting branch age`);
const candidates = tips
  .filter((tip) => tip !== base && tip.ageDays >= days)
  .sort((a, b) => a.committedAt.localeCompare(b.committedAt));

console.log(
  JSON.stringify(
    {
      remote: values.remote,
      observedAt: new Date(now).toISOString(),
      base,
      minimumAgeDays: days,
      fetchedBranches: tips.length,
      candidateCount: candidates.length,
      candidates,
    },
    null,
    2,
  ),
);
