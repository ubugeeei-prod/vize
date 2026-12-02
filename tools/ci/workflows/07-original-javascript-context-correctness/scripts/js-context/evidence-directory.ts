import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { equal, invariant, natural, parse, record } from "./values.ts";
/** A separate, exact named prelude can never make an existing result root admissible. */
export function prepareEvidenceDirectory(
  artifacts: string,
  prelude: string,
  deadline: number,
): void {
  invariant(
    resolve(artifacts) !== resolve(prelude) && !existsSync(artifacts),
    "Fresh distinct evidence root required",
  );
  invariant(
    lstatSync(prelude).isDirectory() && !lstatSync(prelude).isSymbolicLink(),
    "Physical named prelude directory",
  );
  equal(readdirSync(prelude), ["deadline.json"], "Only the exact prelude receipt is admitted");
  const path = join(prelude, "deadline.json");
  invariant(
    lstatSync(path).isFile() && !lstatSync(path).isSymbolicLink(),
    "Physical deadline receipt",
  );
  const row = record(parse(readFileSync(path)), "deadline receipt");
  const started = natural(row.startedAt, "actual start");
  equal(
    Object.keys(row).sort(),
    [
      "startedAt",
      "absoluteDeadline",
      "preludeMaximumSeconds",
      "remainingWorkSeconds",
      "qualifiedWorkCeilingSeconds",
      "archiveSeconds",
      "hardJobSeconds",
      "hardJobMarginSeconds",
    ].sort(),
    "Complete deadline receipt fields",
  );
  equal(
    [
      row.absoluteDeadline,
      row.preludeMaximumSeconds,
      row.remainingWorkSeconds,
      row.qualifiedWorkCeilingSeconds,
      row.archiveSeconds,
      row.hardJobSeconds,
      row.hardJobMarginSeconds,
    ],
    [deadline, 300, 1440, 1800, 300, 2100, 60],
    "Exact narrower schedule and qualified cap",
  );
  invariant(
    deadline === Math.floor(started / 1000) * 1000 + 1440000 &&
      started <= Date.now() &&
      Date.now() < deadline,
    "Actual nonexpired integer-epoch deadline",
  );
  mkdirSync(artifacts);
}
