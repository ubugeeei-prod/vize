// Metadata only. Import the immutable source's original pure suite helpers.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = process.argv[2];
const load = (file) => import(pathToFileURL(path.join(root, file)));
const { levelInstructionSuites, formatterInstructionSuites, instructionSuiteSource } =
  await load("tools/benchmarks/scripts/instruction-counts-suites.mjs");
const { GUEST_ENVIRONMENT, BUILD_SOURCE_DATE_EPOCH } =
  await load("tools/benchmarks/scripts/instruction-counts-lib.mjs");
const suites = levelInstructionSuites(root);
const formatter = formatterInstructionSuites();
const argv = (rows) => ["+1.100.0", "bench", "--locked", "--no-run", "--profile", "ci-opt",
  "--features", "davinci_harness/instruction-counts", "--message-format=json",
  ...[...new Set(rows.map(([pkg]) => pkg))].flatMap((pkg) => ["-p", pkg]),
  ...[...new Set(rows.map(([, bench]) => bench))].flatMap((bench) => ["--bench", bench])];
const describe = (rows) => rows.map(([pkg, bench]) => ({pkg, bench,
  source: instructionSuiteSource(root, [pkg, bench]),
  sourceExists: fs.existsSync(instructionSuiteSource(root, [pkg, bench]))}));
console.log(JSON.stringify({suites: describe(suites), formatter: describe(formatter),
  stageArgv: argv(suites), formatterArgv: argv(formatter),
  guestEnvironment: GUEST_ENVIRONMENT, sourceDateEpoch: BUILD_SOURCE_DATE_EPOCH}));
