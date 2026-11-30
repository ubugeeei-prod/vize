/** Seal all generated monorepo source and mapper configs before measuring. */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type ScaleProject,
  monorepoMapperConfigs,
  writeProject,
} from "./scale-project-generator.ts";
import { CONTENT_MAPPERS, mapperTsconfigName } from "./typecheck-mapper-hosts.ts";
import { snapshotInputs, writeJson } from "./typecheck-owned-pair-evidence.ts";

export function prepareMonorepoFixture(corpus: ScaleProject, directory: string, out: string) {
  if (corpus.kind !== "monorepo") return;
  for (const mapper of CONTENT_MAPPERS) {
    writeProject(
      directory,
      monorepoMapperConfigs(corpus, mapper, mapperTsconfigName(mapper)),
      false,
    );
  }
  mkdirSync(join(out, "fixtures"), { recursive: true });
  writeJson(join(out, "fixtures", `monorepo-${corpus.sfcs}.json`), {
    kind: corpus.kind,
    sfcs: corpus.sfcs,
    features: corpus.features,
    packages: corpus.packages,
    files: snapshotInputs(directory),
  });
}
