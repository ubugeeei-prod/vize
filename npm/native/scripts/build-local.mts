import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import { nativeBuildEnvironment } from "./native-build-environment.mjs";
import { prepareNativeHistoryToolchain } from "./formatter-history-toolchain.mts";
import {
  prepareReleaseCapture,
  requestReleaseCaptureIfSelected,
} from "./release-build-capture.mts";
import {
  finishCapturedReleaseBuild,
  runCapturedReleaseBuild,
} from "./release-build-observation.mts";

import {
  captureNativeHistoryBuild,
  nativeHistorySource,
  nativeHistoryBuildEnvironment,
  nativeHistoryCargoOptions,
} from "./formatter-history-build.mts";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(scriptDir, "..");
const outputDir = path.join(packageDir, ".artifacts", "native");
const isRelease = process.argv.includes("--release");
if (requestReleaseCaptureIfSelected(packageDir, process.argv.slice(2))) process.exit(0);

const resolveMacOsSdkRoot = () => {
  if (process.env.SDKROOT?.trim()) {
    return process.env.SDKROOT.trim();
  }

  for (const args of [["--sdk", "macosx", "--show-sdk-path"], ["--show-sdk-path"]]) {
    try {
      return execFileSync("xcrun", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {}
  }

  const fallbackSdkRoots = [
    "/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk",
    "/Applications/Xcode.app/Contents/Developer/Platforms/MacOSX.platform/Developer/SDKs/MacOSX.sdk",
  ];

  return fallbackSdkRoots.find((sdkRoot) => existsSync(sdkRoot));
};

const resolveDarwinBuildEnv = () => {
  if (process.platform !== "darwin") {
    return process.env;
  }

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CC: process.env.CC ?? "clang",
    CXX: process.env.CXX ?? "clang++",
  };

  const sdkRoot = resolveMacOsSdkRoot();

  if (!sdkRoot) {
    return env;
  }

  env.SDKROOT = sdkRoot;

  if (!env.LIBRARY_PATH?.split(":").includes(path.join(sdkRoot, "usr/lib"))) {
    env.LIBRARY_PATH = [path.join(sdkRoot, "usr/lib"), env.LIBRARY_PATH].filter(Boolean).join(":");
  }

  return env;
};

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

const buildArgs = [
  "exec",
  "napi",
  "build",
  "--platform",
  "--manifest-path",
  "../../crates/vize_vitrine/Cargo.toml",
  "-p",
  "vize_vitrine",
  "--features",
  "napi,legacy",
  "--output-dir",
  outputDir,
  "--no-js",
];

if (isRelease) {
  buildArgs.splice(4, 0, "--release");
}

const captureHistory =
  process.env.GITHUB_ACTIONS === "true" && process.platform === "linux" && !isRelease;
const ambientBuildEnvironment = nativeBuildEnvironment(resolveDarwinBuildEnv());
const selected = captureHistory
  ? prepareNativeHistoryToolchain(packageDir, ambientBuildEnvironment)
  : null;
const buildEnvironment = Object.freeze(selected?.environment ?? ambientBuildEnvironment);
const releaseCapture = prepareReleaseCapture(packageDir, isRelease, buildEnvironment);
const before = selected
  ? {
      version: 2 as const,
      toolchain: selected.provider,
      buildEnvironment,
      source: nativeHistorySource(packageDir),
      environment: nativeHistoryBuildEnvironment(buildEnvironment),
    }
  : null;
if (captureHistory) buildArgs.push("--", ...nativeHistoryCargoOptions);

const buildResult = releaseCapture
  ? runCapturedReleaseBuild(releaseCapture, outputDir, buildArgs, buildEnvironment)
  : spawnSync("pnpm", buildArgs, {
      cwd: packageDir,
      env: buildEnvironment,
      stdio: captureHistory ? ["inherit", "pipe", "pipe"] : "inherit",
      maxBuffer: 64 * 1024 * 1024,
    });

if (captureHistory) {
  process.stdout.write(buildResult.stdout ?? Buffer.alloc(0));
  process.stderr.write(buildResult.stderr ?? Buffer.alloc(0));
  captureNativeHistoryBuild(packageDir, before, ["pnpm", ...buildArgs], buildResult);
}

if (buildResult.status !== 0) {
  process.exit(buildResult.status ?? 1);
}

const signDarwinBinary = (filePath: string) => {
  if (process.platform !== "darwin") {
    return;
  }

  const signResult = spawnSync("codesign", ["--force", "--sign", "-", filePath], {
    stdio: "inherit",
  });
  if (signResult.status !== 0) {
    process.exit(signResult.status ?? 1);
  }
};

const builtFiles = readdirSync(outputDir).filter((file) => file.endsWith(".node"));

for (const file of builtFiles) {
  const destination = path.join(packageDir, file);
  const staging = path.join(packageDir, `.${file}.next`);
  rmSync(staging, { force: true });
  copyFileSync(path.join(outputDir, file), staging);
  signDarwinBinary(staging);
  renameSync(staging, destination);
}

for (const file of readdirSync(packageDir)) {
  if (file.startsWith("vize-vitrine.") && file.endsWith(".node") && !builtFiles.includes(file)) {
    rmSync(path.join(packageDir, file), { force: true });
  }
}

if (releaseCapture) finishCapturedReleaseBuild(releaseCapture);
