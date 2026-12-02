import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { corpusInventory } from "../tools/benchmarks/scripts/pr-performance-observation-evidence.ts";
import {
  Campaign,
  encoded,
  inputInventory,
  parseCampaignPlan,
  sha,
  type CampaignPlan,
  type Packet,
} from "./cache-campaign.ts";
import type { FixtureBehavior } from "./cache-campaign-fake.ts";

export const frozen = parseCampaignPlan(
  JSON.parse(readFileSync(new URL("./cache-campaign.json", import.meta.url), "utf8")) as unknown,
);
export const expected: Packet = {
  files: [
    {
      file: "A.vue",
      diagnostics: ["error:1:1 [TS2322] duplicate", "error:1:1 [TS2322] duplicate"],
    },
    { file: "main.ts", diagnostics: ["warning:2:1 control"] },
  ],
  programs: [
    {
      root: ".",
      tsconfig: "tsconfig.json",
      compilerOptions: { strict: true, paths: { vue: ["/frozen/runtime"] } },
      files: ["A.vue", "main.ts"],
    },
  ],
  fileCount: 2,
  errorCount: 2,
  warningCount: 1,
};

export interface Fixture {
  root: string;
  corpus: string;
  base: string;
  head: string;
  backend: string;
  plan: CampaignPlan;
  campaign: Campaign;
}

export function withFixture(
  run: (fixture: Fixture) => void,
  behavior: FixtureBehavior = "normal",
): void {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "cache-driver-control-")));
  const priorTemporary = process.env.TMPDIR,
    priorDeadline = process.env.CANON_KEY_WORK_DEADLINE_MS;
  const temporary = join(root, "temporary-cache-parent");
  mkdirSync(temporary);
  process.env.TMPDIR = temporary;
  process.env.CANON_KEY_WORK_DEADLINE_MS = String(Date.now() + 80 * 60_000);
  try {
    const corpus = join(root, "input");
    mkdirSync(corpus);
    writeFileSync(join(corpus, "A.vue"), "<template><p /></template>\n");
    writeFileSync(join(corpus, "main.ts"), "export {};\n");
    writeFileSync(join(corpus, "tsconfig.json"), "{}\n");
    const backend = join(root, "pinned-runtime-control");
    writeFileSync(backend, "runtime binding control");
    const emitted = structuredClone(expected);
    if (behavior === "wrong-packet")
      emitted.files[0]!.diagnostics[0] = "error:1:1 [TS2322] changed without changing counts";
    const defaultSummary =
      "\n✗ Type checked 2 files in 1.00ms (collect: 2.00µs, imports: 3.00ns, gen: 4.00ms, corsa: 5.00s)\n  2 error(s)\n  1 warning(s)\n";
    const configuration = join(root, "fake-cli-configuration.json");
    writeFileSync(
      configuration,
      JSON.stringify({ behavior, packet: emitted, summary: defaultSummary }),
    );
    const module = new URL("./cache-campaign-fake.ts", import.meta.url);
    module.searchParams.set("fixture", pathToFileURL(configuration).href);
    // Only a loader stub is untyped; all executable behavior is strict-checked above.
    const executable = `#!${process.execPath}\nimport(${JSON.stringify(module.href)});\n`;
    const base = join(root, "normal-cli-base"),
      head = join(root, "normal-cli-head");
    writeFileSync(base, executable);
    writeFileSync(head, executable);
    chmodSync(base, 0o755);
    chmodSync(head, 0o755);
    const plan: CampaignPlan = {
      ...structuredClone(frozen),
      id: "unit-only-control",
      runtime: { ...frozen.runtime, corsaSha256: sha(readFileSync(backend)) },
      corpus: {
        ...frozen.corpus,
        sfcCount: 1,
        sfcInventorySha256: sha(encoded(inputInventory(corpus))),
        packetSha256: sha(encoded(expected)),
        completeOriginalInventorySha256: corpusInventory(corpus).sha256,
        fileCount: 2,
        errorCount: 2,
        warningCount: 1,
      },
      lanes: ["check-1", "check-max"],
      pairs: 2,
      rssPairs: 0,
      timeoutSeconds: 5,
    };
    run({
      root,
      corpus,
      base,
      head,
      backend,
      plan,
      campaign: new Campaign(plan, base, head, backend, corpus, join(root, "output")),
    });
  } finally {
    if (priorTemporary === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = priorTemporary;
    if (priorDeadline === undefined) delete process.env.CANON_KEY_WORK_DEADLINE_MS;
    else process.env.CANON_KEY_WORK_DEADLINE_MS = priorDeadline;
    rmSync(root, { recursive: true, force: true });
  }
}
