// Benign Linux tracer protocol controls only; never loads Vize or Sass.
import { spawn } from "node:child_process";
import fs from "node:fs";
const mode = process.argv[2];
if (!["complete", "writer", "timeout", "orphan", "fork", "fork-writer", "escape"].includes(mode!))
  throw new Error("unknown synthetic control");
const session = (pid: number) =>
  Number(fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(")").at(-1)!.trim().split(/\s+/)[3]);
if (mode === "complete") console.log(JSON.stringify({ role: "root", pid: process.pid }));
else if (mode === "writer") setInterval(() => {}, 1_000);
else {
  const child = spawn(
    process.execPath,
    [process.argv[1]!, ["fork", "escape"].includes(mode!) ? "fork-writer" : "writer"],
    { stdio: "inherit", detached: mode === "escape" },
  );
  console.log(
    JSON.stringify({
      role: mode === "fork-writer" ? "fork" : "root",
      pid: process.pid,
      child: child.pid,
      session: session(process.pid),
      childSession: session(child.pid!),
    }),
  );
  if (["orphan", "escape"].includes(mode!)) process.exit(0);
  else if (["timeout", "fork", "fork-writer"].includes(mode!)) setInterval(() => {}, 1_000);
  else throw new Error("unknown synthetic control");
}
