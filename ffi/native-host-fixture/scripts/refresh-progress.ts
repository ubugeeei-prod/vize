import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";
import type { buildNativeApplication } from "./build.ts";

type ApplicationReceipt = Awaited<ReturnType<typeof buildNativeApplication>>["receipt"];

/** Actual development configuration recorded before native interaction starts. */
export interface NativeRefreshRuntime {
  readonly origin: string;
  readonly mode: string;
  readonly productionRuntime: boolean;
  readonly nodeEnvironment: string | null;
}

/** Retains partial progress so a failed native assertion can be investigated. */
export function createNativeRefreshProgress(
  output: string,
  application: ApplicationReceipt,
  runtime: NativeRefreshRuntime,
  original: string,
  replacement: string,
) {
  const before = createHash("sha256").update(original).digest("hex");
  const expectedAfter = createHash("sha256").update(replacement).digest("hex");
  let markerObservedAt: number | null = null;
  let templateWrittenAt: number | null = null;
  let rerenderEmittedAt: number | null = null;
  let fixtureComplete = false;
  const save = () => {
    writeFileSync(
      path.join(output, "refresh-source.json"),
      `${JSON.stringify(
        {
          format: "vize.native-host.template-refresh",
          formatVersion: 1,
          source: application.source,
          compilerSourceVerified: application.compilerSourceVerified,
          compilerSha256: application.compilerSha256,
          compilerBuildToken: application.compilerBuildToken,
          applicationSha256: application.sha256,
          ...runtime,
          markerObservedAt,
          templateWrittenAt,
          rerenderEmittedAt,
          templateRerenderObserved: rerenderEmittedAt !== null,
          fixtureComplete,
          before,
          expectedAfter,
          after: templateWrittenAt === null ? null : expectedAfter,
        },
        null,
        2,
      )}\n`,
    );
  };
  save();
  return {
    observeNativeState() {
      markerObservedAt = Date.now();
      save();
    },
    writeTemplate() {
      templateWrittenAt = Date.now();
      save();
    },
    emitRerender() {
      rerenderEmittedAt ??= Date.now();
      save();
    },
    complete() {
      fixtureComplete = true;
      save();
    },
  };
}
