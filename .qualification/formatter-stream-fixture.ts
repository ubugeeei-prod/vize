/** Typed fault fixture; never product measurement or native qualification. */
import { writeFileSync } from "node:fs";
if (process.argv[2] === "mark") writeFileSync(process.argv[3]!, "synthetic child launched");
if (process.argv[2] === "signal") process.kill(process.pid, "SIGTERM");
process.stdout.write(Buffer.from([0, 255, 10, 0]));
process.stderr.write(Buffer.from([255, 10, 0, 255, 10]));
process.exitCode = 1;
