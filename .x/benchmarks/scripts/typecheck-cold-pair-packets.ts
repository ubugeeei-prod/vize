import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

type PacketStream = { path: string; bytes: number; sha256: string };
export type DiagnosticPacket = {
  manifest: string;
  stdout: PacketStream;
  stderr: PacketStream;
};
type Producer = {
  build: string;
  command: string[];
  cwd: string;
  cacheTag: string;
  phase: "seed" | "cold" | "warm";
  exitCode: number;
  stderrSource: "process" | "process-and-bsd-time";
};

/** Call after stopping the measurement clock; repeated warm tags must never overwrite packets. */
export function retainDiagnosticPacket(
  out: string,
  producer: Producer,
  stdout: Buffer,
  stderr: Buffer,
): DiagnosticPacket {
  const root = join(out, "packets");
  mkdirSync(root, { recursive: true });
  const dir = mkdtempSync(join(root, "run-"));
  const portable = (path: string) => relative(out, path).split(sep).join("/");
  const stream = (name: string, bytes: Buffer): PacketStream => {
    const path = join(dir, name);
    writeFileSync(path, bytes);
    return {
      path: portable(path),
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  };
  const packet = {
    manifest: portable(join(dir, "manifest.json")),
    stdout: stream("stdout.bin", stdout),
    stderr: stream("stderr.bin", stderr),
  };
  writeFileSync(
    join(dir, "manifest.json"),
    JSON.stringify(
      {
        version: 1,
        ...producer,
        driver: {
          executable: process.execPath,
          version: process.version,
          platform: process.platform,
          arch: process.arch,
        },
        ...packet,
      },
      null,
      2,
    ) + "\n",
  );
  return packet;
}
