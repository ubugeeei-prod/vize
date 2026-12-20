import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { collectVueInputPaths } from "../../../tools/support/compat/fixtures/tool-matrix-inputs.ts";
import { auditEmbeddedScript } from "./real-project-embedded-script.ts";
import { scriptInput } from "./real-project-script-input.ts";
import { writeStructuralEvidence, type ProjectEvidence } from "./real-project-syntax-report.ts";
import { sha256, tokenizeSemanticSource } from "./syntax-semantic-divergence.ts";
import { createSyntaxAuditDeadline } from "./syntax-audit-deadline.ts";
import {
  loadVueTextMateGrammar,
  type TextMateGrammar,
  type TextMateGrammarEvidence,
} from "./vue-textmate.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const registryPath = path.join(root, "tests", "_fixtures", "vue-ecosystem-fixtures.json");

type FixtureProject = {
  coverage: string[];
  expectedVueFileCount: number | null;
  fixturePath: string;
  id: string;
  revision: string;
  vueGlobs: string[];
};

export async function runRealProjectSyntaxAudit(environment = process.env, now = Date.now) {
  const checkDeadline = createSyntaxAuditDeadline(environment, now);
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8")) as {
    projects: FixtureProject[];
    requiredToolCoverage: string[];
  };
  assert.ok(registry.requiredToolCoverage.includes("syntax-highlighter"));
  const selection = selectProjects(registry.projects, environment);
  if (!selection.enforced && selection.projects.length === 0) return { skipped: true as const };
  const vizeVue = await loadVueTextMateGrammar();
  let vizeArt: Awaited<ReturnType<typeof loadVueTextMateGrammar>> | null = null;
  const evidence: ProjectEvidence[] = [];

  try {
    checkDeadline();
    for (const project of selection.projects) {
      const fixtureDir = path.resolve(root, project.fixturePath);
      const startedAt = Date.now();
      const structural = emptyEvidence(project);
      const inputDigest = createHash("sha256");
      const tokenDigest = createHash("sha256");
      try {
        assert.ok(project.coverage.includes("syntax-highlighter"));
        assert.ok(isHydrated(fixtureDir), `${project.id} fixture is not hydrated`);
        const files = collectVueInputPaths(fixtureDir, project.vueGlobs);
        assertFixtureFileCount(project, files);
        structural.fileCount = files.length;
        if (files.length === 0) {
          const file = scriptInput(project.id);
          const source = fs.readFileSync(path.join(fixtureDir, file), "utf8");
          structural.embeddedScript = auditEmbeddedScript(
            vizeVue.grammar,
            file,
            source,
            checkDeadline,
          );
        }

        for (const file of files) {
          checkDeadline();
          const source = fs.readFileSync(path.join(fixtureDir, file), "utf8");
          const isArtVue = file.endsWith(".art.vue");
          if (isArtVue && vizeArt == null) {
            vizeArt = await loadVueTextMateGrammar("source.art-vue");
            checkDeadline();
          }
          const grammar = isArtVue ? (vizeArt?.grammar as TextMateGrammar) : vizeVue.grammar;
          const rootScope = isArtVue ? "source.art-vue" : "source.vue";
          const result = tokenizeSemanticSource(
            grammar,
            source,
            rootScope,
            `${project.id}/${file}`,
            checkDeadline,
          );
          structural.characterCount += source.length;
          structural.lineCount += result.lineCount;
          structural.tokenCount += result.tokenCount;
          inputDigest.update(`${JSON.stringify([file, source])}\n`);
          tokenDigest.update(`${JSON.stringify([file, result.tokenSha256])}\n`);
        }
        structural.status = "ok";
      } catch (error) {
        structural.failure = errorMessage(error);
      }
      structural.inputSha256 = inputDigest.digest("hex");
      structural.tokenSha256 = tokenDigest.digest("hex");
      structural.durationMs = Date.now() - startedAt;
      evidence.push(structural);
    }
  } finally {
    vizeVue.registry.dispose();
    vizeArt?.registry.dispose();
  }

  writeStructuralEvidence(
    { count: selection.shardCount, index: selection.shardIndex },
    evidence,
    [vizeVue.getEvidence(), vizeArt?.getEvidence()].filter(
      (item): item is TextMateGrammarEvidence => item != null,
    ),
    environment,
  );
  const failures = evidence.filter((project) => project.status === "failed");
  assert.deepEqual(
    failures.map((project) => `${project.id}: ${project.failure}`),
    [],
  );
  process.stderr.write(
    `syntax grammar: ${evidence.length} project(s), ${evidence.reduce((sum, item) => sum + item.fileCount, 0)} Vue file(s), ` +
      `${evidence.filter((item) => item.embeddedScript != null).length} embedded script(s)\n`,
  );
  return { evidence, skipped: false as const };
}

function selectProjects(projects: FixtureProject[], environment: NodeJS.ProcessEnv) {
  const shardIndex = environment.FIXTURE_SHARD_INDEX;
  const shardCount = environment.FIXTURE_SHARD_COUNT;
  if ((shardIndex == null) !== (shardCount == null)) {
    throw new Error("FIXTURE_SHARD_INDEX and FIXTURE_SHARD_COUNT must be set together");
  }
  if (shardIndex != null && shardCount != null) {
    const index = nonNegativeInteger(shardIndex, "FIXTURE_SHARD_INDEX");
    const count = positiveInteger(shardCount, "FIXTURE_SHARD_COUNT");
    assert.ok(index < count, "FIXTURE_SHARD_INDEX must be less than FIXTURE_SHARD_COUNT");
    const selected = projects.filter((_, projectIndex) => projectIndex % count === index);
    assert.ok(selected.length > 0, `fixture shard ${index}/${count} selected no projects`);
    return { enforced: true, projects: selected, shardCount: count, shardIndex: index };
  }
  return {
    enforced: false,
    projects: projects.filter((project) => isHydrated(path.resolve(root, project.fixturePath))),
    shardCount: null,
    shardIndex: null,
  };
}

function emptyEvidence(project: FixtureProject): ProjectEvidence {
  return {
    characterCount: 0,
    durationMs: 0,
    fileCount: 0,
    id: project.id,
    inputSha256: sha256(""),
    lineCount: 0,
    revision: project.revision,
    status: "failed",
    tokenCount: 0,
    tokenSha256: sha256(""),
  };
}

function assertFixtureFileCount(project: FixtureProject, files: string[]): void {
  if (project.expectedVueFileCount != null) {
    assert.equal(
      files.length,
      project.expectedVueFileCount,
      `${project.id} matched ${files.length} Vue files, expected ${project.expectedVueFileCount}`,
    );
  }
  if (project.expectedVueFileCount !== 0) {
    assert.ok(files.length > 0, `${project.id} matched no files`);
  }
}

function isHydrated(directory: string): boolean {
  return fs.existsSync(directory) && fs.readdirSync(directory).length > 0;
}

function positiveInteger(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${name} must be positive`);
  return parsed;
}

function nonNegativeInteger(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`${name} must be non-negative`);
  return parsed;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
