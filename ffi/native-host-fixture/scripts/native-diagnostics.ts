import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const applicationName = "VizeNativeHostFixture";
const maximumReportBytes = 4 * 1024 * 1024;
const maximumDiagnosticMilliseconds = 30000;

/**
 * Retains the failed fixture's own crash reports and process log before cleanup.
 * XCTest may ignore an app crash report while waiting for launch, so xcresult
 * collection alone is insufficient. No existing simulator is queried or changed.
 */
export function captureNativeDiagnostics(device: string, output: string, started: number): void {
  const reports = path.join(output, "native-crashes");
  mkdirSync(reports, { recursive: true });
  const simulator = path.join(
    os.homedir(),
    "Library/Developer/CoreSimulator/Devices",
    device,
    "data",
  );
  const directories = [
    path.join(os.homedir(), "Library/Logs/DiagnosticReports"),
    path.join(os.homedir(), "Library/Logs/DiagnosticReports/Retired"),
    path.join(simulator, "Library/Logs/CrashReporter"),
    path.join(simulator, "Library/Logs/DiagnosticReports"),
  ];
  const captured: string[] = [];
  for (const directory of directories) {
    if (!existsSync(directory)) continue;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (
        !entry.isFile() ||
        !entry.name.startsWith(`${applicationName}-`) ||
        !/\.(?:ips|crash)$/u.test(entry.name)
      )
        continue;
      const file = path.join(directory, entry.name);
      const metadata = statSync(file);
      if (metadata.mtimeMs < started || metadata.size > maximumReportBytes) continue;
      writeFileSync(path.join(reports, entry.name), readFileSync(file));
      captured.push(entry.name);
    }
  }
  const log = spawnSync(
    "xcrun",
    [
      "simctl",
      "spawn",
      device,
      "log",
      "show",
      "--last",
      "15m",
      "--style",
      "compact",
      "--predicate",
      `process == "${applicationName}" OR eventMessage CONTAINS "dev.vize.native-host-fixture"`,
    ],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024, timeout: maximumDiagnosticMilliseconds },
  );
  writeFileSync(
    path.join(output, "native-process.log"),
    `${log.stdout ?? ""}${log.stderr ?? ""}${log.error?.message ?? ""}`,
  );
  const application = path.join(
    output,
    "DerivedData/Build/Products/Debug-iphonesimulator",
    `${applicationName}.app`,
  );
  if (existsSync(application))
    cpSync(application, path.join(output, `${applicationName}.app`), { recursive: true });
  writeFileSync(
    path.join(reports, "inventory.json"),
    `${JSON.stringify(
      {
        format: "vize.native-host.crash-evidence",
        formatVersion: 1,
        device,
        captured,
      },
      null,
      2,
    )}\n`,
  );
}
